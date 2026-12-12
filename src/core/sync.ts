import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  MutationSyncResult,
  ReqDriveConfig,
  SyncConflictError,
} from './types.js';
import type { ReqDriveStore } from './store.js';

const execFileAsync = promisify(execFile);

export interface CreatePrParams {
  base: string;
  head: string;
  title: string;
  body: string;
  cwd: string;
}

export interface EnableAutoMergeParams {
  prUrl: string;
  cwd: string;
}

export interface PrCreator {
  createPr(params: CreatePrParams): Promise<string>;
  enableAutoMerge(params: EnableAutoMergeParams): Promise<void>;
}

export interface MutationSyncMeta {
  action: string;
  itemId?: string;
  summary: string;
  targetItemId?: string;
  localItemExisted?: boolean;
  assigneeCheck?: {
    newAssignee?: string | null;
    localAssignee?: string;
  };
}

export interface WorktreeSyncOptions {
  remote?: string;
  prCreator?: PrCreator;
  /** Optional test hook invoked after commit and before latest-defaultBranch conflict check. */
  beforeConflictCheck?: () => Promise<void>;
}

export class GhCliPrCreator implements PrCreator {
  async createPr(params: CreatePrParams): Promise<string> {
    try {
      const { stdout } = await execFileAsync(
        'gh',
        [
          'pr',
          'create',
          '--base',
          params.base,
          '--head',
          params.head,
          '--title',
          params.title,
          '--body',
          params.body,
        ],
        { cwd: params.cwd, timeout: 30_000 }
      );
      const url = extractPrUrl(stdout);
      if (!url) {
        throw new Error(`gh pr create succeeded but did not return a PR URL (output: ${stdout.trim()})`);
      }
      return url;
    } catch (err) {
      const message = formatExecError(err);
      if (message.includes('ENOENT')) {
        throw new Error('GitHub CLI (`gh`) is required for PR sync modes but is not installed.');
      }
      throw new Error(`Failed to create pull request via gh CLI: ${message}`);
    }
  }

  async enableAutoMerge(params: EnableAutoMergeParams): Promise<void> {
    try {
      await execFileAsync(
        'gh',
        ['pr', 'merge', '--auto', '--squash', params.prUrl],
        { cwd: params.cwd, timeout: 30_000 }
      );
    } catch (err) {
      throw new Error(`Failed to enable auto-merge: ${formatExecError(err)}`);
    }
  }
}

export async function runInWorktree<T>(
  repoRoot: string,
  config: ReqDriveConfig,
  meta: MutationSyncMeta,
  createWorktreeStore: (worktreePath: string) => ReqDriveStore,
  mutate: (worktreeStore: ReqDriveStore) => Promise<T>,
  options: WorktreeSyncOptions = {}
): Promise<{ result: T; sync: MutationSyncResult; worktreePath: string }> {
  const remote = options.remote ?? 'origin';
  const prCreator = options.prCreator ?? new GhCliPrCreator();
  const defaultBranch = config.defaultBranch;
  const syncMode = config.syncMode;

  if (syncMode === 'local') {
    throw new Error('runInWorktree should not be called when syncMode is "local".');
  }

  // 1. Verify we are inside a git repository
  try {
    await execGit(['rev-parse', '--git-dir'], repoRoot);
  } catch {
    throw new Error(`Non-local syncMode "${syncMode}" requires a git repository.`);
  }

  // 2. Fetch latest default branch without disturbing active branch or working tree
  try {
    await execGit(['fetch', remote, defaultBranch], repoRoot);
  } catch (err) {
    throw new Error(
      `Failed to fetch ${remote}/${defaultBranch}: ${formatExecError(err)}`
    );
  }

  const remoteRef = `refs/remotes/${remote}/${defaultBranch}`;
  let baseSha: string;
  try {
    baseSha = (await execGit(['rev-parse', '--verify', remoteRef], repoRoot)).stdout.trim();
  } catch {
    throw new Error(
      `Default branch "${defaultBranch}" not found on remote "${remote}".`
    );
  }

  // 3. Create isolated temporary git worktree
  const rawTmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'reqdrive-worktree-'));
  const tmpDir = await fs.realpath(rawTmpDir);
  const worktreePath = path.join(tmpDir, 'wt');
  const branchName =
    syncMode === 'direct-push'
      ? undefined
      : buildSyncBranchName(meta.action, meta.itemId);

  try {
    if (branchName) {
      await execGit(['worktree', 'add', '-b', branchName, worktreePath, baseSha], repoRoot);
    } else {
      await execGit(['worktree', 'add', '--detach', worktreePath, baseSha], repoRoot);
    }

    const worktreeStore = createWorktreeStore(worktreePath);

    // 4. Pre-mutation semantic conflict checks against latest defaultBranch
    if (meta.targetItemId) {
      const remoteItem = await worktreeStore.getItem(meta.targetItemId);
      if (!remoteItem && meta.localItemExisted) {
        throw new SyncConflictError(
          `Conflict on ${meta.targetItemId}: item no longer exists on ${defaultBranch}.`,
          defaultBranch
        );
      }
      if (
        remoteItem &&
        meta.assigneeCheck &&
        meta.assigneeCheck.newAssignee &&
        remoteItem.assignee
      ) {
        const remoteAssigneeLower = remoteItem.assignee.toLowerCase();
        const newAssigneeLower = meta.assigneeCheck.newAssignee.toLowerCase();
        const localAssigneeLower = (meta.assigneeCheck.localAssignee ?? '').toLowerCase();
        if (
          remoteAssigneeLower !== newAssigneeLower &&
          remoteAssigneeLower !== localAssigneeLower
        ) {
          throw new SyncConflictError(
            `Conflict on ${meta.targetItemId}: already assigned to "${remoteItem.assignee}" on ${defaultBranch}.`,
            defaultBranch,
            [path.relative(worktreePath, remoteItem.filePath)]
          );
        }
      }
    }

    // 5. Execute the mutation inside the temporary worktree
    const result = await mutate(worktreeStore);

    // 6. Stage and commit changes inside the worktree
    await execGit(['add', '-A', '--', config.requirementsDir], worktreePath);

    const hasChanges = await hasStagedChanges(worktreePath);
    if (!hasChanges) {
      return {
        result,
        worktreePath,
        sync: {
          mode: syncMode,
          defaultBranch,
          noChanges: true,
        },
      };
    }

    const commitMessage = `reqdrive: ${meta.summary}`;
    await execGit(['commit', '-m', commitMessage], worktreePath);
    let commitSha = (await execGit(['rev-parse', 'HEAD'], worktreePath)).stdout.trim();

    if (options.beforeConflictCheck) {
      await options.beforeConflictCheck();
    }

    // 7. Re-fetch defaultBranch and detect merge conflicts against the latest defaultBranch
    await execGit(['fetch', remote, defaultBranch], worktreePath);
    const latestBaseSha = (
      await execGit(['rev-parse', '--verify', remoteRef], worktreePath)
    ).stdout.trim();

    if (latestBaseSha !== baseSha) {
      const conflictCheck = await checkMergeTreeConflict(
        worktreePath,
        latestBaseSha,
        commitSha
      );
      if (conflictCheck.hasConflict) {
        const fileList =
          conflictCheck.conflictingFiles.length > 0
            ? ` in ${conflictCheck.conflictingFiles.join(', ')}`
            : '';
        throw new SyncConflictError(
          `Conflict detected against latest ${defaultBranch}${fileList}. Pull latest changes and retry.`,
          defaultBranch,
          conflictCheck.conflictingFiles
        );
      }

      // Clean merge possible: for direct-push, rebase onto latest defaultBranch so push fast-forwards
      if (syncMode === 'direct-push') {
        try {
          await execGit(['rebase', latestBaseSha], worktreePath);
          commitSha = (await execGit(['rev-parse', 'HEAD'], worktreePath)).stdout.trim();
        } catch {
          await execGit(['rebase', '--abort'], worktreePath).catch(() => undefined);
          throw new SyncConflictError(
            `Conflict detected while rebasing onto latest ${defaultBranch}. Pull latest changes and retry.`,
            defaultBranch
          );
        }
      }
    }

    // 8. Push (and open PR for pr-auto-merge / pr-review)
    if (syncMode === 'direct-push') {
      try {
        await execGit(['push', remote, `HEAD:refs/heads/${defaultBranch}`], worktreePath);
      } catch (err) {
        const msg = formatExecError(err);
        if (
          msg.includes('non-fast-forward') ||
          msg.includes('fetch first') ||
          msg.includes('rejected')
        ) {
          throw new SyncConflictError(
            `Failed to push to ${defaultBranch}: remote branch advanced concurrently. Retry the mutation.`,
            defaultBranch
          );
        }
        throw new Error(`Failed to push to ${remote}/${defaultBranch}: ${msg}`);
      }

      return {
        result,
        worktreePath,
        sync: {
          mode: syncMode,
          defaultBranch,
          branch: defaultBranch,
          commitSha,
        },
      };
    }

    // pr-auto-merge or pr-review
    const prBranch = branchName!;
    try {
      await execGit(['push', '-u', remote, prBranch], worktreePath);
    } catch (err) {
      throw new Error(`Failed to push branch ${prBranch} to ${remote}: ${formatExecError(err)}`);
    }

    const prTitle = commitMessage;
    const prBody = [
      `Automated requirement mutation created by ReqDrive (\`syncMode: ${syncMode}\`).`,
      '',
      `- **Action:** ${meta.action}`,
      ...(meta.itemId ? [`- **Item:** ${meta.itemId}`] : []),
      `- **Summary:** ${meta.summary}`,
      `- **Base branch:** \`${defaultBranch}\``,
    ].join('\n');

    const prUrl = await prCreator.createPr({
      base: defaultBranch,
      head: prBranch,
      title: prTitle,
      body: prBody,
      cwd: worktreePath,
    });

    if (syncMode === 'pr-auto-merge') {
      let autoMergeEnabled = true;
      let autoMergeWarning: string | undefined;
      try {
        await prCreator.enableAutoMerge({ prUrl, cwd: worktreePath });
      } catch (err) {
        autoMergeEnabled = false;
        autoMergeWarning = err instanceof Error ? err.message : String(err);
      }

      return {
        result,
        worktreePath,
        sync: {
          mode: syncMode,
          defaultBranch,
          branch: prBranch,
          commitSha,
          prUrl,
          autoMergeEnabled,
          ...(autoMergeWarning ? { autoMergeWarning } : {}),
        },
      };
    }

    return {
      result,
      worktreePath,
      sync: {
        mode: syncMode,
        defaultBranch,
        branch: prBranch,
        commitSha,
        prUrl,
      },
    };
  } finally {
    // 9. Always clean up the temporary worktree and temporary local branch ref
    await execGit(['worktree', 'remove', '--force', worktreePath], repoRoot).catch(
      () => undefined
    );
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    await execGit(['worktree', 'prune'], repoRoot).catch(() => undefined);
    if (branchName) {
      await execGit(['branch', '-D', branchName], repoRoot).catch(() => undefined);
    }
  }
}

async function execGit(args: string[], cwd: string) {
  return execFileAsync('git', args, {
    cwd,
    maxBuffer: 10 * 1024 * 1024,
  });
}

async function hasStagedChanges(cwd: string): Promise<boolean> {
  try {
    await execGit(['diff', '--cached', '--quiet'], cwd);
    return false;
  } catch {
    return true;
  }
}

async function checkMergeTreeConflict(
  cwd: string,
  baseSha: string,
  headSha: string
): Promise<{ hasConflict: boolean; conflictingFiles: string[] }> {
  try {
    await execGit(['merge-tree', '--write-tree', baseSha, headSha], cwd);
    return { hasConflict: false, conflictingFiles: [] };
  } catch (err) {
    const stdout =
      typeof err === 'object' && err !== null && 'stdout' in err
        ? String((err as { stdout?: unknown }).stdout ?? '')
        : '';
    const stderr =
      typeof err === 'object' && err !== null && 'stderr' in err
        ? String((err as { stderr?: unknown }).stderr ?? '')
        : '';
    const combined = `${stdout}\n${stderr}`;
    const files = new Set<string>();
    for (const line of combined.split(/\r?\n/)) {
      const m = line.match(/CONFLICT\s*\([^)]+\):\s*.*?\bin\s+(.+)$/i);
      if (m) {
        files.add(m[1].trim());
      }
    }
    return {
      hasConflict: true,
      conflictingFiles: Array.from(files),
    };
  }
}

function buildSyncBranchName(action: string, itemId?: string): string {
  const slugAction = slugifySegment(action);
  const slugId = itemId ? `-${slugifySegment(itemId)}` : '';
  const ts = new Date()
    .toISOString()
    .replace(/[-:T]/g, '')
    .slice(0, 14);
  const rand = crypto.randomBytes(2).toString('hex');
  return `reqdrive/${slugAction}${slugId}-${ts}-${rand}`;
}

function slugifySegment(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'change'
  );
}

function extractPrUrl(stdout: string): string | undefined {
  const matches = stdout.match(/https?:\/\/[^\s]+/g);
  if (!matches || matches.length === 0) return undefined;
  return matches[matches.length - 1].trim();
}

function formatExecError(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    const stderr = 'stderr' in err ? String((err as { stderr?: unknown }).stderr ?? '').trim() : '';
    if (stderr) return stderr;
  }
  return err instanceof Error ? err.message : String(err);
}
