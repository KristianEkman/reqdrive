import { z } from 'zod';

export const ITEM_TYPES = ['epic', 'feature', 'subtask'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const ITEM_STATES = ['Preparing', 'Todo', 'Developing', 'Done'] as const;
export type ItemState = (typeof ITEM_STATES)[number];

export const SYNC_MODES = ['local', 'direct-push', 'pr-auto-merge', 'pr-review'] as const;
export type SyncMode = (typeof SYNC_MODES)[number];

export const ID_PREFIX: Record<ItemType, string> = {
  epic: 'EPIC',
  feature: 'FEAT',
  subtask: 'SUB',
};

export const TYPE_FOLDER: Record<ItemType, string> = {
  epic: 'epics',
  feature: 'features',
  subtask: 'subtasks',
};

export const FrontmatterSchema = z.object({
  id: z.string().min(1),
  type: z.enum(ITEM_TYPES),
  title: z.string().min(1),
  parent: z.string().min(1).optional(),
  state: z.enum(ITEM_STATES).default('Preparing'),
  state_override: z.boolean().optional(),
  order: z.number().default(0),
  assignee: z.string().min(1).optional(),
  branch: z.string().min(1).optional(),
  blocked_by: z.array(z.string()).default([]),
  prs: z.array(z.string()).default([]),
  created_at: z.string().default(() => new Date().toISOString()),
  updated_at: z.string().default(() => new Date().toISOString()),
});

export type Frontmatter = z.infer<typeof FrontmatterSchema>;

export interface AcceptanceCriterion {
  text: string;
  checked: boolean;
}

export interface VerificationEntry {
  timestamp: string;
  author: string;
  pr?: string;
  body: string;
}

export interface ReqItem extends Frontmatter {
  description: string;
  acceptance_criteria: AcceptanceCriterion[];
  verification_log: VerificationEntry[];
  filePath: string;
}

export interface MutationSyncResult {
  mode: SyncMode;
  defaultBranch: string;
  branch?: string;
  commitSha?: string;
  prUrl?: string;
  autoMergeEnabled?: boolean;
  autoMergeWarning?: string;
  noChanges?: boolean;
}

export interface ComputedItem extends ReqItem {
  derived_state?: ItemState;
  effective_state: ItemState;
  unresolved_blockers: string[];
  unchecked_criteria_count: number;
  checked_criteria_count: number;
  children_count: number;
  children_done_count: number;
  sync?: MutationSyncResult;
}

export type BlockReasonCode =
  | 'UNCHECKED_CRITERIA'
  | 'UNRESOLVED_BLOCKERS'
  | 'INCOMPLETE_CHILDREN';

export interface TransitionBlockReason {
  code: BlockReasonCode;
  message: string;
  details: string[];
}

export interface TransitionCheckResult {
  allowed: boolean;
  reasons: TransitionBlockReason[];
}

export interface PRInfo {
  url: string;
  number?: number;
  title?: string;
  author?: string;
  state: 'OPEN' | 'CLOSED' | 'MERGED' | 'UNKNOWN';
  isDraft?: boolean;
  reviewDecision?: string | null;
  checksStatus?: 'PASSING' | 'FAILING' | 'PENDING' | 'NONE';
  mergedAt?: string | null;
  error?: string;
  fetchedAt: string;
}

export interface PendingPrInfo {
  itemId: string;
  url: string;
  number: number;
  title: string;
  author?: string;
  headRefName: string;
  action?: string;
  isDraft?: boolean;
  checksStatus?: 'PASSING' | 'FAILING' | 'PENDING' | 'NONE';
  createdAt?: string;
}

export const ReqDriveConfigSchema = z.object({
  requirementsDir: z.string().min(1).default('requirements'),
  autoSyncOnMerge: z.boolean().default(true),
  defaultBranch: z.string().min(1).default('main'),
  syncMode: z.enum(SYNC_MODES).default('local'),
});

export type ReqDriveConfig = z.infer<typeof ReqDriveConfigSchema>;

export interface ValidationIssue {
  level: 'error' | 'warning';
  itemId?: string;
  filePath?: string;
  message: string;
}

export class HardBlockError extends Error {
  public readonly itemId: string;
  public readonly targetState: ItemState;
  public readonly reasons: TransitionBlockReason[];

  constructor(itemId: string, targetState: ItemState, reasons: TransitionBlockReason[]) {
    const summary = reasons.map((r) => `- ${r.message}`).join('\n');
    super(`Cannot move ${itemId} to ${targetState}:\n${summary}`);
    this.name = 'HardBlockError';
    this.itemId = itemId;
    this.targetState = targetState;
    this.reasons = reasons;
  }
}

export class SyncConflictError extends Error {
  public readonly defaultBranch: string;
  public readonly conflictingFiles: string[];

  constructor(message: string, defaultBranch: string, conflictingFiles: string[] = []) {
    super(message);
    this.name = 'SyncConflictError';
    this.defaultBranch = defaultBranch;
    this.conflictingFiles = conflictingFiles;
  }
}
