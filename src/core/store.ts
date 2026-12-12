import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ComputedItem,
  HardBlockError,
  ID_PREFIX,
  ITEM_TYPES,
  ItemState,
  ItemType,
  ReqDriveConfig,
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

const DEFAULT_CONFIG: ReqDriveConfig = {
  requirementsDir: 'requirements',
  autoSyncOnMerge: true,
};

export interface CreateItemInput {
  type: ItemType;
  title: string;
  parent?: string;
  description?: string;
  state?: ItemState;
  order?: number;
  blocked_by?: string[];
  prs?: string[];
  acceptance_criteria?: string[];
}

export interface UpdateItemInput {
  title?: string;
  parent?: string | null;
  description?: string;
  order?: number;
  blocked_by?: string[];
  prs?: string[];
  acceptance_criteria?: { text: string; checked: boolean }[];
}

export interface MoveOptions {
  force?: boolean;
  reason?: string;
  author?: string;
}

export class ReqDriveStore {
  public readonly repoRoot: string;
  public readonly requirementsRoot: string;

  constructor(repoRoot: string, requirementsDir = DEFAULT_CONFIG.requirementsDir) {
    this.repoRoot = path.resolve(repoRoot);
    this.requirementsRoot = path.join(this.repoRoot, requirementsDir);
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

  async init(): Promise<void> {
    await fs.mkdir(this.requirementsRoot, { recursive: true });
    for (const type of ITEM_TYPES) {
      await fs.mkdir(path.join(this.requirementsRoot, TYPE_FOLDER[type]), {
        recursive: true,
      });
    }
    const configPath = path.join(this.requirementsRoot, '.reqdrive.json');
    if (!(await exists(configPath))) {
      await fs.writeFile(configPath, JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n', 'utf8');
    }
  }

  async loadConfig(): Promise<ReqDriveConfig> {
    const configPath = path.join(this.requirementsRoot, '.reqdrive.json');
    try {
      const raw = await fs.readFile(configPath, 'utf8');
      return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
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

  async listItems(): Promise<ComputedItem[]> {
    const raw = await this.loadRawItems();
    return computeAllItems(raw);
  }

  async getItem(id: string): Promise<ComputedItem | undefined> {
    const items = await this.listItems();
    return items.find((i) => i.id.toUpperCase() === id.toUpperCase());
  }

  async getReadySubtasks(): Promise<ComputedItem[]> {
    const items = await this.listItems();
    return items.filter(
      (i) =>
        i.type === 'subtask' &&
        i.effective_state === 'Todo' &&
        i.unresolved_blockers.length === 0
    );
  }

  async nextId(type: ItemType, existingItems?: ReqItem[]): Promise<string> {
    const items = existingItems ?? (await this.loadRawItems());
    const prefix = ID_PREFIX[type];
    const regex = new RegExp(`^${prefix}-(\\d+)$`, 'i');
    let maxNum = 0;
    for (const item of items) {
      const m = item.id.match(regex);
      if (m) {
        const num = parseInt(m[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
    return `${prefix}-${String(maxNum + 1).padStart(3, '0')}`;
  }

  async createItem(input: CreateItemInput): Promise<ComputedItem> {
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

    const id = await this.nextId(input.type, rawItems);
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

  async deleteItem(id: string): Promise<void> {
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
      raw.verification_log.push({
        timestamp: formatTimestamp(new Date()),
        author: options.author ?? 'user',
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

  async addVerificationEntry(
    id: string,
    entry: Omit<VerificationEntry, 'timestamp'> & { timestamp?: string }
  ): Promise<ComputedItem> {
    const rawItems = await this.loadRawItems();
    const raw = rawItems.find((i) => i.id.toUpperCase() === id.toUpperCase());
    if (!raw) throw new Error(`Item ${id} not found`);

    raw.verification_log.push({
      timestamp: entry.timestamp ?? formatTimestamp(new Date()),
      author: entry.author.trim() || 'ai-agent',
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

  async validate(): Promise<ValidationIssue[]> {
    const rawItems = await this.loadRawItems();
    return validateItems(rawItems);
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

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}
