import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ReqDriveStore } from '../src/core/store.js';
import { HardBlockError } from '../src/core/types.js';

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
});
