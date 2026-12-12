import { useState } from 'react';
import { CheckSquare, AlertCircle } from 'lucide-react';
import { BlockedMerge, ComputedItem, ITEM_STATES, ItemState, PRInfo, PendingPrInfo } from '../types';
import { AssigneeBadge, AssignMeButton, BlockedBadge, PendingPrBadge, PrBadge, TypeBadge } from './Badges';

interface KanbanBoardProps {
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
  onMove: (id: string, targetState: ItemState) => void;
}

const COLUMN_ACCENT: Record<ItemState, string> = {
  Preparing: 'border-t-slate-400',
  Todo: 'border-t-sky-500',
  Developing: 'border-t-amber-500',
  Done: 'border-t-emerald-500',
};

export function KanbanBoard({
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
  onMove,
}: KanbanBoardProps) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverState, setDragOverState] = useState<ItemState | null>(null);

  const byId = new Map(allItems.map((i) => [i.id, i]));
  const blockedMergeById = new Map(blockedMerges.map((b) => [b.id, b]));

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:min-h-0 xl:flex-1 xl:grid-cols-4 xl:grid-rows-1">
      {ITEM_STATES.map((state) => {
        const colItems = items.filter((i) => i.effective_state === state);
        const isOver = dragOverState === state;

        return (
          <div
            key={state}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverState(state);
            }}
            onDragLeave={() => setDragOverState(null)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOverState(null);
              const id = e.dataTransfer.getData('text/plain') || draggedId;
              setDraggedId(null);
              if (id) {
                const item = byId.get(id);
                if (item && item.effective_state !== state) {
                  onMove(id, state);
                }
              }
            }}
            className={`flex min-h-[18rem] max-h-[70dvh] flex-col rounded-xl border border-t-4 border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3 transition-colors xl:min-h-0 xl:max-h-none xl:h-full ${
              COLUMN_ACCENT[state]
            } ${isOver ? 'ring-2 ring-blue-500/60 bg-blue-500/5' : ''}`}
          >
            <div className="mb-3 flex shrink-0 items-center justify-between px-1">
              <h2 className="text-sm font-semibold">{state}</h2>
              <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                {colItems.length}
              </span>
            </div>

            <div className="kanban-column-scroll flex min-h-0 flex-1 flex-col gap-2.5 px-0.5 py-0.5 pr-1">
              {colItems.map((item) => {
                const parent = item.parent ? byId.get(item.parent) : undefined;
                const isSelected = selectedId === item.id;
                const mergeWarning = blockedMergeById.get(item.id);
                const totalCrit = item.acceptance_criteria.length;

                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(e) => {
                      setDraggedId(item.id);
                      e.dataTransfer.setData('text/plain', item.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => {
                      setDraggedId(null);
                      setDragOverState(null);
                    }}
                    onClick={() => onSelect(item.id)}
                    className={`cursor-grab rounded-lg border bg-[var(--bg-surface)] p-3 shadow-xs transition-all active:cursor-grabbing ${
                      isSelected
                        ? 'border-blue-500 ring-1 ring-blue-500/40'
                        : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        {item.id}
                      </span>
                      <TypeBadge type={item.type} />
                    </div>

                    <p className="text-sm font-medium leading-snug">{item.title}</p>

                    {parent && (
                      <p className="mt-1 truncate text-xs text-[var(--text-muted)]">
                        {parent.id}: {parent.title}
                      </p>
                    )}

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {item.type === 'subtask' && (
                        <AssignMeButton
                          itemId={item.id}
                          itemTitle={item.title}
                          currentUser={currentUser}
                          assignee={item.assignee}
                          busy={assigningIds.has(item.id)}
                          onAssign={onAssignToMe}
                        />
                      )}
                      <AssigneeBadge assignee={item.assignee} />
                      {totalCrit > 0 && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            item.unchecked_criteria_count === 0
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          <CheckSquare className="h-3 w-3" />
                          {item.checked_criteria_count}/{totalCrit}
                        </span>
                      )}

                      <BlockedBadge blockers={item.unresolved_blockers} />

                      {item.prs.map((url) => (
                        <PrBadge key={url} url={url} info={prs[url]} />
                      ))}

                      {(pendingPrs[item.id.toUpperCase()] ?? [])
                        .filter((pr) => !item.prs.includes(pr.url))
                        .map((pr) => (
                          <PendingPrBadge key={pr.url} pr={pr} />
                        ))}

                      {mergeWarning && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                          <AlertCircle className="h-3 w-3" />
                          PR merged — verify
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}

              {colItems.length === 0 && (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[var(--border-subtle)] p-4 text-xs text-[var(--text-muted)]">
                  Drop items here
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
