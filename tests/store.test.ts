import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resolveGitAuthor } from '../src/core/git.js';
import { ReqDriveStore } from '../src/core/store.js';
import { HardBlockError } from '../src/core/types.js';

const execFileAsync = promisify(execFile);

describe('ReqDriveStore integration', () => {
  let tmpDir: string;
  let store: ReqDriveStore;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'reqdrive-test-'));
    store = new ReqDriveStore(tmpDir);
    await store.init();
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('creates hierarchy, enforces hard blocks, and supports forced override with log', async () => {
    const epic = await store.createItem({ type: 'epic', title: 'Auth System' });
    const feat = await store.createItem({
      type: 'feature',
      title: 'OAuth Login',
      parent: epic.id,
    });
    const sub1 = await store.createItem({
      type: 'subtask',
      title: 'Setup provider',
      parent: feat.id,
      state: 'Todo',
      acceptance_criteria: ['Provider configured', 'Unit test passes'],
    });
    const sub2 = await store.createItem({
      type: 'subtask',
      title: 'Callback route',
      parent: feat.id,
      state: 'Todo',
      blocked_by: [sub1.id],
    });

    // Ready subtasks should only include sub1
    const ready = await store.getReadySubtasks();
    expect(ready.map((r) => r.id)).toEqual([sub1.id]);

    // Moving sub2 to Developing should be hard-blocked by sub1
    await expect(store.moveState(sub2.id, 'Developing')).rejects.toThrow(HardBlockError);

    // Moving sub1 to Done should be hard-blocked by unchecked criteria
    await expect(store.moveState(sub1.id, 'Done')).rejects.toThrow(HardBlockError);

    // Check off criteria and verify
    await store.toggleCriterion(sub1.id, 0, true);
    await store.toggleCriterion(sub1.id, 1, true);
    await store.addVerificationEntry(sub1.id, {
      author: 'ai-agent',
      body: 'All tests passed.',
    });

    const sub1Done = await store.moveState(sub1.id, 'Done');
    expect(sub1Done.effective_state).toBe('Done');

    // Now sub2 is unblocked and ready!
    const readyAfter = await store.getReadySubtasks();
    expect(readyAfter.map((r) => r.id)).toEqual([sub2.id]);

    // Feature and Epic should roll up to Developing (1 Done, 1 Todo)
    const featReloaded = await store.getItem(feat.id);
    const epicReloaded = await store.getItem(epic.id);
    expect(featReloaded?.effective_state).toBe('Developing');
    expect(epicReloaded?.effective_state).toBe('Developing');

    // Forced override requires reason and logs to verification_log
    await store.addCriterion(sub2.id, 'Manual check');
    await expect(store.moveState(sub2.id, 'Done', { force: true })).rejects.toThrow(
      /--reason/
    );
    const forced = await store.moveState(sub2.id, 'Done', {
      force: true,
      reason: 'Approved by owner after hotfix',
    });
    expect(forced.effective_state).toBe('Done');
    expect(forced.verification_log[0].body).toContain('FORCED transition to Done');
  });

  it('generates parent-scoped hierarchical IDs across epics and features', async () => {
    const epic1 = await store.createItem({ type: 'epic', title: 'Core' });
    const epic2 = await store.createItem({ type: 'epic', title: 'Billing' });
    expect(epic1.id).toBe('EPIC-1');
    expect(epic2.id).toBe('EPIC-2');

    const feat1a = await store.createItem({
      type: 'feature',
      title: 'Auth',
      parent: epic1.id,
    });
    const feat1b = await store.createItem({
      type: 'feature',
      title: 'Users',
      parent: epic1.id,
    });
    const feat2a = await store.createItem({
      type: 'feature',
      title: 'Invoices',
      parent: epic2.id,
    });
    expect(feat1a.id).toBe('FEAT-1-1');
    expect(feat1b.id).toBe('FEAT-1-2');
    expect(feat2a.id).toBe('FEAT-2-1');

    const sub1a1 = await store.createItem({
      type: 'subtask',
      title: 'Login endpoint',
      parent: feat1a.id,
    });
    const sub1a2 = await store.createItem({
      type: 'subtask',
      title: 'Refresh token',
      parent: feat1a.id,
    });
    const sub1b1 = await store.createItem({
      type: 'subtask',
      title: 'Profile page',
      parent: feat1b.id,
    });
    const sub2a1 = await store.createItem({
      type: 'subtask',
      title: 'PDF export',
      parent: feat2a.id,
    });

    expect(sub1a1.id).toBe('SUB-1-1-1');
    expect(sub1a2.id).toBe('SUB-1-1-2');
    expect(sub1b1.id).toBe('SUB-1-2-1');
    expect(sub2a1.id).toBe('SUB-2-1-1');

    // Legacy flat feature ID under EPIC-1 resolves to SUB-1-<f>-<s>
    const legacyFeatPath = path.join(
      store.requirementsRoot,
      'features',
      'FEAT-005-legacy.md'
    );
    await fs.writeFile(
      legacyFeatPath,
      [
        '---',
        'id: FEAT-005',
        'type: feature',
        'title: Legacy Feature',
        'parent: EPIC-1',
        'state: Preparing',
        'order: 50',
        '---',
        '',
        '## Description',
        'Legacy feature',
        '',
      ].join('\n'),
      'utf8'
    );
    const subUnderLegacy = await store.createItem({
      type: 'subtask',
      title: 'Legacy child',
      parent: 'FEAT-005',
    });
    expect(subUnderLegacy.id).toBe('SUB-1-5-1');
  });

  it('renumbers an item, renames its file, and updates parent and blocked_by references', async () => {
    const epic = await store.createItem({ type: 'epic', title: 'Platform' });
    const feat1 = await store.createItem({
      type: 'feature',
      title: 'API',
      parent: epic.id,
    });
    const feat2 = await store.createItem({
      type: 'feature',
      title: 'UI',
      parent: epic.id,
      blocked_by: [feat1.id],
    });
    const sub1 = await store.createItem({
      type: 'subtask',
      title: 'Schema',
      parent: feat1.id,
    });
    const sub2 = await store.createItem({
      type: 'subtask',
      title: 'Handler',
      parent: feat1.id,
      blocked_by: [sub1.id],
    });

    // Renumber feature and verify child parent + blocked_by updates
    const featRes = await store.renumberItem(feat1.id, 'FEAT-1-10');
    expect(featRes.oldId).toBe('FEAT-1-1');
    expect(featRes.newId).toBe('FEAT-1-10');
    expect(path.basename(featRes.newFilePath)).toBe('FEAT-1-10-api.md');
    expect(featRes.updatedReferences).toEqual(
      expect.arrayContaining([feat2.id, sub1.id, sub2.id])
    );

    await expect(fs.access(featRes.oldFilePath)).rejects.toThrow();
    await expect(fs.access(featRes.newFilePath)).resolves.toBeUndefined();

    expect((await store.getItem('FEAT-1-10'))?.title).toBe('API');
    expect(await store.getItem('FEAT-1-1')).toBeUndefined();
    expect((await store.getItem(sub1.id))?.parent).toBe('FEAT-1-10');
    expect((await store.getItem(sub2.id))?.parent).toBe('FEAT-1-10');
    expect((await store.getItem(feat2.id))?.blocked_by).toEqual(['FEAT-1-10']);

    // Renumber subtask and verify blocked_by update
    const subRes = await store.renumberItem(sub1.id, 'SUB-1-10-1');
    expect(path.basename(subRes.newFilePath)).toBe('SUB-1-10-1-schema.md');
    expect(subRes.updatedReferences).toEqual([sub2.id]);
    expect((await store.getItem(sub2.id))?.blocked_by).toEqual(['SUB-1-10-1']);

    // Validation passes cleanly
    expect(await store.validate()).toEqual([]);

    // Rejects colliding target ID or wrong type prefix
    await expect(store.renumberItem(sub2.id, 'SUB-1-10-1')).rejects.toThrow(
      /already exists/
    );
    await expect(store.renumberItem(sub2.id, 'FEAT-1-99')).rejects.toThrow(
      /Invalid new ID/
    );
  });

  it('detects duplicate IDs via validate() and resolves them via renumberItem --file', async () => {
    const epic = await store.createItem({ type: 'epic', title: 'Collab' });
    const feat = await store.createItem({
      type: 'feature',
      title: 'Sync',
      parent: epic.id,
    });
    const sub1 = await store.createItem({
      type: 'subtask',
      title: 'Branch A task',
      parent: feat.id,
    });

    // Simulate a same-feature collision merged from another branch
    const dupePath = path.join(
      store.requirementsRoot,
      'subtasks',
      `${sub1.id}-branch-b-task.md`
    );
    await fs.writeFile(
      dupePath,
      [
        '---',
        `id: ${sub1.id}`,
        'type: subtask',
        'title: Branch B task',
        `parent: ${feat.id}`,
        'state: Preparing',
        'order: 20',
        '---',
        '',
        '## Description',
        'Created in parallel on another branch',
        '',
      ].join('\n'),
      'utf8'
    );

    const issuesBefore = await store.validate();
    expect(
      issuesBefore.some(
        (i) => i.level === 'error' && i.message.includes(`Duplicate item ID: ${sub1.id}`)
      )
    ).toBe(true);

    // Ambiguous without filePath
    await expect(store.renumberItem(sub1.id, 'SUB-1-1-2')).rejects.toThrow(
      /Multiple files have ID/
    );

    // Disambiguated with filePath
    const res = await store.renumberItem(sub1.id, 'SUB-1-1-2', {
      filePath: dupePath,
    });
    expect(res.skippedReferenceRewrite).toBe(true);
    expect(path.basename(res.newFilePath)).toBe('SUB-1-1-2-branch-b-task.md');

    const issuesAfter = await store.validate();
    expect(issuesAfter).toEqual([]);
    expect((await store.getItem(sub1.id))?.title).toBe('Branch A task');
    expect((await store.getItem('SUB-1-1-2'))?.title).toBe('Branch B task');
  });

  it('persists assignee and branch and filters listItems and getReadySubtasks by assignee', async () => {
    const epic = await store.createItem({ type: 'epic', title: 'Teamwork' });
    const feat = await store.createItem({
      type: 'feature',
      title: 'Ownership',
      parent: epic.id,
    });
    const subAlice = await store.createItem({
      type: 'subtask',
      title: 'Alice task',
      parent: feat.id,
      state: 'Todo',
      assignee: 'Alice',
      branch: 'feat/alice-task',
    });
    const subBob = await store.createItem({
      type: 'subtask',
      title: 'Bob task',
      parent: feat.id,
      state: 'Todo',
      assignee: 'bob',
    });
    const subUnassigned = await store.createItem({
      type: 'subtask',
      title: 'Open task',
      parent: feat.id,
      state: 'Todo',
    });

    // Persisted in YAML frontmatter on disk
    const rawAlice = await fs.readFile(subAlice.filePath, 'utf8');
    expect(rawAlice).toContain('assignee: Alice');
    expect(rawAlice).toContain('branch: feat/alice-task');

    // Case-insensitive assignee filter on listItems
    const aliceList = await store.listItems({ assignee: 'alice' });
    expect(aliceList.map((i) => i.id)).toEqual([subAlice.id]);

    // Unassigned filter on listItems (includes epic, feat, subUnassigned)
    const unassignedSubtasks = await store.listItems({
      type: 'subtask',
      unassigned: true,
    });
    expect(unassignedSubtasks.map((i) => i.id)).toEqual([subUnassigned.id]);

    // Ready subtasks filtering
    const readyAlice = await store.getReadySubtasks({ assignee: 'alice' });
    expect(readyAlice.map((i) => i.id)).toEqual([subAlice.id]);

    const readyUnassigned = await store.getReadySubtasks({ unassigned: true });
    expect(readyUnassigned.map((i) => i.id)).toEqual([subUnassigned.id]);

    const readyBobOrOpen = await store.getReadySubtasks({
      assignee: 'bob',
      unassigned: true,
    });
    expect(readyBobOrOpen.map((i) => i.id)).toEqual([subBob.id, subUnassigned.id]);

    // assignItem updates and clears assignee + branch
    const reassigned = await store.assignItem(subUnassigned.id, 'carol', 'feat/carol');
    expect(reassigned.assignee).toBe('carol');
    expect(reassigned.branch).toBe('feat/carol');

    const cleared = await store.assignItem(subUnassigned.id, null, null);
    expect(cleared.assignee).toBeUndefined();
    expect(cleared.branch).toBeUndefined();
  });

  it('defaults verification log and --force override author from git config user.name', async () => {
    await execFileAsync('git', ['init'], { cwd: tmpDir });
    await execFileAsync('git', ['config', 'user.name', 'Alice Developer'], {
      cwd: tmpDir,
    });

    expect(await resolveGitAuthor(tmpDir)).toBe('Alice Developer');

    const epic = await store.createItem({ type: 'epic', title: 'Audit' });
    const feat = await store.createItem({
      type: 'feature',
      title: 'Logs',
      parent: epic.id,
    });
    const sub = await store.createItem({
      type: 'subtask',
      title: 'Verify author defaults',
      parent: feat.id,
      state: 'Todo',
      acceptance_criteria: ['Criterion 1'],
    });

    // Verification entry without explicit author defaults to git user.name
    const verified = await store.addVerificationEntry(sub.id, {
      body: 'Ran tests locally.',
    });
    expect(verified.verification_log[0].author).toBe('Alice Developer');

    // Explicit author overrides git user.name
    const verifiedExplicit = await store.addVerificationEntry(sub.id, {
      author: 'ci-bot',
      body: 'CI passed.',
    });
    expect(verifiedExplicit.verification_log[1].author).toBe('ci-bot');

    // --force transition without explicit author defaults to git user.name
    const forced = await store.moveState(sub.id, 'Done', {
      force: true,
      reason: 'Emergency release',
    });
    expect(forced.verification_log[2].author).toBe('Alice Developer');
    expect(forced.verification_log[2].body).toContain('FORCED transition to Done');
  });
});
