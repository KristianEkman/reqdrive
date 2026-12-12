import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ComputedItem,
  HardBlockError,
  ID_PREFIX,
  ITEM_TYPES,
  ItemState,
  ItemType,
  MutationSyncResult,
  ReqDriveConfig,
  ReqDriveConfigSchema,
  ReqItem,
  TYPE_FOLDER,
  ValidationIssue,
  VerificationEntry,
} from './types.js';
import { parseMarkdownItem, serializeMarkdownItem, slugifyTitle } from './parser.js';
import {
  checkStateTransition,
  computeAllItems,
  detectDependencyCycle,
  validateItems,
} from './rules.js';
import { resolveGitAuthor } from './git.js';
import {
  MutationSyncMeta,
  PrCreator,
  runInWorktree,
} from './sync.js';

export const DEFAULT_CONFIG: ReqDriveConfig = {
  requirementsDir: 'requirements',
  autoSyncOnMerge: true,
  defaultBranch: 'main',
  syncMode: 'local',
};

export interface ReqDriveStoreOptions {
  /** Internal flag to bypass worktree sync (used inside the temporary worktree itself). */
  skipSync?: boolean;
  /** Optional custom PR creator (primarily for testing). */
  prCreator?: PrCreator;
  /** Git remote name for non-local sync modes (defaults to 'origin'). */
  remote?: string;
  /** Optional test hook invoked after commit and before latest-defaultBranch conflict check. */
  beforeConflictCheck?: () => Promise<void>;
}

export interface CreateItemInput {
  type: ItemType;
  title: string;
  parent?: string;
  description?: string;
  state?: ItemState;
  order?: number;
  assignee?: string;
  branch?: string;
  blocked_by?: string[];
  prs?: string[];
  acceptance_criteria?: string[];
}

export interface UpdateItemInput {
  title?: string;
  parent?: string | null;
  description?: string;
  order?: number;
  assignee?: string | null;
  branch?: string | null;
  blocked_by?: string[];
  prs?: string[];
  acceptance_criteria?: { text: string; checked: boolean }[];
}

export interface ListItemsFilter {
  type?: ItemType;
  state?: ItemState;
  parent?: string;
  assignee?: string;
  unassigned?: boolean;
}

export interface ReadySubtasksFilter {
  assignee?: string;
  unassigned?: boolean;
}

export interface MoveOptions {
  force?: boolean;
  reason?: string;
  author?: string;
}

export interface RenumberOptions {
  filePath?: string;
}

export interface RenumberResult {
  oldId: string;
  newId: string;
  oldFilePath: string;
  newFilePath: string;
  updatedReferences: string[];
  skippedReferenceRewrite?: boolean;
  sync?: MutationSyncResult;
}

export class ReqDriveStore {
  public readonly repoRoot: string;
  public readonly requirementsRoot: string;
  private readonly requirementsDir: string;
  private readonly options: ReqDriveStoreOptions;

  constructor(
    repoRoot: string,
    requirementsDir = DEFAULT_CONFIG.requirementsDir,
    options: ReqDriveStoreOptions = {}
  ) {
    this.repoRoot = path.resolve(repoRoot);
    this.requirementsDir = requirementsDir;
    this.requirementsRoot = path.join(this.repoRoot, requirementsDir);
    this.options = options;
  }

  static async fromCwd(cwd = process.cwd()): Promise<ReqDriveStore> {
    let dir = path.resolve(cwd);
    while (true) {
      const reqPath = path.join(dir, DEFAULT_CONFIG.requirementsDir);
      const gitPath = path.join(dir, '.git');
      if (await exists(reqPath)) {
        return new ReqDriveStore(dir);
      }
      if (await exists(gitPath)) {
        return new ReqDriveStore(dir);
      }
      const parent = path.dirname(dir);
      if (parent === dir) {
        return new ReqDriveStore(cwd);
      }
      dir = parent;
    }
  }

  async isInitialized(): Promise<boolean> {
    return exists(this.requirementsRoot);
  }

  async init(configOverrides?: Partial<ReqDriveConfig>): Promise<void> {
    await fs.mkdir(this.requirementsRoot, { recursive: true });
    for (const type of ITEM_TYPES) {
      await fs.mkdir(path.join(this.requirementsRoot, TYPE_FOLDER[type]), {
        recursive: true,
      });
    }
    const configPath = path.join(this.requirementsRoot, '.reqdrive.json');
    if (!(await exists(configPath))) {
      const initialConfig = ReqDriveConfigSchema.parse({
        ...DEFAULT_CONFIG,
        requirementsDir: this.requirementsDir,
        ...configOverrides,
      });
      await fs.writeFile(configPath, JSON.stringify(initialConfig, null, 2) + '\n', 'utf8');
    } else if (configOverrides && Object.keys(configOverrides).length > 0) {
      const existing = await this.loadConfig();
      const updated = ReqDriveConfigSchema.parse({
        ...existing,
        ...configOverrides,
      });
      await fs.writeFile(configPath, JSON.stringify(updated, null, 2) + '\n', 'utf8');
    }
  }

  async loadConfig(): Promise<ReqDriveConfig> {
    const configPath = path.join(this.requirementsRoot, '.reqdrive.json');
    let raw: string;
    try {
      raw = await fs.readFile(configPath, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return { ...DEFAULT_CONFIG, requirementsDir: this.requirementsDir };
      }
      throw err;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(
        `Invalid JSON in ${configPath}: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    const result = ReqDriveConfigSchema.safeParse(parsed);
    if (!result.success) {
      const details = result.error.issues
        .map((i) => `${i.path.join('.') || 'config'}: ${i.message}`)
        .join('; ');
      throw new Error(`Invalid .reqdrive.json configuration: ${details}`);
    }
    return result.data;
  }

  async loadRawItems(): Promise<ReqItem[]> {
    const items: ReqItem[] = [];
    for (const type of ITEM_TYPES) {
      const dir = path.join(this.requirementsRoot, TYPE_FOLDER[type]);
      if (!(await exists(dir))) continue;
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
        const fullPath = path.join(dir, entry.name);
        const raw = await fs.readFile(fullPath, 'utf8');
        items.push(parseMarkdownItem(raw, fullPath));
      }
    }
    return items;
  }

  async listItems(filter?: ListItemsFilter): Promise<ComputedItem[]> {
    const raw = await this.loadRawItems();
    let items = computeAllItems(raw);
    if (!filter) return items;

    if (filter.type) {
      items = items.filter((i) => i.type === filter.type);
    }
    if (filter.state) {
      items = items.filter(
        (i) => i.effective_state.toLowerCase() === filter.state!.toLowerCase()
      );
    }
    if (filter.parent) {
      items = items.filter(
        (i) => i.parent?.toUpperCase() === filter.parent!.toUpperCase()
      );
    }
    items = applyAssigneeFilter(items, filter);
    return items;
  }

  async getItem(id: string): Promise<ComputedItem | undefined> {
    const items = await this.listItems();
    return items.find((i) => i.id.toUpperCase() === id.toUpperCase());
  }

  async getReadySubtasks(filter?: ReadySubtasksFilter): Promise<ComputedItem[]> {
    const items = await this.listItems();
    const ready = items.filter(
      (i) =>
        i.type === 'subtask' &&
        i.effective_state === 'Todo' &&
        i.unresolved_blockers.length === 0
    );
    return filter ? applyAssigneeFilter(ready, filter) : ready;
  }

  async resolveDefaultAuthor(fallback = 'user'): Promise<string> {
    return (await resolveGitAuthor(this.repoRoot)) ?? fallback;
  }

  async nextId(
    type: ItemType,
    parentId?: string,
    existingItems?: ReqItem[]
  ): Promise<string> {
    const items = existingItems ?? (await this.loadRawItems());

    if (type === 'epic') {
      const regex = /^EPIC-(\d+)$/i;
      let maxNum = 0;
      for (const item of items) {
        const m = item.id.match(regex);
        if (m) {
          const num = parseInt(m[1], 10);
          if (num > maxNum) maxNum = num;
        }
      }
      return `EPIC-${maxNum + 1}`;
    }

    if (type === 'feature') {
      if (parentId) {
        const epicMatch = parentId.match(/^EPIC-(\d+)$/i);
        if (epicMatch) {
          const epicNum = parseInt(epicMatch[1], 10);
          const regex = /^FEAT-(\d+)-(\d+)$/i;
          let maxNum = 0;
          for (const item of items) {
            const m = item.id.match(regex);
            if (m && parseInt(m[1], 10) === epicNum) {
              const num = parseInt(m[2], 10);
              if (num > maxNum) maxNum = num;
            }
          }
          return `FEAT-${epicNum}-${maxNum + 1}`;
        }
      }
      const regex = /^FEAT-(\d+)$/i;
      let maxNum = 0;
      for (const item of items) {
        const m = item.id.match(regex);
        if (m) {
          const num = parseInt(m[1], 10);
          if (num > maxNum) maxNum = num;
        }
      }
      return `FEAT-${maxNum + 1}`;
    }

    // type === 'subtask'
    if (parentId) {
      let epicNum: number | undefined;
      let featNum: number | undefined;

      const hierFeatMatch = parentId.match(/^FEAT-(\d+)-(\d+)$/i);
      if (hierFeatMatch) {
        epicNum = parseInt(hierFeatMatch[1], 10);
        featNum = parseInt(hierFeatMatch[2], 10);
      } else {
        const legacyFeatMatch = parentId.match(/^FEAT-(\d+)$/i);
        if (legacyFeatMatch) {
          featNum = parseInt(legacyFeatMatch[1], 10);
          const parentItem = items.find(
            (i) => i.id.toUpperCase() === parentId.toUpperCase()
          );
          const parentEpicMatch = parentItem?.parent?.match(/^EPIC-(\d+)$/i);
          epicNum = parentEpicMatch ? parseInt(parentEpicMatch[1], 10) : 0;
        }
      }

      if (epicNum !== undefined && featNum !== undefined) {
        const regex = /^SUB-(\d+)-(\d+)-(\d+)$/i;
        let maxNum = 0;
        for (const item of items) {
          const m = item.id.match(regex);
          if (
            m &&
            parseInt(m[1], 10) === epicNum &&
            parseInt(m[2], 10) === featNum
          ) {
            const num = parseInt(m[3], 10);
            if (num > maxNum) maxNum = num;
          }
        }
        return `SUB-${epicNum}-${featNum}-${maxNum + 1}`;
      }
    }

    const regex = /^SUB-(\d+)$/i;
    let maxNum = 0;
    for (const item of items) {
      const m = item.id.match(regex);
      if (m) {
        const num = parseInt(m[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
    return `SUB-${maxNum + 1}`;
  }

  async createItem(input: CreateItemInput): Promise<ComputedItem> {
    return this.executeItemMutation(
      {
        action: 'create',
        summary: `create ${input.type} "${input.title.trim()}"`,
      },
      (s) => s.createItemLocal(input)
    );
  }

  private async createItemLocal(input: CreateItemInput): Promise<ComputedItem> {
    await this.init();
    const rawItems = await this.loadRawItems();
    const byId = new Map(rawItems.map((i) => [i.id, i]));

    // Validate parent
    if (input.type === 'epic' && input.parent) {
      throw new Error('Epics cannot have a parent');
    }
    if (input.parent) {
      const parentItem = byId.get(input.parent);
      if (!parentItem) {
        throw new Error(`Parent ${input.parent} not found`);
      }
      if (input.type === 'feature' && parentItem.type !== 'epic') {
        throw new Error(`Feature parent must be an epic (got ${parentItem.type})`);
      }
      if (input.type === 'subtask' && parentItem.type !== 'feature') {
        throw new Error(`Subtask parent must be a feature (got ${parentItem.type})`);
      }
    }

    const id = await this.nextId(input.type, input.parent, rawItems);
    const blockedBy = input.blocked_by ?? [];
    for (const dep of blockedBy) {
      if (!byId.has(dep)) {
        throw new Error(`blocked_by item ${dep} not found`);
      }
    }

    // Default order: place after existing siblings
    const siblings = rawItems.filter(
      (i) => i.type === input.type && i.parent === input.parent
    );
    const maxOrder = siblings.reduce((max, s) => Math.max(max, s.order), 0);
    const order = input.order ?? maxOrder + 10;

    const now = new Date().toISOString();
    const fileName = `${id}-${slugifyTitle(input.title)}.md`;
    const filePath = path.join(this.requirementsRoot, TYPE_FOLDER[input.type], fileName);

    const newItem: ReqItem = {
      id,
      type: input.type,
      title: input.title.trim(),
      parent: input.parent,
      state: input.state ?? 'Preparing',
      order,
      assignee: input.assignee?.trim() || undefined,
      branch: input.branch?.trim() || undefined,
      blocked_by: blockedBy,
      prs: input.prs ?? [],
      created_at: now,
      updated_at: now,
      description: input.description?.trim() ?? '',
      acceptance_criteria: (input.acceptance_criteria ?? []).map((text) => ({
        text: text.trim(),
        checked: false,
      })),
      verification_log: [],
      filePath,
    };

    await this.writeItem(newItem);
    const created = await this.getItem(id);
    if (!created) throw new Error(`Failed to reload created item ${id}`);
    return created;
  }

  async updateItem(id: string, patch: UpdateItemInput): Promise<ComputedItem> {
    return this.executeItemMutation(
      {
        action: 'update',
        itemId: id,
        targetItemId: id,
        summary: `update ${id}`,
        assigneeCheck:
          patch.assignee !== undefined
            ? { newAssignee: patch.assignee }
            : undefined,
      },
      (s) => s.updateItemLocal(id, patch)
    );
  }

  private async updateItemLocal(id: string, patch: UpdateItemInput): Promise<ComputedItem> {
    const rawItems = await this.loadRawItems();
    const byId = new Map(rawItems.map((i) => [i.id, i]));
    const existing = rawItems.find((i) => i.id.toUpperCase() === id.toUpperCase());
    if (!existing) throw new Error(`Item ${id} not found`);

    if (patch.parent !== undefined) {
      if (patch.parent === null) {
        existing.parent = undefined;
      } else {
        const parentItem = byId.get(patch.parent);
        if (!parentItem) throw new Error(`Parent ${patch.parent} not found`);
        if (existing.type === 'epic') throw new Error('Epics cannot have a parent');
        if (existing.type === 'feature' && parentItem.type !== 'epic') {
          throw new Error(`Feature parent must be an epic`);
        }
        if (existing.type === 'subtask' && parentItem.type !== 'feature') {
          throw new Error(`Subtask parent must be a feature`);
        }
        existing.parent = patch.parent;
      }
    }

    if (patch.blocked_by !== undefined) {
      for (const dep of patch.blocked_by) {
        if (!byId.has(dep)) throw new Error(`blocked_by item ${dep} not found`);
      }
      const cycle = detectDependencyCycle(byId, existing.id, patch.blocked_by);
      if (cycle) {
        throw new Error(`Dependency cycle detected: ${cycle.join(' -> ')}`);
      }
      existing.blocked_by = patch.blocked_by;
    }

    if (patch.title !== undefined) existing.title = patch.title.trim();
    if (patch.description !== undefined) existing.description = patch.description.trim();
    if (patch.order !== undefined) existing.order = patch.order;
    if (patch.assignee !== undefined) {
      existing.assignee =
        patch.assignee === null ? undefined : patch.assignee.trim() || undefined;
    }
    if (patch.branch !== undefined) {
      existing.branch =
        patch.branch === null ? undefined : patch.branch.trim() || undefined;
    }
    if (patch.prs !== undefined) existing.prs = Array.from(new Set(patch.prs));
    if (patch.acceptance_criteria !== undefined) {
      existing.acceptance_criteria = patch.acceptance_criteria;
    }

    existing.updated_at = new Date().toISOString();
    await this.writeItem(existing);

    const updated = await this.getItem(existing.id);
    if (!updated) throw new Error(`Failed to reload updated item ${existing.id}`);
    return updated;
  }

  async deleteItem(id: string): Promise<MutationSyncResult | undefined> {
    const { sync } = await this.executeMutation(
      {
        action: 'delete',
        itemId: id,
        targetItemId: id,
        summary: `delete ${id}`,
      },
      (s) => s.deleteItemLocal(id)
    );
    return sync;
  }

  private async deleteItemLocal(id: string): Promise<void> {
    const rawItems = await this.loadRawItems();
    const existing = rawItems.find((i) => i.id.toUpperCase() === id.toUpperCase());
    if (!existing) throw new Error(`Item ${id} not found`);

    const hasChildren = rawItems.some((i) => i.parent === existing.id);
    if (hasChildren) {
      throw new Error(
        `Cannot delete ${existing.id} because it still has child items. Reparent or delete children first.`
      );
    }

    await fs.unlink(existing.filePath);
  }

  async moveState(
    id: string,
    targetState: ItemState,
    options: MoveOptions = {}
  ): Promise<ComputedItem> {
    return this.executeItemMutation(
      {
        action: 'move',
        itemId: id,
        targetItemId: id,
        summary: `move ${id} to ${targetState}`,
      },
      (s) => s.moveStateLocal(id, targetState, options)
    );
  }

  private async moveStateLocal(
    id: string,
    targetState: ItemState,
    options: MoveOptions = {}
  ): Promise<ComputedItem> {
    const computed = await this.listItems();
    const computedMap = new Map(computed.map((i) => [i.id, i]));
    const item = computed.find((i) => i.id.toUpperCase() === id.toUpperCase());
    if (!item) throw new Error(`Item ${id} not found`);

    const check = checkStateTransition(item, targetState, computedMap);
    if (!check.allowed) {
      if (!options.force) {
        throw new HardBlockError(item.id, targetState, check.reasons);
      }
      if (!options.reason || !options.reason.trim()) {
        throw new Error(
          `--force requires a non-empty --reason explaining why the hard block was bypassed.`
        );
      }
    }

    const rawItems = await this.loadRawItems();
    const raw = rawItems.find((i) => i.id === item.id);
    if (!raw) throw new Error(`Item ${item.id} not found on disk`);

    raw.state = targetState;
    if (raw.type !== 'subtask') {
      // If user explicitly moves parent to a state different from derived, mark override
      raw.state_override = item.derived_state ? targetState !== item.derived_state : false;
    }

    if (!check.allowed && options.force && options.reason) {
      const blockedSummary = check.reasons.map((r) => r.message).join('; ');
      const author =
        options.author?.trim() || (await this.resolveDefaultAuthor('user'));
      raw.verification_log.push({
        timestamp: formatTimestamp(new Date()),
        author,
        body: `FORCED transition to ${targetState} (bypassed: ${blockedSummary}).\nReason: ${options.reason.trim()}`,
      });
    }

    raw.updated_at = new Date().toISOString();
    await this.writeItem(raw);

    const updated = await this.getItem(raw.id);
    if (!updated) throw new Error(`Failed to reload moved item ${raw.id}`);
    return updated;
  }

  async resetParentOverride(id: string): Promise<ComputedItem> {
    return this.executeItemMutation(
      {
        action: 'reset-override',
        itemId: id,
        targetItemId: id,
        summary: `reset state override on ${id}`,
      },
      (s) => s.resetParentOverrideLocal(id)
    );
  }

  private async resetParentOverrideLocal(id: string): Promise<ComputedItem> {
    const rawItems = await this.loadRawItems();
    const raw = rawItems.find((i) => i.id.toUpperCase() === id.toUpperCase());
    if (!raw) throw new Error(`Item ${id} not found`);
    if (raw.type === 'subtask') {
      throw new Error(`Subtasks do not support state_override`);
    }

    const computed = await this.listItems();
    const current = computed.find((i) => i.id === raw.id);
    raw.state_override = false;
    if (current?.derived_state) {
      raw.state = current.derived_state;
    }
    raw.updated_at = new Date().toISOString();
    await this.writeItem(raw);

    const updated = await this.getItem(raw.id);
    if (!updated) throw new Error(`Failed to reload item ${raw.id}`);
    return updated;
  }

  async toggleCriterion(
    id: string,
    index: number,
    checked?: boolean
  ): Promise<ComputedItem> {
    return this.executeItemMutation(
      {
        action: 'criterion',
        itemId: id,
        targetItemId: id,
        summary: `update criterion ${index} on ${id}`,
      },
      (s) => s.toggleCriterionLocal(id, index, checked)
    );
  }

  private async toggleCriterionLocal(
    id: string,
    index: number,
    checked?: boolean
  ): Promise<ComputedItem> {
    const rawItems = await this.loadRawItems();
    const raw = rawItems.find((i) => i.id.toUpperCase() === id.toUpperCase());
    if (!raw) throw new Error(`Item ${id} not found`);

    if (index < 0 || index >= raw.acceptance_criteria.length) {
      throw new Error(
        `Criterion index ${index} out of range (0..${raw.acceptance_criteria.length - 1})`
      );
    }

    raw.acceptance_criteria[index].checked =
      checked !== undefined ? checked : !raw.acceptance_criteria[index].checked;
    raw.updated_at = new Date().toISOString();
    await this.writeItem(raw);

    const updated = await this.getItem(raw.id);
    if (!updated) throw new Error(`Failed to reload item ${raw.id}`);
    return updated;
  }

  async addCriterion(id: string, text: string): Promise<ComputedItem> {
    return this.executeItemMutation(
      {
        action: 'criterion',
        itemId: id,
        targetItemId: id,
        summary: `add criterion to ${id}`,
      },
      (s) => s.addCriterionLocal(id, text)
    );
  }

  private async addCriterionLocal(id: string, text: string): Promise<ComputedItem> {
    const rawItems = await this.loadRawItems();
    const raw = rawItems.find((i) => i.id.toUpperCase() === id.toUpperCase());
    if (!raw) throw new Error(`Item ${id} not found`);

    raw.acceptance_criteria.push({ text: text.trim(), checked: false });
    raw.updated_at = new Date().toISOString();
    await this.writeItem(raw);

    const updated = await this.getItem(raw.id);
    if (!updated) throw new Error(`Failed to reload item ${raw.id}`);
    return updated;
  }

  async assignItem(
    id: string,
    assignee: string | null,
    branch?: string | null
  ): Promise<ComputedItem> {
    const patch: UpdateItemInput = { assignee };
    if (branch !== undefined) {
      patch.branch = branch;
    }
    return this.executeItemMutation(
      {
        action: 'assign',
        itemId: id,
        targetItemId: id,
        summary: assignee ? `assign ${id} to ${assignee}` : `unassign ${id}`,
        assigneeCheck: { newAssignee: assignee },
      },
      (s) => s.updateItemLocal(id, patch)
    );
  }

  async addVerificationEntry(
    id: string,
    entry: Omit<VerificationEntry, 'timestamp' | 'author'> & {
      timestamp?: string;
      author?: string;
    }
  ): Promise<ComputedItem> {
    return this.executeItemMutation(
      {
        action: 'verify',
        itemId: id,
        targetItemId: id,
        summary: `add verification entry to ${id}`,
      },
      (s) => s.addVerificationEntryLocal(id, entry)
    );
  }

  private async addVerificationEntryLocal(
    id: string,
    entry: Omit<VerificationEntry, 'timestamp' | 'author'> & {
      timestamp?: string;
      author?: string;
    }
  ): Promise<ComputedItem> {
    const rawItems = await this.loadRawItems();
    const raw = rawItems.find((i) => i.id.toUpperCase() === id.toUpperCase());
    if (!raw) throw new Error(`Item ${id} not found`);

    const author =
      entry.author?.trim() || (await this.resolveDefaultAuthor('ai-agent'));

    raw.verification_log.push({
      timestamp: entry.timestamp ?? formatTimestamp(new Date()),
      author,
      pr: entry.pr?.trim() || undefined,
      body: entry.body.trim(),
    });
    raw.updated_at = new Date().toISOString();
    await this.writeItem(raw);

    const updated = await this.getItem(raw.id);
    if (!updated) throw new Error(`Failed to reload item ${raw.id}`);
    return updated;
  }

  async linkPr(id: string, prUrl: string): Promise<ComputedItem> {
    return this.executeItemMutation(
      {
        action: 'link-pr',
        itemId: id,
        targetItemId: id,
        summary: `link PR to ${id}`,
      },
      (s) => s.linkPrLocal(id, prUrl)
    );
  }

  private async linkPrLocal(id: string, prUrl: string): Promise<ComputedItem> {
    const rawItems = await this.loadRawItems();
    const raw = rawItems.find((i) => i.id.toUpperCase() === id.toUpperCase());
    if (!raw) throw new Error(`Item ${id} not found`);

    const trimmed = prUrl.trim();
    if (!raw.prs.includes(trimmed)) {
      raw.prs.push(trimmed);
      raw.updated_at = new Date().toISOString();
      await this.writeItem(raw);
    }

    const updated = await this.getItem(raw.id);
    if (!updated) throw new Error(`Failed to reload item ${raw.id}`);
    return updated;
  }

  async renumberItem(
    oldId: string,
    newId: string,
    options: RenumberOptions = {}
  ): Promise<RenumberResult> {
    const { result, sync, worktreePath } = await this.executeMutation(
      {
        action: 'renumber',
        itemId: oldId,
        targetItemId: oldId,
        summary: `renumber ${oldId} to ${newId}`,
      },
      (s) => s.renumberItemLocal(oldId, newId, options)
    );
    if (!sync) return result;
    return {
      ...result,
      oldFilePath: worktreePath
        ? this.rewritePathFromWorktree(result.oldFilePath, worktreePath)
        : result.oldFilePath,
      newFilePath: worktreePath
        ? this.rewritePathFromWorktree(result.newFilePath, worktreePath)
        : result.newFilePath,
      sync,
    };
  }

  private async renumberItemLocal(
    oldId: string,
    newId: string,
    options: RenumberOptions = {}
  ): Promise<RenumberResult> {
    const trimmedNewId = newId.trim();
    if (!trimmedNewId) {
      throw new Error('New ID cannot be empty');
    }

    const rawItems = await this.loadRawItems();
    const matches = rawItems.filter(
      (i) => i.id.toUpperCase() === oldId.toUpperCase()
    );
    if (matches.length === 0) {
      throw new Error(`Item ${oldId} not found`);
    }

    let target: ReqItem;
    if (matches.length === 1) {
      if (options.filePath) {
        const resolved = path.resolve(this.repoRoot, options.filePath);
        const abs = path.resolve(options.filePath);
        const m = matches[0];
        if (
          m.filePath !== resolved &&
          m.filePath !== abs &&
          path.basename(m.filePath) !== options.filePath
        ) {
          throw new Error(
            `File "${options.filePath}" does not match item ${oldId} (${m.filePath})`
          );
        }
      }
      target = matches[0];
    } else {
      if (!options.filePath) {
        const fileList = matches.map((m) => `  - ${m.filePath}`).join('\n');
        throw new Error(
          `Multiple files have ID ${oldId}:\n${fileList}\nSpecify --file <path> to choose which file to renumber.`
        );
      }
      const resolved = path.resolve(this.repoRoot, options.filePath);
      const abs = path.resolve(options.filePath);
      const found = matches.find(
        (m) =>
          m.filePath === resolved ||
          m.filePath === abs ||
          path.basename(m.filePath) === options.filePath
      );
      if (!found) {
        throw new Error(
          `No duplicate item with ID ${oldId} found at "${options.filePath}"`
        );
      }
      target = found;
    }

    if (trimmedNewId.toUpperCase() === target.id.toUpperCase()) {
      throw new Error(`New ID must differ from old ID (${target.id})`);
    }

    const expectedPrefix = ID_PREFIX[target.type];
    if (!new RegExp(`^${expectedPrefix}-[A-Za-z0-9-]+$`, 'i').test(trimmedNewId)) {
      throw new Error(
        `Invalid new ID "${trimmedNewId}" for ${target.type}. Expected format starting with "${expectedPrefix}-".`
      );
    }

    if (rawItems.some((i) => i.id.toUpperCase() === trimmedNewId.toUpperCase())) {
      throw new Error(`Item ID ${trimmedNewId} already exists`);
    }

    const canonicalOldId = target.id;
    const oldFilePath = target.filePath;
    const dir = path.dirname(oldFilePath);
    const oldBase = path.basename(oldFilePath);
    const oldPrefixRegex = new RegExp(`^${escapeRegExp(canonicalOldId)}(?=-|\\.md$)`, 'i');
    const newFileName = oldPrefixRegex.test(oldBase)
      ? oldBase.replace(oldPrefixRegex, trimmedNewId)
      : `${trimmedNewId}-${slugifyTitle(target.title)}.md`;
    const newFilePath = path.join(dir, newFileName);

    if (newFilePath !== oldFilePath && (await exists(newFilePath))) {
      throw new Error(`Target file already exists: ${newFilePath}`);
    }

    const now = new Date().toISOString();
    target.id = trimmedNewId;
    target.filePath = newFilePath;
    target.updated_at = now;
    await this.writeItem(target);
    if (newFilePath !== oldFilePath) {
      await fs.unlink(oldFilePath);
    }

    const updatedReferences: string[] = [];
    const skippedReferenceRewrite = matches.length > 1;
    if (!skippedReferenceRewrite) {
      for (const item of rawItems) {
        if (item === target) continue;
        let changed = false;
        if (
          item.parent &&
          item.parent.toUpperCase() === canonicalOldId.toUpperCase()
        ) {
          item.parent = trimmedNewId;
          changed = true;
        }
        if (
          item.blocked_by.some(
            (dep) => dep.toUpperCase() === canonicalOldId.toUpperCase()
          )
        ) {
          item.blocked_by = Array.from(
            new Set(
              item.blocked_by.map((dep) =>
                dep.toUpperCase() === canonicalOldId.toUpperCase()
                  ? trimmedNewId
                  : dep
              )
            )
          );
          changed = true;
        }
        if (changed) {
          item.updated_at = now;
          await this.writeItem(item);
          updatedReferences.push(item.id);
        }
      }
    }

    return {
      oldId: canonicalOldId,
      newId: trimmedNewId,
      oldFilePath,
      newFilePath,
      updatedReferences,
      ...(skippedReferenceRewrite ? { skippedReferenceRewrite: true } : {}),
    };
  }

  async validate(): Promise<ValidationIssue[]> {
    const rawItems = await this.loadRawItems();
    return validateItems(rawItems);
  }

  private async executeItemMutation(
    meta: MutationSyncMeta,
    mutate: (targetStore: ReqDriveStore) => Promise<ComputedItem>
  ): Promise<ComputedItem> {
    const { result, sync, worktreePath } = await this.executeMutation(meta, mutate);
    if (!sync) return result;
    return {
      ...result,
      filePath: worktreePath
        ? this.rewritePathFromWorktree(result.filePath, worktreePath)
        : result.filePath,
      sync,
    };
  }

  private async executeMutation<T>(
    meta: MutationSyncMeta,
    mutate: (targetStore: ReqDriveStore) => Promise<T>
  ): Promise<{ result: T; sync?: MutationSyncResult; worktreePath?: string }> {
    if (this.options.skipSync) {
      const result = await mutate(this);
      return { result };
    }

    const config = await this.loadConfig();
    if (config.syncMode === 'local') {
      const result = await mutate(this);
      return { result };
    }

    // Gather lightweight local snapshot info for semantic conflict detection
    let enrichedMeta = meta;
    if (meta.targetItemId) {
      try {
        const localItem = await this.getItem(meta.targetItemId);
        enrichedMeta = {
          ...meta,
          localItemExisted: Boolean(localItem),
          assigneeCheck: meta.assigneeCheck
            ? {
                ...meta.assigneeCheck,
                localAssignee: localItem?.assignee,
              }
            : undefined,
        };
      } catch {
        // Ignore local read errors; worktree will validate against defaultBranch
      }
    }

    return runInWorktree(
      this.repoRoot,
      config,
      enrichedMeta,
      (worktreePath) =>
        new ReqDriveStore(worktreePath, config.requirementsDir, { skipSync: true }),
      mutate,
      {
        remote: this.options.remote,
        prCreator: this.options.prCreator,
        beforeConflictCheck: this.options.beforeConflictCheck,
      }
    );
  }

  private rewritePathFromWorktree(filePath: string, worktreePath: string): string {
    const rel = path.relative(worktreePath, filePath);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      return filePath;
    }
    return path.join(this.repoRoot, rel);
  }

  private async writeItem(item: ReqItem): Promise<void> {
    await fs.mkdir(path.dirname(item.filePath), { recursive: true });
    const content = serializeMarkdownItem(item);
    await fs.writeFile(item.filePath, content, 'utf8');
  }
}

export function formatTimestamp(date: Date): string {
  return date.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function applyAssigneeFilter(
  items: ComputedItem[],
  filter: ReadySubtasksFilter
): ComputedItem[] {
  const assignee = filter.assignee?.trim();
  const unassigned = Boolean(filter.unassigned);
  if (assignee && unassigned) {
    const lower = assignee.toLowerCase();
    return items.filter(
      (i) => !i.assignee || i.assignee.toLowerCase() === lower
    );
  }
  if (unassigned) {
    return items.filter((i) => !i.assignee);
  }
  if (assignee) {
    const lower = assignee.toLowerCase();
    return items.filter((i) => i.assignee?.toLowerCase() === lower);
  }
  return items;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}
