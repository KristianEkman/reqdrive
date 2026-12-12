import { useEffect, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  GitPullRequest,
  RotateCcw,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldAlert,
} from 'lucide-react';
import {
  ComputedItem,
  ITEM_STATES,
  ItemState,
  PRInfo,
  PendingPrInfo,
} from '../types';
import { api } from '../api';
import { StateBadge, TypeBadge } from './Badges';

interface DetailDrawerProps {
  item: ComputedItem;
  allItems: ComputedItem[];
  prs: Record<string, PRInfo>;
  pendingPrs: Record<string, PendingPrInfo[]>;
  currentUser?: string;
  onClose: () => void;
  onMove: (id: string, targetState: ItemState) => Promise<void>;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
  onSelect: (id: string) => void;
}

export function DetailDrawer({
  item,
  allItems,
  prs,
  pendingPrs,
  currentUser,
  onClose,
  onMove,
  onRefresh,
  onToast,
  onSelect,
}: DetailDrawerProps) {
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description);
  const [order, setOrder] = useState(String(item.order));
  const [assignee, setAssignee] = useState(item.assignee ?? '');
  const [branch, setBranch] = useState(item.branch ?? '');
  const [newCriterion, setNewCriterion] = useState('');
  const [newPrUrl, setNewPrUrl] = useState('');
  const [newBlocker, setNewBlocker] = useState('');
  const [verifyNote, setVerifyNote] = useState('');
  const [verifyPr, setVerifyPr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTitle(item.title);
    setDescription(item.description);
    setOrder(String(item.order));
    setAssignee(item.assignee ?? '');
    setBranch(item.branch ?? '');
  }, [item.id, item.title, item.description, item.order, item.assignee, item.branch]);

  const byId = new Map(allItems.map((i) => [i.id, i]));
  const parentOptions = allItems.filter((candidate) => {
    if (item.type === 'feature') return candidate.type === 'epic';
    if (item.type === 'subtask') return candidate.type === 'feature';
    return false;
  });

  const blockerOptions = allItems.filter(
    (c) => c.id !== item.id && !item.blocked_by.includes(c.id)
  );

  const saveBasics = async () => {
    if (!title.trim()) return;
    setSaving(true);
    try {
      await api.updateItem(item.id, {
        title: title.trim(),
        description,
        order: Number(order) || 0,
        assignee: assignee.trim() || null,
        branch: branch.trim() || null,
      });
      await onRefresh();
      onToast(`Saved ${item.id}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleParentChange = async (parentId: string) => {
    try {
      await api.updateItem(item.id, { parent: parentId || null });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleToggleCriterion = async (idx: number, checked: boolean) => {
    try {
      await api.toggleCriterion(item.id, idx, checked);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleAddCriterion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCriterion.trim()) return;
    try {
      await api.addCriterion(item.id, newCriterion.trim());
      setNewCriterion('');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleDeleteCriterion = async (idx: number) => {
    const next = item.acceptance_criteria.filter((_, i) => i !== idx);
    try {
      await api.updateItem(item.id, { acceptance_criteria: next });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleAddBlocker = async () => {
    if (!newBlocker) return;
    try {
      await api.updateItem(item.id, {
        blocked_by: [...item.blocked_by, newBlocker],
      });
      setNewBlocker('');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleRemoveBlocker = async (depId: string) => {
    try {
      await api.updateItem(item.id, {
        blocked_by: item.blocked_by.filter((b) => b !== depId),
      });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleLinkPr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPrUrl.trim()) return;
    try {
      await api.linkPr(item.id, newPrUrl.trim());
      setNewPrUrl('');
      await onRefresh();
      onToast('Linked GitHub PR');
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleRemovePr = async (url: string) => {
    try {
      await api.updateItem(item.id, {
        prs: item.prs.filter((p) => p !== url),
      });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleAddVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyNote.trim()) return;
    try {
      await api.addVerification(item.id, {
        pr: verifyPr.trim() || undefined,
        body: verifyNote.trim(),
      });
      setVerifyNote('');
      setVerifyPr('');
      await onRefresh();
      onToast('Added verification entry');
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleResetOverride = async () => {
    try {
      await api.resetOverride(item.id);
      await onRefresh();
      onToast('Reset to automatic rollup');
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleDelete = async () => {
    if (!confirm(`Delete ${item.id} (${item.title})? This deletes its Markdown file.`)) {
      return;
    }
    try {
      await api.deleteItem(item.id);
      onClose();
      await onRefresh();
      onToast(`Deleted ${item.id}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const isDirty =
    title !== item.title ||
    description !== item.description ||
    String(item.order) !== order ||
    assignee.trim() !== (item.assignee ?? '') ||
    branch.trim() !== (item.branch ?? '');

  return (
    <aside className="fixed inset-y-0 right-0 z-30 flex w-full max-w-xl flex-col border-l border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl">
      {/* Drawer Header */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="font-mono text-sm font-semibold text-[var(--text-secondary)]">
            {item.id}
          </span>
          <TypeBadge type={item.type} />
          <StateBadge state={item.effective_state} isOverride={item.state_override} />
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleDelete}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-rose-500/15 hover:text-rose-500"
            title="Delete item"
            aria-label="Delete item"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            aria-label="Close detail panel"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
        {/* Title & State */}
        <div className="space-y-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-transparent bg-transparent px-1 py-1 text-lg font-semibold focus:border-[var(--border-strong)] focus:bg-[var(--bg-subtle)] focus:outline-none"
            aria-label="Item title"
          />

          <div className="flex flex-wrap items-center gap-2">
            {ITEM_STATES.map((st) => {
              const active = item.effective_state === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    if (!active) void onMove(item.id, st);
                  }}
                  className={`rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'border-blue-500 bg-blue-600 text-white'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {st}
                </button>
              );
            })}
          </div>

          {item.type !== 'subtask' && item.state_override && (
            <div className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              <span>
                Manual override active (derived from children:{' '}
                <strong>{item.derived_state ?? 'none'}</strong>)
              </span>
              <button
                type="button"
                onClick={handleResetOverride}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium hover:bg-amber-500/20"
              >
                <RotateCcw className="h-3 w-3" />
                Reset to auto
              </button>
            </div>
          )}
        </div>

        {/* Metadata row: Parent & Order */}
        <div className="grid grid-cols-2 gap-3">
          {item.type !== 'epic' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                Parent {item.type === 'feature' ? 'Epic' : 'Feature'}
              </label>
              <select
                value={item.parent ?? ''}
                onChange={(e) => void handleParentChange(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-sm"
              >
                <option value="">None</option>
                {parentOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id} — {p.title}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Order
            </label>
            <input
              type="number"
              value={order}
              onChange={(e) => setOrder(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-sm"
            />
          </div>
        </div>

        {/* Ownership: Assignee & Branch */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-xs font-medium text-[var(--text-muted)]">
                Assignee
              </label>
              {currentUser && assignee.trim() !== currentUser && (
                <button
                  type="button"
                  onClick={() => setAssignee(currentUser)}
                  className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  Assign to me
                </button>
              )}
            </div>
            <input
              type="text"
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              placeholder={currentUser ? `e.g. ${currentUser}` : 'Unassigned'}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Branch
            </label>
            <input
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="e.g. feat/sub-1-2-2"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1.5 font-mono text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Description */}
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
            Description (Markdown)
          </label>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe this requirement..."
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5 text-sm leading-relaxed focus:border-blue-500 focus:outline-none"
          />
          {isDirty && (
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveBasics()}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          )}
        </div>

        {/* Acceptance Criteria */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Acceptance Criteria ({item.checked_criteria_count}/
              {item.acceptance_criteria.length})
            </h3>
            {item.type === 'subtask' && item.unchecked_criteria_count > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                <ShieldAlert className="h-3 w-3" />
                Hard-blocks Done
              </span>
            )}
          </div>

          <div className="space-y-1.5">
            {item.acceptance_criteria.map((c, idx) => (
              <div
                key={idx}
                className="group flex items-start justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-3 py-2"
              >
                <label className="flex flex-1 cursor-pointer items-start gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    checked={c.checked}
                    onChange={(e) => void handleToggleCriterion(idx, e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded"
                  />
                  <span className={c.checked ? 'line-through opacity-60' : ''}>
                    {c.text}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => void handleDeleteCriterion(idx)}
                  className="hidden rounded p-0.5 text-[var(--text-muted)] hover:text-rose-500 group-hover:block"
                  aria-label="Remove criterion"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddCriterion} className="mt-2 flex gap-2">
            <input
              type="text"
              value={newCriterion}
              onChange={(e) => setNewCriterion(e.target.value)}
              placeholder="Add testable acceptance criterion..."
              className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </form>
        </div>

        {/* Dependencies (blocked_by) */}
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            Blocked By
          </h3>
          {item.blocked_by.length > 0 && (
            <div className="mb-2 space-y-1.5">
              {item.blocked_by.map((depId) => {
                const dep = byId.get(depId);
                const resolved = dep?.effective_state === 'Done';
                return (
                  <div
                    key={depId}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-3 py-1.5 text-sm"
                  >
                    <button
                      type="button"
                      onClick={() => onSelect(depId)}
                      className="flex min-w-0 items-center gap-2 text-left hover:underline"
                    >
                      <span className="font-mono text-xs text-[var(--text-muted)]">
                        {depId}
                      </span>
                      <span className="truncate">{dep?.title ?? '(unknown item)'}</span>
                      {dep && <StateBadge state={dep.effective_state} />}
                      {resolved && (
                        <span className="text-[11px] text-emerald-500">Resolved</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRemoveBlocker(depId)}
                      className="rounded p-1 text-[var(--text-muted)] hover:text-rose-500"
                      aria-label={`Remove blocker ${depId}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex gap-2">
            <select
              value={newBlocker}
              onChange={(e) => setNewBlocker(e.target.value)}
              className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-sm"
            >
              <option value="">Add dependency...</option>
              {blockerOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id} ({c.effective_state}) — {c.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!newBlocker}
              onClick={() => void handleAddBlocker()}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              Link
            </button>
          </div>
        </div>

        {/* Linked GitHub PRs */}
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            GitHub Pull Requests
          </h3>
          {((pendingPrs[item.id.toUpperCase()] ?? []).filter((p) => !item.prs.includes(p.url))).length > 0 && (
            <div className="mb-2 space-y-2">
              {(pendingPrs[item.id.toUpperCase()] ?? [])
                .filter((p) => !item.prs.includes(p.url))
                .map((pr) => (
                  <div
                    key={pr.url}
                    className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5"
                  >
                    <a
                      href={pr.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-amber-800 hover:underline dark:text-amber-300"
                    >
                      <GitPullRequest className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        #{pr.number} {pr.title}
                      </span>
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </a>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-amber-800/80 dark:text-amber-300/80">
                      <span className="font-semibold">
                        {pr.action === 'assign' ? 'Pending claim PR' : 'Pending PR'}
                      </span>
                      {pr.author && <span>by @{pr.author}</span>}
                      {pr.checksStatus && pr.checksStatus !== 'NONE' && (
                        <span>CI: {pr.checksStatus}</span>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          )}
          {item.prs.length > 0 && (
            <div className="mb-2 space-y-2">
              {item.prs.map((url) => {
                const info = prs[url];
                return (
                  <div
                    key={url}
                    className="flex items-start justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
                      >
                        <GitPullRequest className="h-4 w-4 shrink-0" />
                        <span className="truncate">
                          {info?.title
                            ? `#${info.number} ${info.title}`
                            : url}
                        </span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                      {info && (
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                          <span className="font-semibold">{info.state}</span>
                          {info.author && <span>by @{info.author}</span>}
                          {info.isDraft && <span>Draft</span>}
                          {info.checksStatus && info.checksStatus !== 'NONE' && (
                            <span className="inline-flex items-center gap-1">
                              {info.checksStatus === 'PASSING' && (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                              )}
                              {info.checksStatus === 'FAILING' && (
                                <XCircle className="h-3.5 w-3.5 text-rose-500" />
                              )}
                              {info.checksStatus === 'PENDING' && (
                                <Clock className="h-3.5 w-3.5 text-amber-500" />
                              )}
                              CI: {info.checksStatus}
                            </span>
                          )}
                          {info.reviewDecision && <span>Review: {info.reviewDecision}</span>}
                          {info.error && (
                            <span className="text-amber-600 dark:text-amber-400">
                              {info.error}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRemovePr(url)}
                      className="rounded p-1 text-[var(--text-muted)] hover:text-rose-500"
                      aria-label="Unlink PR"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={handleLinkPr} className="flex gap-2">
            <input
              type="url"
              value={newPrUrl}
              onChange={(e) => setNewPrUrl(e.target.value)}
              placeholder="https://github.com/owner/repo/pull/123"
              className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
            >
              Link PR
            </button>
          </form>
        </div>

        {/* Verification Log */}
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            Verification Log ({item.verification_log.length})
          </h3>

          {item.verification_log.length > 0 && (
            <div className="mb-3 space-y-2">
              {item.verification_log.map((entry, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3 text-sm"
                >
                  <div className="mb-1 flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span className="font-medium text-[var(--text-secondary)]">
                      {entry.author}
                      {entry.pr ? ` • ${entry.pr}` : ''}
                    </span>
                    <span>{entry.timestamp}</span>
                  </div>
                  <p className="whitespace-pre-wrap text-xs leading-relaxed">
                    {entry.body}
                  </p>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleAddVerification} className="space-y-2">
            <textarea
              rows={2}
              value={verifyNote}
              onChange={(e) => setVerifyNote(e.target.value)}
              placeholder="Record test output, verification notes, or PR review evidence..."
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5 text-sm focus:border-blue-500 focus:outline-none"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={verifyPr}
                onChange={(e) => setVerifyPr(e.target.value)}
                placeholder="PR ref (optional, e.g. PR #42)"
                className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                Log Verification
              </button>
            </div>
          </form>
        </div>

        <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
          File: {item.filePath}
        </p>
      </div>
    </aside>
  );
}
