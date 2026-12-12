export type ItemType = 'epic' | 'feature' | 'subtask';
export type ItemState = 'Preparing' | 'Todo' | 'Developing' | 'Done';

export const ITEM_STATES: ItemState[] = ['Preparing', 'Todo', 'Developing', 'Done'];
export const ITEM_TYPES: ItemType[] = ['epic', 'feature', 'subtask'];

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

export interface ComputedItem {
  id: string;
  type: ItemType;
  title: string;
  parent?: string;
  state: ItemState;
  state_override?: boolean;
  derived_state?: ItemState;
  effective_state: ItemState;
  order: number;
  assignee?: string;
  branch?: string;
  blocked_by: string[];
  unresolved_blockers: string[];
  prs: string[];
  created_at: string;
  updated_at: string;
  description: string;
  acceptance_criteria: AcceptanceCriterion[];
  unchecked_criteria_count: number;
  checked_criteria_count: number;
  children_count: number;
  children_done_count: number;
  verification_log: VerificationEntry[];
  filePath: string;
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

export interface TransitionBlockReason {
  code: 'UNCHECKED_CRITERIA' | 'UNRESOLVED_BLOCKERS' | 'INCOMPLETE_CHILDREN';
  message: string;
  details: string[];
}

export interface BlockedMerge {
  id: string;
  pr: string;
  reasons: TransitionBlockReason[];
}

export interface ValidationIssue {
  level: 'error' | 'warning';
  itemId?: string;
  message: string;
}

export interface AppState {
  repoName: string;
  repoRoot: string;
  currentUser?: string;
  items: ComputedItem[];
  prs: Record<string, PRInfo>;
  pendingPrs: Record<string, PendingPrInfo[]>;
  blockedMerges: BlockedMerge[];
  issues: ValidationIssue[];
}

export class ApiHardBlockError extends Error {
  public readonly itemId: string;
  public readonly targetState: ItemState;
  public readonly reasons: TransitionBlockReason[];

  constructor(itemId: string, targetState: ItemState, reasons: TransitionBlockReason[]) {
    super(`Blocked from moving ${itemId} to ${targetState}`);
    this.itemId = itemId;
    this.targetState = targetState;
    this.reasons = reasons;
  }
}
