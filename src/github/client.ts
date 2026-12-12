import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  PRInfo,
  ReqDriveStore,
  TransitionBlockReason,
  checkStateTransition,
} from '../core/index.js';

const execFileAsync = promisify(execFile);

interface CacheEntry {
  info: PRInfo;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 60_000;

export interface SyncResult {
  prs: Record<string, PRInfo>;
  autoTransitioned: { id: string; pr: string }[];
  blockedMerges: { id: string; pr: string; reasons: TransitionBlockReason[] }[];
}

export class GitHubClient {
  private cache = new Map<string, CacheEntry>();
  private ttlMs: number;

  constructor(ttlMs = DEFAULT_TTL_MS) {
    this.ttlMs = ttlMs;
  }

  getCached(prUrl: string): PRInfo | undefined {
    const entry = this.cache.get(prUrl);
    if (!entry) return undefined;
    return entry.info;
  }

  getAllCached(): Record<string, PRInfo> {
    const result: Record<string, PRInfo> = {};
    for (const [url, entry] of this.cache.entries()) {
      result[url] = entry.info;
    }
    return result;
  }

  async fetchPrInfo(prUrl: string, forceRefresh = false): Promise<PRInfo> {
    const now = Date.now();
    const cached = this.cache.get(prUrl);
    if (!forceRefresh && cached && cached.expiresAt > now) {
      return cached.info;
    }

    const fetchedAt = new Date().toISOString();
    try {
      const { stdout } = await execFileAsync(
        'gh',
        [
          'pr',
          'view',
          prUrl,
          '--json',
          'number,title,state,isDraft,reviewDecision,statusCheckRollup,mergedAt,url',
        ],
        { timeout: 15_000 }
      );

      const data = JSON.parse(stdout) as {
        number?: number;
        title?: string;
        state?: string;
        isDraft?: boolean;
        reviewDecision?: string | null;
        statusCheckRollup?: Array<{
          state?: string;
          status?: string;
          conclusion?: string;
        }>;
        mergedAt?: string | null;
        url?: string;
      };

      const normalizedState = normalizePrState(data.state);
      const checksStatus = summarizeChecks(data.statusCheckRollup ?? []);

      const info: PRInfo = {
        url: prUrl,
        number: data.number,
        title: data.title,
        state: normalizedState,
        isDraft: Boolean(data.isDraft),
        reviewDecision: data.reviewDecision ?? null,
        checksStatus,
        mergedAt: data.mergedAt ?? null,
        fetchedAt,
      };

      this.cache.set(prUrl, { info, expiresAt: now + this.ttlMs });
      return info;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const shortError = message.includes('ENOENT')
        ? 'GitHub CLI (`gh`) not installed'
        : message.split('\n')[0];

      const info: PRInfo = {
        url: prUrl,
        state: 'UNKNOWN',
        error: shortError,
        fetchedAt,
      };
      this.cache.set(prUrl, { info, expiresAt: now + 15_000 });
      return info;
    }
  }

  async syncStore(
    store: ReqDriveStore,
    options: { forceRefresh?: boolean; applyMergeSync?: boolean } = {}
  ): Promise<SyncResult> {
    const { forceRefresh = true, applyMergeSync = true } = options;
    const config = await store.loadConfig();
    const items = await store.listItems();
    const computedMap = new Map(items.map((i) => [i.id, i]));

    const uniquePrs = Array.from(new Set(items.flatMap((i) => i.prs)));
    const prEntries = await Promise.all(
      uniquePrs.map(async (url) => [url, await this.fetchPrInfo(url, forceRefresh)] as const)
    );
    const prs: Record<string, PRInfo> = Object.fromEntries(prEntries);

    const autoTransitioned: { id: string; pr: string }[] = [];
    const blockedMerges: { id: string; pr: string; reasons: TransitionBlockReason[] }[] = [];

    if (applyMergeSync && config.autoSyncOnMerge) {
      for (const item of items) {
        if (item.type !== 'subtask' || item.effective_state === 'Done') continue;
        const mergedPr = item.prs.find((url) => prs[url]?.state === 'MERGED');
        if (!mergedPr) continue;

        const check = checkStateTransition(item, 'Done', computedMap);
        if (check.allowed) {
          const prInfo = prs[mergedPr];
          const prLabel = prInfo?.number ? `PR #${prInfo.number}` : mergedPr;
          await store.addVerificationEntry(item.id, {
            author: 'github-sync',
            pr: prLabel,
            body: `Auto-transitioned to Done after ${prLabel} was merged (all acceptance criteria verified and blockers resolved).`,
          });
          await store.moveState(item.id, 'Done');
          autoTransitioned.push({ id: item.id, pr: mergedPr });
        } else {
          blockedMerges.push({
            id: item.id,
            pr: mergedPr,
            reasons: check.reasons,
          });
        }
      }
    }

    return { prs, autoTransitioned, blockedMerges };
  }
}

function normalizePrState(state?: string): PRInfo['state'] {
  const upper = (state ?? '').toUpperCase();
  if (upper === 'OPEN' || upper === 'CLOSED' || upper === 'MERGED') {
    return upper;
  }
  return 'UNKNOWN';
}

function summarizeChecks(
  rollup: Array<{ state?: string; status?: string; conclusion?: string }>
): PRInfo['checksStatus'] {
  if (rollup.length === 0) return 'NONE';

  let hasPending = false;
  for (const check of rollup) {
    const conclusion = (check.conclusion ?? check.state ?? '').toUpperCase();
    const status = (check.status ?? check.state ?? '').toUpperCase();

    if (
      ['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(
        conclusion
      )
    ) {
      return 'FAILING';
    }
    if (['PENDING', 'IN_PROGRESS', 'QUEUED', 'WAITING', 'EXPECTED'].includes(status)) {
      hasPending = true;
    }
  }

  return hasPending ? 'PENDING' : 'PASSING';
}
