import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FolderGit2,
  Kanban,
  ListTree,
  Plus,
  RefreshCw,
  Search,
  AlertTriangle,
} from 'lucide-react';
import { api } from './api';
import {
  ApiHardBlockError,
  AppState,
  ITEM_STATES,
  ItemState,
  ItemType,
  TransitionBlockReason,
} from './types';
import { TreeView } from './components/TreeView';
import { KanbanBoard } from './components/KanbanBoard';
import { DetailDrawer } from './components/DetailDrawer';
import { CreateItemDialog, HardBlockDialog } from './components/Dialogs';

type ViewMode = 'tree' | 'board';

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [view, setView] = useState<ViewMode>('tree');
  const [boardLevel, setBoardLevel] = useState<ItemType | 'all'>('subtask');
  const [search, setSearch] = useState('');
  const [epicFilter, setEpicFilter] = useState('');
  const [stateFilter, setStateFilter] = useState<ItemState | ''>('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [readyOnly, setReadyOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [assigningIds, setAssigningIds] = useState<Set<string>>(() => new Set());

  const [createModal, setCreateModal] = useState<{
    open: boolean;
    type: ItemType;
    parent?: string;
  }>({ open: false, type: 'epic' });

  const [hardBlock, setHardBlock] = useState<{
    itemId: string;
    targetState: ItemState;
    reasons: TransitionBlockReason[];
  } | null>(null);

  const [toast, setToast] = useState<{ message: string; kind: 'info' | 'error' } | null>(
    null
  );

  const showToast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    setToast({ message, kind });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 3500);
  }, []);

  const loadState = useCallback(async () => {
    try {
      const data = await api.getState();
      setState(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load state', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadState();

    const es = new EventSource('/api/events');
    es.addEventListener('update', () => {
      void loadState();
    });
    return () => es.close();
  }, [loadState]);

  const handleSyncGitHub = async () => {
    setSyncing(true);
    try {
      const res = await api.syncGitHub();
      await loadState();
      const pendingCount = Object.values(res.pendingPrs ?? {}).reduce(
        (sum, list) => sum + list.length,
        0
      );
      if (res.autoTransitioned.length > 0) {
        showToast(
          `Synced GitHub — moved ${res.autoTransitioned.map((t) => t.id).join(', ')} to Done`
        );
      } else if (res.blockedMerges.length > 0) {
        showToast(
          `Synced GitHub — ${res.blockedMerges.length} merged PR(s) still need verification`,
          'error'
        );
      } else if (pendingCount > 0) {
        showToast(`GitHub PR statuses updated (${pendingCount} pending PR${pendingCount === 1 ? '' : 's'})`);
      } else {
        showToast('GitHub PR statuses updated');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sync failed', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleMove = async (id: string, targetState: ItemState) => {
    try {
      await api.moveState(id, targetState);
      await loadState();
      showToast(`Moved ${id} → ${targetState}`);
    } catch (err) {
      if (err instanceof ApiHardBlockError) {
        setHardBlock({
          itemId: err.itemId,
          targetState: err.targetState,
          reasons: err.reasons,
        });
      } else {
        showToast(err instanceof Error ? err.message : String(err), 'error');
      }
    }
  };

  const handleForceMove = async (
    id: string,
    targetState: ItemState,
    reason: string
  ) => {
    try {
      await api.moveState(id, targetState, { force: true, reason });
      await loadState();
      showToast(`Forced ${id} → ${targetState}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleAssignToMe = useCallback(
    async (id: string) => {
      const currentUser = state?.currentUser?.trim();
      if (!currentUser) return;
      setAssigningIds((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        return next;
      });
      try {
        await api.updateItem(id, { assignee: currentUser });
        await loadState();
        showToast(`Assigned ${id} to ${currentUser}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        setAssigningIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    },
    [state?.currentUser, loadState, showToast]
  );

  const allItems = state?.items ?? [];
  const epics = useMemo(() => allItems.filter((i) => i.type === 'epic'), [allItems]);
  const assignees = useMemo(() => {
    const names = new Set<string>();
    for (const item of allItems) {
      if (item.assignee) names.add(item.assignee);
    }
    if (state?.currentUser) {
      names.add(state.currentUser);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [allItems, state?.currentUser]);

  // Filter items according to search, epic, state, assignee, and ready-only toggles
  const filteredItems = useMemo(() => {
    const byId = new Map(allItems.map((i) => [i.id, i]));
    const belongsToEpic = (id: string, targetEpicId: string): boolean => {
      if (id === targetEpicId) return true;
      const item = byId.get(id);
      if (!item?.parent) return false;
      return belongsToEpic(item.parent, targetEpicId);
    };

    const q = search.trim().toLowerCase();

    return allItems.filter((item) => {
      if (epicFilter && !belongsToEpic(item.id, epicFilter)) return false;
      if (stateFilter && item.effective_state !== stateFilter) return false;
      if (assigneeFilter === '__unassigned__') {
        if (item.assignee) return false;
      } else if (assigneeFilter) {
        if (item.assignee?.toLowerCase() !== assigneeFilter.toLowerCase()) return false;
      }
      if (readyOnly) {
        if (
          item.type !== 'subtask' ||
          item.effective_state !== 'Todo' ||
          item.unresolved_blockers.length > 0
        ) {
          return false;
        }
      }
      if (q) {
        const hay = `${item.id} ${item.title} ${item.description} ${item.assignee ?? ''} ${item.branch ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allItems, epicFilter, stateFilter, assigneeFilter, readyOnly, search]);

  const boardItems = useMemo(() => {
    if (boardLevel === 'all') return filteredItems;
    return filteredItems.filter((i) => i.type === boardLevel);
  }, [filteredItems, boardLevel]);

  const selectedItem = useMemo(
    () => allItems.find((i) => i.id === selectedId) ?? null,
    [allItems, selectedId]
  );

  const errorCount = (state?.issues ?? []).filter((i) => i.level === 'error').length;

  return (
    <div
      className={`flex min-h-dvh flex-col ${
        view === 'board' ? 'xl:h-dvh xl:overflow-hidden' : ''
      }`}
    >
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">
              RD
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight">ReqDrive</span>
                {state && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-xs text-[var(--text-secondary)]">
                    <FolderGit2 className="h-3.5 w-3.5" />
                    {state.repoName}
                  </span>
                )}
                {errorCount > 0 && (
                  <span
                    className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 text-xs font-medium text-rose-600 dark:text-rose-400"
                    title="Validation errors in requirements/"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {errorCount} issue(s)
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* View Toggle */}
            <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5">
              <button
                type="button"
                onClick={() => setView('tree')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  view === 'tree'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <ListTree className="h-3.5 w-3.5" />
                Tree
              </button>
              <button
                type="button"
                onClick={() => setView('board')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  view === 'board'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Kanban className="h-3.5 w-3.5" />
                Board
              </button>
            </div>

            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncGitHub()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              Sync GitHub
            </button>

            <button
              type="button"
              onClick={() => setCreateModal({ open: true, type: 'epic' })}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              New
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2.5 border-t border-[var(--border-subtle)] px-4 py-2 sm:px-6">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, title, description..."
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] py-1 pr-3 pl-8 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>

          <select
            value={epicFilter}
            onChange={(e) => setEpicFilter(e.target.value)}
            aria-label="Filter by epic"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs"
          >
            <option value="">All Epics</option>
            {epics.map((e) => (
              <option key={e.id} value={e.id}>
                {e.id}: {e.title}
              </option>
            ))}
          </select>

          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value as ItemState | '')}
            aria-label="Filter by state"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs"
          >
            <option value="">All States</option>
            {ITEM_STATES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            aria-label="Filter by assignee"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs"
          >
            <option value="">All Assignees</option>
            <option value="__unassigned__">Unassigned</option>
            {assignees.map((name) => (
              <option key={name} value={name}>
                {name}
                {state?.currentUser === name ? ' (me)' : ''}
              </option>
            ))}
          </select>

          {view === 'board' && (
            <select
              value={boardLevel}
              onChange={(e) => setBoardLevel(e.target.value as ItemType | 'all')}
              aria-label="Board item level"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs"
            >
              <option value="subtask">Subtasks</option>
              <option value="feature">Features</option>
              <option value="epic">Epics</option>
              <option value="all">All Levels</option>
            </select>
          )}

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs">
            <input
              type="checkbox"
              checked={readyOnly}
              onChange={(e) => setReadyOnly(e.target.checked)}
              className="h-3.5 w-3.5"
            />
            Ready for AI (unblocked Todo)
          </label>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 ${
          view === 'board' ? 'xl:flex xl:min-h-0 xl:flex-col xl:overflow-hidden' : ''
        }`}
      >
        {loading ? (
          <div className="py-20 text-center text-sm text-[var(--text-muted)]">
            Loading requirements...
          </div>
        ) : view === 'tree' ? (
          <TreeView
            items={filteredItems}
            allItems={allItems}
            prs={state?.prs ?? {}}
            pendingPrs={state?.pendingPrs ?? {}}
            blockedMerges={state?.blockedMerges ?? []}
            currentUser={state?.currentUser}
            assigningIds={assigningIds}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onAssignToMe={(id) => void handleAssignToMe(id)}
            onCreateChild={(type, parent) =>
              setCreateModal({ open: true, type, parent })
            }
          />
        ) : (
          <KanbanBoard
            items={boardItems}
            allItems={allItems}
            prs={state?.prs ?? {}}
            pendingPrs={state?.pendingPrs ?? {}}
            blockedMerges={state?.blockedMerges ?? []}
            currentUser={state?.currentUser}
            assigningIds={assigningIds}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onAssignToMe={(id) => void handleAssignToMe(id)}
            onMove={(id, target) => void handleMove(id, target)}
          />
        )}
      </main>

      {/* Detail Drawer */}
      {selectedItem && (
        <DetailDrawer
          item={selectedItem}
          allItems={allItems}
          prs={state?.prs ?? {}}
          pendingPrs={state?.pendingPrs ?? {}}
          currentUser={state?.currentUser}
          onClose={() => setSelectedId(null)}
          onMove={handleMove}
          onRefresh={loadState}
          onToast={showToast}
          onSelect={setSelectedId}
        />
      )}

      {/* Create Dialog */}
      <CreateItemDialog
        open={createModal.open}
        defaultType={createModal.type}
        defaultParent={createModal.parent}
        allItems={allItems}
        onClose={() => setCreateModal((prev) => ({ ...prev, open: false }))}
        onCreate={async (payload) => {
          const created = await api.createItem(payload);
          await loadState();
          setSelectedId(created.id);
          showToast(`Created ${created.id}`);
        }}
      />

      {/* Hard Block Dialog */}
      <HardBlockDialog
        block={hardBlock}
        onClose={() => setHardBlock(null)}
        onForce={handleForceMove}
      />

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2 text-xs font-medium text-white shadow-lg ${
            toast.kind === 'error' ? 'bg-rose-600' : 'bg-slate-900 dark:bg-slate-700'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
