import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Plus,
  CheckSquare,
  AlertCircle,
} from 'lucide-react';
import { BlockedMerge, ComputedItem, ItemType, PRInfo, PendingPrInfo } from '../types';
import {
  AssigneeBadge,
  AssignMeButton,
  BlockedBadge,
  PendingPrBadge,
  PrBadge,
  StateBadge,
  TypeBadge,
} from './Badges';

interface TreeViewProps {
  items: ComputedItem[];
  allItems: ComputedItem[];
  prs: Record<string, PRInfo>;
  pendingPrs: Record<string, PendingPrInfo[]>;
  blockedMerges: BlockedMerge[];
  currentUser?: string;
  assigningIds: Set<string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAssignToMe: (id: string) => void;
  onCreateChild: (type: ItemType, parentId?: string) => void;
}

export function TreeView({
  items,
  allItems,
  prs,
  pendingPrs,
  blockedMerges,
  currentUser,
  assigningIds,
  selectedId,
  onSelect,
  onAssignToMe,
  onCreateChild,
}: TreeViewProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const toggle = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const visibleIds = new Set(items.map((i) => i.id));
  const blockedMergeById = new Map(blockedMerges.map((b) => [b.id, b]));

  // Keep ancestors of visible items so the tree stays coherent while filtering
  const byId = new Map(allItems.map((i) => [i.id, i]));
  const expandedVisible = new Set<string>(visibleIds);
  for (const item of items) {
    let curr = item.parent ? byId.get(item.parent) : undefined;
    while (curr) {
      expandedVisible.add(curr.id);
      curr = curr.parent ? byId.get(curr.parent) : undefined;
    }
  }

  const displayItems = allItems.filter((i) => expandedVisible.has(i.id));
  const epics = displayItems.filter((i) => i.type === 'epic');
  const featuresByEpic = new Map<string, ComputedItem[]>();
  const orphanFeatures: ComputedItem[] = [];
  const subtasksByFeature = new Map<string, ComputedItem[]>();
  const orphanSubtasks: ComputedItem[] = [];

  for (const item of displayItems) {
    if (item.type === 'feature') {
      if (item.parent && byId.has(item.parent)) {
        const list = featuresByEpic.get(item.parent) ?? [];
        list.push(item);
        featuresByEpic.set(item.parent, list);
      } else {
        orphanFeatures.push(item);
      }
    } else if (item.type === 'subtask') {
      if (item.parent && byId.has(item.parent)) {
        const list = subtasksByFeature.get(item.parent) ?? [];
        list.push(item);
        subtasksByFeature.set(item.parent, list);
      } else {
        orphanSubtasks.push(item);
      }
    }
  }

  if (displayItems.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] px-6 py-16 text-center">
        <p className="text-base font-medium">No requirements yet</p>
        <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">
          Create your first Epic here, or ask your AI coding agent to break down an epic
          into features and testable subtasks via ReqDrive MCP or CLI.
        </p>
        <button
          type="button"
          onClick={() => onCreateChild('epic')}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          New Epic
        </button>
      </div>
    );
  }

  const renderSubtask = (sub: ComputedItem, depth: number) => {
    const isSelected = selectedId === sub.id;
    const mergeWarning = blockedMergeById.get(sub.id);
    const totalCrit = sub.acceptance_criteria.length;

    return (
      <div
        key={sub.id}
        onClick={() => onSelect(sub.id)}
        style={{ paddingLeft: `${depth * 24 + 12}px` }}
        className={`group flex cursor-pointer items-center justify-between gap-3 border-b border-[var(--border-subtle)] py-2.5 pr-4 transition-colors ${
          isSelected
            ? 'bg-blue-500/10'
            : 'hover:bg-[var(--bg-subtle)]'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="font-mono text-xs text-[var(--text-muted)]">{sub.id}</span>
          <TypeBadge type="subtask" />
          <span className="truncate text-sm font-medium">{sub.title}</span>
          {mergeWarning && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300"
              title="Linked PR was merged, but hard-block checks prevent moving to Done"
            >
              <AlertCircle className="h-3 w-3" />
              PR merged — verify
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <AssignMeButton
            itemId={sub.id}
            itemTitle={sub.title}
            currentUser={currentUser}
            assignee={sub.assignee}
            busy={assigningIds.has(sub.id)}
            onAssign={onAssignToMe}
          />
          <AssigneeBadge assignee={sub.assignee} />
          {sub.prs.map((url) => (
            <PrBadge key={url} url={url} info={prs[url]} />
          ))}
          {(pendingPrs[sub.id.toUpperCase()] ?? [])
            .filter((pr) => !sub.prs.includes(pr.url))
            .map((pr) => (
              <PendingPrBadge key={pr.url} pr={pr} />
            ))}
          <BlockedBadge blockers={sub.unresolved_blockers} />
          {totalCrit > 0 && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                sub.unchecked_criteria_count === 0
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              }`}
              title="Acceptance criteria checked"
            >
              <CheckSquare className="h-3 w-3" />
              {sub.checked_criteria_count}/{totalCrit}
            </span>
          )}
          <StateBadge state={sub.effective_state} />
        </div>
      </div>
    );
  };

  const renderFeature = (feat: ComputedItem, depth: number) => {
    const isCollapsed = collapsed.has(feat.id);
    const subs = subtasksByFeature.get(feat.id) ?? [];
    const isSelected = selectedId === feat.id;

    return (
      <div key={feat.id}>
        <div
          onClick={() => onSelect(feat.id)}
          style={{ paddingLeft: `${depth * 24 + 8}px` }}
          className={`group flex cursor-pointer items-center justify-between gap-3 border-b border-[var(--border-subtle)] py-2.5 pr-4 transition-colors ${
            isSelected ? 'bg-blue-500/10' : 'hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggle(feat.id);
              }}
              className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
              aria-label={isCollapsed ? 'Expand feature' : 'Collapse feature'}
            >
              {isCollapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
            <span className="font-mono text-xs text-[var(--text-muted)]">{feat.id}</span>
            <TypeBadge type="feature" />
            <span className="truncate text-sm font-semibold">{feat.title}</span>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCreateChild('subtask', feat.id);
              }}
              className="hidden items-center gap-1 rounded px-2 py-0.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] group-hover:inline-flex"
            >
              <Plus className="h-3 w-3" />
              Subtask
            </button>
            {feat.children_count > 0 && (
              <span className="text-xs text-[var(--text-muted)]">
                {feat.children_done_count}/{feat.children_count} done
              </span>
            )}
            <AssigneeBadge assignee={feat.assignee} />
            <BlockedBadge blockers={feat.unresolved_blockers} />
            <StateBadge state={feat.effective_state} isOverride={feat.state_override} />
          </div>
        </div>
        {!isCollapsed && subs.map((s) => renderSubtask(s, depth + 1))}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {epics.map((epic) => {
        const isCollapsed = collapsed.has(epic.id);
        const features = featuresByEpic.get(epic.id) ?? [];
        const isSelected = selectedId === epic.id;
        const pct =
          epic.children_count > 0
            ? Math.round((epic.children_done_count / epic.children_count) * 100)
            : 0;

        return (
          <div
            key={epic.id}
            className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xs"
          >
            <div
              onClick={() => onSelect(epic.id)}
              className={`group flex cursor-pointer items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-3 py-3 transition-colors ${
                isSelected ? 'bg-blue-500/10' : 'bg-[var(--bg-subtle)]/50 hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggle(epic.id);
                  }}
                  className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                  aria-label={isCollapsed ? 'Expand epic' : 'Collapse epic'}
                >
                  {isCollapsed ? (
                    <ChevronRight className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>
                <span className="font-mono text-xs text-[var(--text-muted)]">{epic.id}</span>
                <TypeBadge type="epic" />
                <span className="truncate text-base font-semibold">{epic.title}</span>
              </div>

              <div className="flex shrink-0 items-center gap-3">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCreateChild('feature', epic.id);
                  }}
                  className="hidden items-center gap-1 rounded px-2 py-0.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] group-hover:inline-flex"
                >
                  <Plus className="h-3 w-3" />
                  Feature
                </button>
                {epic.children_count > 0 && (
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--border-subtle)]">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="text-xs text-[var(--text-muted)]">
                      {epic.children_done_count}/{epic.children_count}
                    </span>
                  </div>
                )}
                <AssigneeBadge assignee={epic.assignee} />
                <StateBadge state={epic.effective_state} isOverride={epic.state_override} />
              </div>
            </div>

            {!isCollapsed && (
              <div>
                {features.length === 0 ? (
                  <div className="px-10 py-4 text-xs text-[var(--text-muted)]">
                    No features under this epic yet.
                  </div>
                ) : (
                  features.map((f) => renderFeature(f, 1))
                )}
              </div>
            )}
          </div>
        );
      })}

      {(orphanFeatures.length > 0 || orphanSubtasks.length > 0) && (
        <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            Unparented Items
          </div>
          {orphanFeatures.map((f) => renderFeature(f, 0))}
          {orphanSubtasks.map((s) => renderSubtask(s, 0))}
        </div>
      )}
    </div>
  );
}
