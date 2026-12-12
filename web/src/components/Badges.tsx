import {
  CheckCircle2,
  Circle,
  Clock,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  Layers,
  AlertTriangle,
  Box,
  CheckSquare,
  User,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { ItemState, ItemType, PRInfo, PendingPrInfo } from '../types';

const STATE_STYLES: Record<ItemState, string> = {
  Preparing: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/25',
  Todo: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25',
  Developing: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  Done: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
};

export function StateBadge({
  state,
  isOverride,
}: {
  state: ItemState;
  isOverride?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${STATE_STYLES[state]}`}
      title={isOverride ? 'Manual state override' : undefined}
    >
      {state === 'Done' ? (
        <CheckCircle2 className="h-3 w-3" />
      ) : state === 'Developing' ? (
        <Clock className="h-3 w-3" />
      ) : (
        <Circle className="h-2.5 w-2.5" />
      )}
      {state}
      {isOverride && <span className="ml-0.5 text-[10px] opacity-75">*</span>}
    </span>
  );
}

const TYPE_STYLES: Record<ItemType, string> = {
  epic: 'bg-purple-500/15 text-purple-700 dark:text-purple-300',
  feature: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  subtask: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
};

export function TypeBadge({ type }: { type: ItemType }) {
  const Icon = type === 'epic' ? Layers : type === 'feature' ? Box : CheckSquare;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${TYPE_STYLES[type]}`}
    >
      <Icon className="h-3 w-3" />
      {type}
    </span>
  );
}

export function PrBadge({ url, info }: { url: string; info?: PRInfo }) {
  const prNumMatch = url.match(/\/pull\/(\d+)/);
  const label = info?.number ? `#${info.number}` : prNumMatch ? `#${prNumMatch[1]}` : 'PR';

  let style = 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/25';
  let Icon = GitPullRequest;

  if (info?.state === 'MERGED') {
    style = 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30';
    Icon = GitMerge;
  } else if (info?.state === 'CLOSED') {
    style = 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
    Icon = GitPullRequestClosed;
  } else if (info?.isDraft) {
    style = 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/25';
    Icon = GitPullRequestDraft;
  } else if (info?.state === 'OPEN') {
    style = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    Icon = GitPullRequest;
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      onDragStart={(e) => e.stopPropagation()}
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium hover:underline ${style}`}
      title={
        info?.title
          ? `${info.title} (${info.state})${info.author ? ` — by @${info.author}` : ''}`
          : url
      }
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      <span>{label}</span>
      {info?.author && <span className="opacity-80">@{info.author}</span>}
      {info?.checksStatus === 'PASSING' && (
        <CheckCircle2 className="h-3 w-3 text-emerald-500" aria-hidden="true" />
      )}
      {info?.checksStatus === 'FAILING' && (
        <XCircle className="h-3 w-3 text-rose-500" aria-hidden="true" />
      )}
      {info?.checksStatus === 'PENDING' && (
        <Clock className="h-3 w-3 text-amber-500" aria-hidden="true" />
      )}
    </a>
  );
}

export function PendingPrBadge({ pr }: { pr: PendingPrInfo }) {
  const kindLabel = pr.action === 'assign' ? 'Claim PR' : 'Pending PR';
  const ariaText = `${kindLabel} #${pr.number}${pr.author ? ` by @${pr.author}` : ''}: ${pr.title}`;
  return (
    <a
      href={pr.url}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      onDragStart={(e) => e.stopPropagation()}
      aria-label={ariaText}
      title={`${pr.title}${pr.author ? ` — by @${pr.author}` : ''} (${pr.headRefName})`}
      className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 dark:text-amber-300"
    >
      <GitPullRequest className="h-3 w-3" aria-hidden="true" />
      <span>
        {kindLabel} #{pr.number}
      </span>
      {pr.author && <span className="opacity-85">by @{pr.author}</span>}
      {pr.checksStatus === 'PASSING' && (
        <CheckCircle2 className="h-3 w-3 text-emerald-500" aria-hidden="true" />
      )}
      {pr.checksStatus === 'FAILING' && (
        <XCircle className="h-3 w-3 text-rose-500" aria-hidden="true" />
      )}
      {pr.checksStatus === 'PENDING' && (
        <Clock className="h-3 w-3 text-amber-500" aria-hidden="true" />
      )}
    </a>
  );
}

export function BlockedBadge({ blockers }: { blockers: string[] }) {
  if (blockers.length === 0) return null;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 text-xs font-medium text-rose-700 dark:text-rose-300"
      title={`Blocked by: ${blockers.join(', ')}`}
    >
      <AlertTriangle className="h-3 w-3" />
      Blocked ({blockers.length})
    </span>
  );
}

export function AssigneeBadge({ assignee }: { assignee?: string }) {
  if (!assignee) return null;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-violet-500/25 bg-violet-500/10 px-2 py-0.5 text-xs font-medium text-violet-700 dark:text-violet-300"
      title={`Assigned to ${assignee}`}
    >
      <User className="h-3 w-3" aria-hidden="true" />
      {assignee}
    </span>
  );
}

export function AssignMeButton({
  itemId,
  itemTitle,
  currentUser,
  assignee,
  busy,
  onAssign,
}: {
  itemId: string;
  itemTitle: string;
  currentUser?: string;
  assignee?: string;
  busy?: boolean;
  onAssign: (id: string) => void;
}) {
  const normalizedUser = currentUser?.trim();
  if (!normalizedUser) return null;
  if (assignee?.trim().toLowerCase() === normalizedUser.toLowerCase()) return null;

  return (
    <button
      type="button"
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation();
        onAssign(itemId);
      }}
      onDragStart={(e) => e.stopPropagation()}
      aria-label={`Assign me to ${itemId}: ${itemTitle}`}
      title={`Assign ${itemId} to ${normalizedUser}`}
      className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-xs font-medium text-blue-700 transition-[background-color,border-color,transform] hover:border-blue-500/50 hover:bg-blue-500/20 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-wait disabled:opacity-60 dark:text-blue-300"
    >
      <UserPlus className="h-3 w-3" aria-hidden="true" />
      {busy ? 'Assigning…' : 'Assign me'}
    </button>
  );
}
