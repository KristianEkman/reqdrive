import { describe, it, expect } from 'vitest';
import {
  checkStateTransition,
  computeAllItems,
  computeDerivedState,
  detectDependencyCycle,
} from '../src/core/rules.js';
import { ReqItem } from '../src/core/types.js';

function makeItem(overrides: Partial<ReqItem>): ReqItem {
  return {
    id: 'SUB-001',
    type: 'subtask',
    title: 'Test item',
    state: 'Preparing',
    order: 10,
    blocked_by: [],
    prs: [],
    created_at: '2026-12-11T00:00:00Z',
    updated_at: '2026-12-11T00:00:00Z',
    description: '',
    acceptance_criteria: [],
    verification_log: [],
    filePath: '/tmp/item.md',
    ...overrides,
  };
}

describe('Hybrid rollup rules', () => {
  it('computes derived states correctly', () => {
    expect(computeDerivedState([])).toBeUndefined();
    expect(computeDerivedState(['Preparing', 'Preparing'])).toBe('Preparing');
    expect(computeDerivedState(['Preparing', 'Todo'])).toBe('Todo');
    expect(computeDerivedState(['Todo', 'Developing'])).toBe('Developing');
    expect(computeDerivedState(['Done', 'Todo'])).toBe('Developing');
    expect(computeDerivedState(['Done', 'Done'])).toBe('Done');
  });

  it('rolls up subtasks -> feature -> epic and respects manual override', () => {
    const items: ReqItem[] = [
      makeItem({ id: 'EPIC-001', type: 'epic', state: 'Preparing' }),
      makeItem({
        id: 'FEAT-001',
        type: 'feature',
        parent: 'EPIC-001',
        state: 'Preparing',
      }),
      makeItem({
        id: 'FEAT-002',
        type: 'feature',
        parent: 'EPIC-001',
        state: 'Todo',
        state_override: true,
      }),
      makeItem({
        id: 'SUB-001',
        type: 'subtask',
        parent: 'FEAT-001',
        state: 'Done',
      }),
      makeItem({
        id: 'SUB-002',
        type: 'subtask',
        parent: 'FEAT-002',
        state: 'Done',
      }),
    ];

    const computed = new Map(computeAllItems(items).map((i) => [i.id, i]));
    expect(computed.get('FEAT-001')?.effective_state).toBe('Done');
    expect(computed.get('FEAT-002')?.derived_state).toBe('Done');
    expect(computed.get('FEAT-002')?.effective_state).toBe('Todo'); // overridden
    expect(computed.get('EPIC-001')?.effective_state).toBe('Developing'); // mix of Done + Todo
  });
});

describe('Hard blocks & cycle detection', () => {
  it('hard-blocks moving subtask to Done when acceptance criteria are unchecked', () => {
    const items = computeAllItems([
      makeItem({
        id: 'SUB-001',
        state: 'Developing',
        acceptance_criteria: [
          { text: 'Works', checked: true },
          { text: 'Tested', checked: false },
        ],
      }),
    ]);
    const map = new Map(items.map((i) => [i.id, i]));
    const result = checkStateTransition(map.get('SUB-001')!, 'Done', map);
    expect(result.allowed).toBe(false);
    expect(result.reasons[0].code).toBe('UNCHECKED_CRITERIA');
  });

  it('hard-blocks moving subtask to Developing or Done when blocked_by is unfinished', () => {
    const items = computeAllItems([
      makeItem({ id: 'SUB-001', state: 'Developing' }),
      makeItem({ id: 'SUB-002', state: 'Todo', blocked_by: ['SUB-001'] }),
    ]);
    const map = new Map(items.map((i) => [i.id, i]));
    const devCheck = checkStateTransition(map.get('SUB-002')!, 'Developing', map);
    expect(devCheck.allowed).toBe(false);
    expect(devCheck.reasons[0].code).toBe('UNRESOLVED_BLOCKERS');

    const doneCheck = checkStateTransition(map.get('SUB-002')!, 'Done', map);
    expect(doneCheck.allowed).toBe(false);
    expect(doneCheck.reasons[0].code).toBe('UNRESOLVED_BLOCKERS');
  });

  it('detects direct and transitive dependency cycles', () => {
    const map = new Map<string, Pick<ReqItem, 'id' | 'blocked_by'>>([
      ['SUB-001', { id: 'SUB-001', blocked_by: ['SUB-002'] }],
      ['SUB-002', { id: 'SUB-002', blocked_by: ['SUB-003'] }],
      ['SUB-003', { id: 'SUB-003', blocked_by: [] }],
    ]);

    expect(detectDependencyCycle(map, 'SUB-003', ['SUB-001'])).toEqual([
      'SUB-003',
      'SUB-001',
      'SUB-002',
      'SUB-003',
    ]);
    expect(detectDependencyCycle(map, 'SUB-003', ['SUB-003'])).toEqual([
      'SUB-003',
      'SUB-003',
    ]);
    expect(detectDependencyCycle(map, 'SUB-003', [])).toBeNull();
  });
});
