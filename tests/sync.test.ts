import { describe, it, expect, afterEach } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  CreatePrParams,
  EnableAutoMergeParams,
  HardBlockError,
  PrCreator,
  ReqDriveStore,
  SyncConflictError,
  SyncMode,
} from '../src/core/index.js';

const execFileAsync = promisify(execFile);

const tempDirs: string[] = [];

async function makeTempDir(prefix = 'reqdrive-sync-test-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function git(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

interface TestRepoFixture {
  bareDir: string;
  devDir: string;
  peerDir: string;
  defaultBranch: string;
}

async function createGitFixture(options: {
  defaultBranch?: string;
  syncMode?: SyncMode;
} = {}): Promise<TestRepoFixture> {
  const defaultBranch = options.defaultBranch ?? 'main';
  const syncMode = options.syncMode ?? 'local';

  const root = await makeTempDir();
  const bareDir = path.join(root, 'remote.git');
  const seedDir = path.join(root, 'seed');
  const devDir = path.join(root, 'dev');
  const peerDir = path.join(root, 'peer');

  await fs.mkdir(bareDir, { recursive: true });
  await git(['init', '--bare', '--initial-branch', defaultBranch], bareDir);

  // Seed repository with initial ReqDrive items and commit on defaultBranch
  await fs.mkdir(seedDir, { recursive: true });
  await git(['init', '--initial-branch', defaultBranch], seedDir);
  await git(['config', 'user.name', 'Seed Bot'], seedDir);
  await git(['config', 'user.email', 'seed@example.com'], seedDir);

  await fs.writeFile(path.join(seedDir, 'app.ts'), 'export const version = 1;\n', 'utf8');

  const seedStore = new ReqDriveStore(seedDir);
  await seedStore.init({ defaultBranch, syncMode: 'local' });
  const epic = await seedStore.createItem({ type: 'epic', title: 'Platform' });
  const feat = await seedStore.createItem({
    type: 'feature',
    title: 'Sync',
    parent: epic.id,
  });
  await seedStore.createItem({
    type: 'subtask',
    title: 'Worktree sync',
    parent: feat.id,
    state: 'Todo',
    acceptance_criteria: ['Works in worktree'],
  });

  // Now write the desired syncMode into .reqdrive.json
  await seedStore.init({ defaultBranch, syncMode });

  await git(['add', '-A'], seedDir);
  await git(['commit', '-m', 'chore: initial seed'], seedDir);
  await git(['remote', 'add', 'origin', bareDir], seedDir);
  await git(['push', '-u', 'origin', defaultBranch], seedDir);

  // Clone developer repo and peer repo
  await git(['clone', bareDir, devDir], root);
  await git(['config', 'user.name', 'Alice'], devDir);
  await git(['config', 'user.email', 'alice@example.com'], devDir);

  await git(['clone', bareDir, peerDir], root);
  await git(['config', 'user.name', 'Bob'], peerDir);
  await git(['config', 'user.email', 'bob@example.com'], peerDir);

  return { bareDir, devDir, peerDir, defaultBranch };
}

class MockPrCreator implements PrCreator {
  public createCalls: CreatePrParams[] = [];
  public autoMergeCalls: EnableAutoMergeParams[] = [];
  public nextPrUrl = 'https://github.com/acme/reqdrive/pull/42';
  public failAutoMergeWith?: Error;

  async createPr(params: CreatePrParams): Promise<string> {
    this.createCalls.push(params);
    return this.nextPrUrl;
  }

  async enableAutoMerge(params: EnableAutoMergeParams): Promise<void> {
    this.autoMergeCalls.push(params);
    if (this.failAutoMergeWith) {
      throw this.failAutoMergeWith;
    }
  }
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('.reqdrive.json config & sync modes', () => {
  it('defaults defaultBranch to main and syncMode to local for legacy configs', async () => {
    const dir = await makeTempDir();
    const store = new ReqDriveStore(dir);
    await store.init();
    // Overwrite with legacy config lacking defaultBranch and syncMode
    await fs.writeFile(
      path.join(store.requirementsRoot, '.reqdrive.json'),
      JSON.stringify({ requirementsDir: 'requirements', autoSyncOnMerge: false }, null, 2),
      'utf8'
    );

    const cfg = await store.loadConfig();
    expect(cfg).toEqual({
      requirementsDir: 'requirements',
      autoSyncOnMerge: false,
      defaultBranch: 'main',
      syncMode: 'local',
    });
  });

  it('rejects invalid syncMode values in .reqdrive.json', async () => {
    const dir = await makeTempDir();
    const store = new ReqDriveStore(dir);
    await store.init();
    await fs.writeFile(
      path.join(store.requirementsRoot, '.reqdrive.json'),
      JSON.stringify({ syncMode: 'invalid-mode' }),
      'utf8'
    );

    await expect(store.loadConfig()).rejects.toThrow(/Invalid .reqdrive.json configuration/i);
  });

  it('local mode edits files directly in place without git sync', async () => {
    const { devDir } = await createGitFixture({ syncMode: 'local' });
    const store = new ReqDriveStore(devDir);

    const created = await store.createItem({
      type: 'subtask',
      title: 'Local only task',
      parent: 'FEAT-1-1',
    });

    expect(created.id).toBe('SUB-1-1-2');
    expect(created.sync).toBeUndefined();
    const stat = await fs.stat(created.filePath);
    expect(stat.isFile()).toBe(true);
  });

  it('direct-push executes in a temporary worktree without disturbing active branch or dirty working tree', async () => {
    const { devDir, bareDir } = await createGitFixture({ syncMode: 'direct-push' });

    // Switch developer to a feature branch with dirty tracked + untracked files
    await git(['checkout', '-b', 'feat/my-wip'], devDir);
    await fs.writeFile(path.join(devDir, 'app.ts'), 'export const version = 999;\n', 'utf8');
    await fs.writeFile(path.join(devDir, 'scratch.txt'), 'uncommitted notes\n', 'utf8');

    const store = new ReqDriveStore(devDir);
    const created = await store.createItem({
      type: 'subtask',
      title: 'Direct push task',
      parent: 'FEAT-1-1',
      state: 'Todo',
    });

    expect(created.id).toBe('SUB-1-1-2');
    expect(created.sync?.mode).toBe('direct-push');
    expect(created.sync?.defaultBranch).toBe('main');
    expect(created.sync?.branch).toBe('main');
    expect(created.sync?.commitSha).toMatch(/^[0-9a-f]{40}$/);

    // Verify commit landed on bare remote's main branch
    const remoteHead = await git(['rev-parse', 'refs/heads/main'], bareDir);
    expect(remoteHead).toBe(created.sync?.commitSha);

    // Developer's active branch and dirty files must be completely undisturbed
    expect(await git(['rev-parse', '--abbrev-ref', 'HEAD'], devDir)).toBe('feat/my-wip');
    expect(await fs.readFile(path.join(devDir, 'app.ts'), 'utf8')).toBe(
      'export const version = 999;\n'
    );
    expect(await fs.readFile(path.join(devDir, 'scratch.txt'), 'utf8')).toBe(
      'uncommitted notes\n'
    );

    // Worktree must be cleaned up
    const worktrees = await git(['worktree', 'list', '--porcelain'], devDir);
    expect(worktrees.match(/^worktree /gm)?.length).toBe(1);
  });

  it('pr-review pushes a dedicated branch, opens a PR returning immediately with PR URL, and preserves active branch', async () => {
    const { devDir, bareDir } = await createGitFixture({
      defaultBranch: 'develop',
      syncMode: 'pr-review',
    });

    await git(['checkout', '-b', 'feat/dirty-branch'], devDir);
    await fs.writeFile(path.join(devDir, 'app.ts'), 'export const dirty = true;\n', 'utf8');

    const baseBefore = await git(['rev-parse', 'refs/heads/develop'], bareDir);
    const mockPr = new MockPrCreator();
    const store = new ReqDriveStore(devDir, 'requirements', { prCreator: mockPr });

    const moved = await store.moveState('SUB-1-1-1', 'Developing');

    expect(moved.effective_state).toBe('Developing');
    expect(moved.sync?.mode).toBe('pr-review');
    expect(moved.sync?.defaultBranch).toBe('develop');
    expect(moved.sync?.prUrl).toBe('https://github.com/acme/reqdrive/pull/42');
    expect(moved.sync?.branch).toMatch(/^reqdrive\/move-sub-1-1-1-/);
    expect(moved.sync?.autoMergeEnabled).toBeUndefined();

    // Verify PR creator was called against custom defaultBranch
    expect(mockPr.createCalls).toHaveLength(1);
    expect(mockPr.createCalls[0].base).toBe('develop');
    expect(mockPr.createCalls[0].head).toBe(moved.sync?.branch);
    expect(mockPr.autoMergeCalls).toHaveLength(0);

    // Remote defaultBranch was NOT modified directly, while PR branch exists on remote
    expect(await git(['rev-parse', 'refs/heads/develop'], bareDir)).toBe(baseBefore);
    const remoteBranchSha = await git(
      ['rev-parse', `refs/heads/${moved.sync?.branch}`],
      bareDir
    );
    expect(remoteBranchSha).toBe(moved.sync?.commitSha);

    // Developer's active branch, dirty file, and local branches are clean
    expect(await git(['rev-parse', '--abbrev-ref', 'HEAD'], devDir)).toBe('feat/dirty-branch');
    expect(await fs.readFile(path.join(devDir, 'app.ts'), 'utf8')).toBe(
      'export const dirty = true;\n'
    );
    const localBranches = await git(['branch', '--list'], devDir);
    expect(localBranches).not.toContain('reqdrive/');
  });

  it('pr-auto-merge opens a PR and enables auto-merge returning immediately', async () => {
    const { devDir } = await createGitFixture({ syncMode: 'pr-auto-merge' });
    const mockPr = new MockPrCreator();
    mockPr.nextPrUrl = 'https://github.com/acme/reqdrive/pull/99';
    const store = new ReqDriveStore(devDir, 'requirements', { prCreator: mockPr });

    const assigned = await store.assignItem('SUB-1-1-1', 'Alice');

    expect(assigned.assignee).toBe('Alice');
    expect(assigned.sync?.mode).toBe('pr-auto-merge');
    expect(assigned.sync?.prUrl).toBe('https://github.com/acme/reqdrive/pull/99');
    expect(assigned.sync?.autoMergeEnabled).toBe(true);
    expect(mockPr.createCalls).toHaveLength(1);
    expect(mockPr.autoMergeCalls).toHaveLength(1);
    expect(mockPr.autoMergeCalls[0].prUrl).toBe('https://github.com/acme/reqdrive/pull/99');
  });

  it('pr-auto-merge still returns PR URL with warning if repo auto-merge fails', async () => {
    const { devDir } = await createGitFixture({ syncMode: 'pr-auto-merge' });
    const mockPr = new MockPrCreator();
    mockPr.failAutoMergeWith = new Error('Auto-merge is not enabled for this repository');
    const store = new ReqDriveStore(devDir, 'requirements', { prCreator: mockPr });

    const updated = await store.addCriterion('SUB-1-1-1', 'New criterion');

    expect(updated.sync?.prUrl).toBe('https://github.com/acme/reqdrive/pull/42');
    expect(updated.sync?.autoMergeEnabled).toBe(false);
    expect(updated.sync?.autoMergeWarning).toContain('Auto-merge is not enabled');
  });

  it('detects concurrent merge conflicts against latest defaultBranch and aborts cleanly', async () => {
    const { devDir, peerDir } = await createGitFixture({ syncMode: 'pr-review' });
    const mockPr = new MockPrCreator();

    // Simulate peer pushing a conflicting edit to SUB-1-1-1 right after our worktree commits
    const store = new ReqDriveStore(devDir, 'requirements', {
      prCreator: mockPr,
      beforeConflictCheck: async () => {
        const peerStore = new ReqDriveStore(peerDir, 'requirements', { skipSync: true });
        await peerStore.updateItem('SUB-1-1-1', { title: 'Peer conflicting title' });
        await git(['add', '-A'], peerDir);
        await git(['commit', '-m', 'peer: edit SUB-1-1-1'], peerDir);
        await git(['push', 'origin', 'main'], peerDir);
      },
    });

    await expect(
      store.updateItem('SUB-1-1-1', { title: 'Alice conflicting title' })
    ).rejects.toThrow(SyncConflictError);

    expect(mockPr.createCalls).toHaveLength(0);
    const worktrees = await git(['worktree', 'list', '--porcelain'], devDir);
    expect(worktrees.match(/^worktree /gm)?.length).toBe(1);
  });

  it('detects semantic assignee claim conflicts on latest defaultBranch', async () => {
    const { devDir, peerDir } = await createGitFixture({ syncMode: 'pr-review' });
    const mockPr = new MockPrCreator();

    // Bob claims SUB-1-1-1 on origin/main while Alice still sees it unassigned locally
    const peerStore = new ReqDriveStore(peerDir, 'requirements', { skipSync: true });
    await peerStore.assignItem('SUB-1-1-1', 'Bob');
    await git(['add', '-A'], peerDir);
    await git(['commit', '-m', 'peer: bob claims SUB-1-1-1'], peerDir);
    await git(['push', 'origin', 'main'], peerDir);

    const store = new ReqDriveStore(devDir, 'requirements', { prCreator: mockPr });

    await expect(store.assignItem('SUB-1-1-1', 'Alice')).rejects.toThrow(SyncConflictError);
    await expect(store.assignItem('SUB-1-1-1', 'Alice')).rejects.toThrow(/already assigned to "Bob"/);
    expect(mockPr.createCalls).toHaveLength(0);
  });

  it('cleans up temporary worktree when mutation fails with HardBlockError', async () => {
    const { devDir } = await createGitFixture({ syncMode: 'pr-review' });
    const mockPr = new MockPrCreator();
    const store = new ReqDriveStore(devDir, 'requirements', { prCreator: mockPr });

    // SUB-1-1-1 has an unchecked acceptance criterion -> Done is hard-blocked
    await expect(store.moveState('SUB-1-1-1', 'Done')).rejects.toThrow(HardBlockError);

    expect(mockPr.createCalls).toHaveLength(0);
    const worktrees = await git(['worktree', 'list', '--porcelain'], devDir);
    expect(worktrees.match(/^worktree /gm)?.length).toBe(1);
  });
});
