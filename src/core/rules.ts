import {
  ComputedItem,
  ItemState,
  ReqItem,
  TransitionBlockReason,
  TransitionCheckResult,
  ValidationIssue,
} from './types.js';

export function computeDerivedState(childStates: ItemState[]): ItemState | undefined {
  if (childStates.length === 0) return undefined;
  if (childStates.every((s) => s === 'Done')) return 'Done';
  if (childStates.some((s) => s === 'Developing' || s === 'Done')) return 'Developing';
  if (childStates.some((s) => s === 'Todo')) return 'Todo';
  return 'Preparing';
}

export function computeAllItems(items: ReqItem[]): ComputedItem[] {
  const byId = new Map<string, ComputedItem>();

  // Initialize base computed items
  for (const item of items) {
    const unchecked = item.acceptance_criteria.filter((c) => !c.checked).length;
    const checked = item.acceptance_criteria.length - unchecked;
    byId.set(item.id, {
      ...item,
      effective_state: item.state,
      unresolved_blockers: [],
      unchecked_criteria_count: unchecked,
      checked_criteria_count: checked,
      children_count: 0,
      children_done_count: 0,
    });
  }

  // Group children by parent ID
  const childrenByParent = new Map<string, ComputedItem[]>();
  for (const item of byId.values()) {
    if (item.parent) {
      const list = childrenByParent.get(item.parent) ?? [];
      list.push(item);
      childrenByParent.set(item.parent, list);
    }
  }

  // Bottom-up rollup: features first, then epics
  const rollupForType = (type: 'feature' | 'epic') => {
    for (const item of byId.values()) {
      if (item.type !== type) continue;
      const children = childrenByParent.get(item.id) ?? [];
      item.children_count = children.length;
      item.children_done_count = children.filter((c) => c.effective_state === 'Done').length;
      const derived = computeDerivedState(children.map((c) => c.effective_state));
      item.derived_state = derived;
      item.effective_state = item.state_override ? item.state : (derived ?? item.state);
    }
  };

  rollupForType('feature');
  rollupForType('epic');

  // Compute unresolved blockers using effective_state
  for (const item of byId.values()) {
    item.unresolved_blockers = item.blocked_by.filter((blockerId) => {
      const blocker = byId.get(blockerId);
      return !blocker || blocker.effective_state !== 'Done';
    });
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.id.localeCompare(b.id, undefined, { numeric: true });
  });
}

export function detectDependencyCycle(
  itemsById: Map<string, Pick<ReqItem, 'id' | 'blocked_by'>>,
  itemId: string,
  candidateBlockedBy: string[]
): string[] | null {
  if (candidateBlockedBy.includes(itemId)) {
    return [itemId, itemId];
  }

  const getBlockers = (id: string): string[] => {
    if (id === itemId) return candidateBlockedBy;
    return itemsById.get(id)?.blocked_by ?? [];
  };

  const visited = new Set<string>();
  const path: string[] = [itemId];

  const dfs = (current: string): string[] | null => {
    for (const dep of getBlockers(current)) {
      if (dep === itemId) {
        return [...path, dep];
      }
      if (!visited.has(dep)) {
        visited.add(dep);
        path.push(dep);
        const found = dfs(dep);
        if (found) return found;
        path.pop();
      }
    }
    return null;
  };

  return dfs(itemId);
}

export function checkStateTransition(
  item: ComputedItem,
  targetState: ItemState,
  allComputed: Map<string, ComputedItem>
): TransitionCheckResult {
  const reasons: TransitionBlockReason[] = [];

  if (targetState === 'Developing' || targetState === 'Done') {
    if (item.unresolved_blockers.length > 0) {
      const details = item.unresolved_blockers.map((blockerId) => {
        const blocker = allComputed.get(blockerId);
        return blocker
          ? `${blocker.id} (${blocker.effective_state}): ${blocker.title}`
          : `${blockerId} (not found)`;
      });
      reasons.push({
        code: 'UNRESOLVED_BLOCKERS',
        message: `Blocked by ${item.unresolved_blockers.length} unfinished item(s): ${item.unresolved_blockers.join(', ')}`,
        details,
      });
    }
  }

  if (targetState === 'Done') {
    if (item.type === 'subtask') {
      const unchecked = item.acceptance_criteria.filter((c) => !c.checked);
      if (unchecked.length > 0) {
        reasons.push({
          code: 'UNCHECKED_CRITERIA',
          message: `${unchecked.length} acceptance criteri${unchecked.length === 1 ? 'on is' : 'a are'} still unchecked`,
          details: unchecked.map((c) => c.text),
        });
      }
    } else {
      const incompleteChildren = Array.from(allComputed.values()).filter(
        (child) => child.parent === item.id && child.effective_state !== 'Done'
      );
      if (incompleteChildren.length > 0) {
        reasons.push({
          code: 'INCOMPLETE_CHILDREN',
          message: `${incompleteChildren.length} child item(s) are not Done`,
          details: incompleteChildren.map(
            (c) => `${c.id} (${c.effective_state}): ${c.title}`
          ),
        });
      }
    }
  }

  return {
    allowed: reasons.length === 0,
    reasons,
  };
}

export function validateItems(items: ReqItem[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const byId = new Map<string, ReqItem>();
  const byUpperId = new Map<string, ReqItem[]>();

  for (const item of items) {
    const key = item.id.toUpperCase();
    const list = byUpperId.get(key) ?? [];
    list.push(item);
    byUpperId.set(key, list);
    byId.set(item.id, item);
  }

  for (const [, dupes] of byUpperId) {
    if (dupes.length > 1) {
      const files = dupes.map((d) => d.filePath).join(', ');
      for (const dupe of dupes.slice(1)) {
        issues.push({
          level: 'error',
          itemId: dupe.id,
          filePath: dupe.filePath,
          message: `Duplicate item ID: ${dupe.id} (found in ${files})`,
        });
      }
    }
  }

  for (const item of items) {
    if (item.type === 'epic' && item.parent) {
      issues.push({
        level: 'error',
        itemId: item.id,
        filePath: item.filePath,
        message: `Epic ${item.id} should not have a parent (${item.parent})`,
      });
    }
    if (item.type === 'feature') {
      if (!item.parent) {
        issues.push({
          level: 'warning',
          itemId: item.id,
          filePath: item.filePath,
          message: `Feature ${item.id} has no parent epic`,
        });
      } else {
        const parent = byId.get(item.parent);
        if (!parent || parent.type !== 'epic') {
          issues.push({
            level: 'error',
            itemId: item.id,
            filePath: item.filePath,
            message: `Feature ${item.id} references invalid parent epic: ${item.parent}`,
          });
        }
      }
    }
    if (item.type === 'subtask') {
      if (!item.parent) {
        issues.push({
          level: 'warning',
          itemId: item.id,
          filePath: item.filePath,
          message: `Subtask ${item.id} has no parent feature`,
        });
      } else {
        const parent = byId.get(item.parent);
        if (!parent || parent.type !== 'feature') {
          issues.push({
            level: 'error',
            itemId: item.id,
            filePath: item.filePath,
            message: `Subtask ${item.id} references invalid parent feature: ${item.parent}`,
          });
        }
      }
    }

    for (const dep of item.blocked_by) {
      if (!byId.has(dep)) {
        issues.push({
          level: 'error',
          itemId: item.id,
          filePath: item.filePath,
          message: `${item.id} is blocked_by unknown item: ${dep}`,
        });
      }
    }

    const cycle = detectDependencyCycle(byId, item.id, item.blocked_by);
    if (cycle) {
      issues.push({
        level: 'error',
        itemId: item.id,
        filePath: item.filePath,
        message: `Dependency cycle detected: ${cycle.join(' -> ')}`,
      });
    }

    if (item.type === 'subtask' && item.state === 'Done') {
      const unchecked = item.acceptance_criteria.filter((c) => !c.checked);
      if (unchecked.length > 0) {
        issues.push({
          level: 'warning',
          itemId: item.id,
          filePath: item.filePath,
          message: `${item.id} is marked Done but has ${unchecked.length} unchecked acceptance criteria`,
        });
      }
    }
  }

  return issues;
}
