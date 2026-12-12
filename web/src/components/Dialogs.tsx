import { useEffect, useId, useRef, useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import {
  ComputedItem,
  ITEM_STATES,
  ITEM_TYPES,
  ItemState,
  ItemType,
  TransitionBlockReason,
} from '../types';

function useModalDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Light-dismiss fallback for browsers without native closedby support
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleClose = () => {
    if (ref.current) ref.current.returnValue = '';
    onClose();
  };

  return { ref, handleClose };
}

interface CreateItemDialogProps {
  open: boolean;
  defaultType: ItemType;
  defaultParent?: string;
  allItems: ComputedItem[];
  onClose: () => void;
  onCreate: (payload: {
    type: ItemType;
    title: string;
    parent?: string;
    description?: string;
    state?: ItemState;
    assignee?: string;
    branch?: string;
    acceptance_criteria?: string[];
  }) => Promise<void>;
}

export function CreateItemDialog({
  open,
  defaultType,
  defaultParent,
  allItems,
  onClose,
  onCreate,
}: CreateItemDialogProps) {
  const titleId = useId();
  const { ref, handleClose } = useModalDialog(open, onClose);
  const [type, setType] = useState<ItemType>(defaultType);
  const [title, setTitle] = useState('');
  const [parent, setParent] = useState(defaultParent ?? '');
  const [state, setState] = useState<ItemState>('Preparing');
  const [assignee, setAssignee] = useState('');
  const [description, setDescription] = useState('');
  const [criteriaText, setCriteriaText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setType(defaultType);
      setParent(defaultParent ?? '');
      setTitle('');
      setAssignee('');
      setDescription('');
      setCriteriaText('');
      setState('Preparing');
    }
  }, [open, defaultType, defaultParent]);

  const parentOptions = allItems.filter((i) =>
    type === 'feature' ? i.type === 'epic' : type === 'subtask' ? i.type === 'feature' : false
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      const criteria = criteriaText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      await onCreate({
        type,
        title: title.trim(),
        parent: type === 'epic' ? undefined : parent || undefined,
        description: description.trim() || undefined,
        state,
        assignee: assignee.trim() || undefined,
        acceptance_criteria: criteria.length > 0 ? criteria : undefined,
      });
      ref.current?.close();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={handleClose}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
        <h1 id={titleId} className="text-base font-semibold">
          New Requirement
        </h1>
        <button
          type="button"
          onClick={() => ref.current?.close()}
          className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          aria-label="Close dialog"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 p-5">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Type
            </label>
            <select
              value={type}
              onChange={(e) => {
                setType(e.target.value as ItemType);
                setParent('');
              }}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-sm capitalize"
            >
              {ITEM_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Initial State
            </label>
            <select
              value={state}
              onChange={(e) => setState(e.target.value as ItemState)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-sm"
            >
              {ITEM_STATES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        {type !== 'epic' && (
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Parent {type === 'feature' ? 'Epic' : 'Feature'}
            </label>
            <select
              value={parent}
              onChange={(e) => setParent(e.target.value)}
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
            Title
          </label>
          <input
            type="text"
            required
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              type === 'epic'
                ? 'e.g. User Authentication'
                : type === 'feature'
                  ? 'e.g. Google OAuth Login'
                  : 'e.g. Validate callback state token'
            }
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
            Assignee (optional)
          </label>
          <input
            type="text"
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            placeholder="e.g. alice"
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
            Description
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional details..."
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5 text-sm focus:border-blue-500 focus:outline-none"
          />
        </div>

        {type === 'subtask' && (
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
              Acceptance Criteria (one per line)
            </label>
            <textarea
              rows={3}
              value={criteriaText}
              onChange={(e) => setCriteriaText(e.target.value)}
              placeholder={'Happy path covered by integration test\nInvalid input returns 400'}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => ref.current?.close()}
            className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-1.5 text-sm hover:bg-[var(--bg-hover)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !title.trim()}
            className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? 'Creating...' : `Create ${type}`}
          </button>
        </div>
      </form>
    </dialog>
  );
}

interface HardBlockDialogProps {
  block: {
    itemId: string;
    targetState: ItemState;
    reasons: TransitionBlockReason[];
  } | null;
  onClose: () => void;
  onForce: (itemId: string, targetState: ItemState, reason: string) => Promise<void>;
}

export function HardBlockDialog({ block, onClose, onForce }: HardBlockDialogProps) {
  const titleId = useId();
  const { ref, handleClose } = useModalDialog(Boolean(block), onClose);
  const [showForce, setShowForce] = useState(false);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (block) {
      setShowForce(false);
      setReason('');
    }
  }, [block]);

  const handleForceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!block || !reason.trim()) return;
    setSubmitting(true);
    try {
      await onForce(block.itemId, block.targetState, reason.trim());
      ref.current?.close();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={handleClose}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {block && (
        <>
          <div className="flex items-center justify-between border-b border-rose-500/25 bg-rose-500/10 px-5 py-3.5">
            <h1
              id={titleId}
              className="flex items-center gap-2 text-base font-semibold text-rose-700 dark:text-rose-300"
            >
              <ShieldAlert className="h-5 w-5" />
              Hard Block: Cannot move {block.itemId} to {block.targetState}
            </h1>
            <button
              type="button"
              onClick={() => ref.current?.close()}
              className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
              aria-label="Close dialog"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-4 p-5">
            <div className="space-y-3">
              {block.reasons.map((r, i) => (
                <div
                  key={i}
                  className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-3 text-sm"
                >
                  <p className="font-medium text-rose-700 dark:text-rose-300">{r.message}</p>
                  {r.details.length > 0 && (
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-[var(--text-secondary)]">
                      {r.details.map((d, j) => (
                        <li key={j}>{d}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>

            {showForce ? (
              <form onSubmit={handleForceSubmit} className="space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Override Reason (recorded in Verification Log)
                </label>
                <input
                  type="text"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Why are you bypassing this hard block?"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-sm focus:border-rose-500 focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowForce(false)}
                    className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !reason.trim()}
                    className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    Force Move to {block.targetState}
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setShowForce(true)}
                  className="text-xs text-[var(--text-muted)] underline hover:text-rose-500"
                >
                  Force override with audit reason...
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => ref.current?.close()}
                  className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
                >
                  Got it
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </dialog>
  );
}
