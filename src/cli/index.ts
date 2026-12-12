#!/usr/bin/env node
import { Command } from 'commander';
import fs from 'node:fs/promises';
import path from 'node:path';
import { exec } from 'node:child_process';
import {
  ComputedItem,
  HardBlockError,
  ITEM_STATES,
  ITEM_TYPES,
  ItemState,
  ItemType,
  MutationSyncResult,
  ReqDriveStore,
  SYNC_MODES,
  SyncConflictError,
  SyncMode,
} from '../core/index.js';
import { GitHubClient } from '../github/client.js';
import { AGENT_GUIDE_CONTENT } from './agent-guide.js';
import { buildCiWorkflowContent, CI_WORKFLOW_RELATIVE_PATH } from './ci-workflow.js';
import { startMcpServer } from '../mcp/server.js';
import { startWebServer } from '../server/app.js';

const program = new Command();

program
  .name('reqdrive')
  .description('Git-native, Markdown-backed local requirements manager')
  .version('0.1.0');

program
  .command('init')
  .description('Initialize ReqDrive in the current repository')
  .option('--with-agent-guide', 'Also write requirements/REQDRIVE.md for AI agents')
  .option('--with-ci', 'Also scaffold .github/workflows/reqdrive-validate.yml for PR validation')
  .option('--default-branch <branch>', 'Default branch for remote sync (default: main)')
  .option(
    '--sync-mode <mode>',
    `Mutation sync mode (${SYNC_MODES.join('|')})`
  )
  .action(
    async (opts: {
      withAgentGuide?: boolean;
      withCi?: boolean;
      defaultBranch?: string;
      syncMode?: string;
    }) => {
      if (opts.syncMode && !SYNC_MODES.includes(opts.syncMode as SyncMode)) {
        fail(`Invalid sync mode "${opts.syncMode}". Must be one of: ${SYNC_MODES.join(', ')}`);
      }
      const store = await ReqDriveStore.fromCwd();
      const overrides: { defaultBranch?: string; syncMode?: SyncMode } = {};
      if (opts.defaultBranch) overrides.defaultBranch = opts.defaultBranch;
      if (opts.syncMode) overrides.syncMode = opts.syncMode as SyncMode;
      await store.init(Object.keys(overrides).length > 0 ? overrides : undefined);
      console.log(`Initialized ReqDrive at ${store.requirementsRoot}`);
      if (opts.withAgentGuide) {
        const guidePath = path.join(store.requirementsRoot, 'REQDRIVE.md');
        await fs.writeFile(guidePath, AGENT_GUIDE_CONTENT, 'utf8');
        console.log(`Created AI agent guide at ${guidePath}`);
      }
      if (opts.withCi) {
        const config = await store.loadConfig();
        const workflowPath = path.join(store.repoRoot, CI_WORKFLOW_RELATIVE_PATH);
        await fs.mkdir(path.dirname(workflowPath), { recursive: true });
        await fs.writeFile(
          workflowPath,
          buildCiWorkflowContent(config.requirementsDir),
          'utf8'
        );
        console.log(`Created GitHub Actions workflow at ${workflowPath}`);
      }
    }
  );

program
  .command('ui')
  .description('Launch the local ReqDrive web UI')
  .option('-p, --port <number>', 'Port to listen on', '4321')
  .option('--no-open', 'Do not automatically open the browser')
  .action(async (opts: { port: string; open: boolean }) => {
    const store = await ReqDriveStore.fromCwd();
    if (!(await store.isInitialized())) {
      await store.init();
      console.log(`Initialized ReqDrive at ${store.requirementsRoot}`);
    }
    const port = parseInt(opts.port, 10) || 4321;
    const { url } = await startWebServer(store, port);
    console.log(`ReqDrive UI running at ${url}`);
    console.log(`Watching ${store.requirementsRoot}`);
    if (opts.open) {
      openBrowser(url);
    }
  });

program
  .command('mcp')
  .description('Start the ReqDrive stdio MCP server for AI coding agents')
  .action(async () => {
    const store = await ReqDriveStore.fromCwd();
    await startMcpServer(store);
  });

program
  .command('list')
  .description('List epics, features, and subtasks')
  .option('-t, --type <type>', 'Filter by type (epic|feature|subtask)')
  .option('-s, --state <state>', 'Filter by effective state')
  .option('-p, --parent <id>', 'Filter by parent ID')
  .option('-a, --assignee <name>', 'Filter by assignee')
  .option('--unassigned', 'Show only unassigned items')
  .option('--ready', 'Show only unblocked Todo subtasks')
  .option('--json', 'Output JSON')
  .action(
    async (opts: {
      type?: string;
      state?: string;
      parent?: string;
      assignee?: string;
      unassigned?: boolean;
      ready?: boolean;
      json?: boolean;
    }) => {
      const store = await ReqDriveStore.fromCwd();
      let items = opts.ready
        ? await store.getReadySubtasks({
            assignee: opts.assignee,
            unassigned: opts.unassigned,
          })
        : await store.listItems({
            type: opts.type as ItemType | undefined,
            state: opts.state as ItemState | undefined,
            parent: opts.parent,
            assignee: opts.assignee,
            unassigned: opts.unassigned,
          });

      if (opts.ready) {
        if (opts.type) {
          items = items.filter((i) => i.type === opts.type);
        }
        if (opts.state) {
          items = items.filter(
            (i) => i.effective_state.toLowerCase() === opts.state!.toLowerCase()
          );
        }
        if (opts.parent) {
          items = items.filter(
            (i) => i.parent?.toUpperCase() === opts.parent!.toUpperCase()
          );
        }
      }

      if (opts.json) {
        console.log(JSON.stringify(items, null, 2));
        return;
      }

      if (items.length === 0) {
        console.log('No items found.');
        return;
      }

      for (const item of items) {
        printItemLine(item);
      }
    }
  );

program
  .command('show <id>')
  .description('Show full details for an item')
  .option('--json', 'Output JSON')
  .action(async (id: string, opts: { json?: boolean }) => {
    const store = await ReqDriveStore.fromCwd();
    const item = await store.getItem(id);
    if (!item) {
      fail(`Item ${id} not found`);
    }
    if (opts.json) {
      console.log(JSON.stringify(item, null, 2));
      return;
    }

    console.log(`${item.id} [${item.type}] — ${item.title}`);
    console.log(
      `State: ${item.effective_state}${
        item.state_override ? ` (manual override; derived: ${item.derived_state})` : ''
      }`
    );
    if (item.parent) console.log(`Parent: ${item.parent}`);
    if (item.assignee) console.log(`Assignee: ${item.assignee}`);
    if (item.branch) console.log(`Branch: ${item.branch}`);
    console.log(`Order: ${item.order}`);
    if (item.blocked_by.length > 0) {
      console.log(
        `Blocked by: ${item.blocked_by.join(', ')}${
          item.unresolved_blockers.length > 0
            ? ` (unresolved: ${item.unresolved_blockers.join(', ')})`
            : ' (all resolved)'
        }`
      );
    }
    if (item.prs.length > 0) {
      console.log(`PRs:\n${item.prs.map((p) => `  - ${p}`).join('\n')}`);
    }
    if (item.description) {
      console.log(`\nDescription:\n${item.description}`);
    }
    if (item.acceptance_criteria.length > 0) {
      console.log('\nAcceptance Criteria:');
      item.acceptance_criteria.forEach((c, idx) => {
        console.log(`  ${idx}. [${c.checked ? 'x' : ' '}] ${c.text}`);
      });
    }
    if (item.verification_log.length > 0) {
      console.log('\nVerification Log:');
      for (const entry of item.verification_log) {
        console.log(
          `  • ${entry.timestamp} — ${entry.author}${entry.pr ? ` (${entry.pr})` : ''}`
        );
        console.log(`    ${entry.body.replace(/\n/g, '\n    ')}`);
      }
    }
  });

program
  .command('create <type>')
  .description('Create a new epic, feature, or subtask')
  .requiredOption('--title <title>', 'Item title')
  .option('--parent <id>', 'Parent ID (required for feature/subtask)')
  .option('--description <text>', 'Description text')
  .option('--state <state>', 'Initial state', 'Preparing')
  .option('--order <number>', 'Sort order within parent')
  .option('--assignee <name>', 'Assignee / owner')
  .option('--branch <name>', 'Associated git branch')
  .option('--blocked-by <ids...>', 'IDs that block this item')
  .option('--criteria <items...>', 'Acceptance criteria items')
  .option('--json', 'Output JSON')
  .action(
    async (
      type: string,
      opts: {
        title: string;
        parent?: string;
        description?: string;
        state: string;
        order?: string;
        assignee?: string;
        branch?: string;
        blockedBy?: string[];
        criteria?: string[];
        json?: boolean;
      }
    ) => {
      if (!ITEM_TYPES.includes(type as ItemType)) {
        fail(`Invalid type "${type}". Must be one of: ${ITEM_TYPES.join(', ')}`);
      }
      if (!ITEM_STATES.includes(opts.state as ItemState)) {
        fail(`Invalid state "${opts.state}". Must be one of: ${ITEM_STATES.join(', ')}`);
      }
      const store = await ReqDriveStore.fromCwd();
      const created = await store.createItem({
        type: type as ItemType,
        title: opts.title,
        parent: opts.parent,
        description: opts.description,
        state: opts.state as ItemState,
        order: opts.order !== undefined ? Number(opts.order) : undefined,
        assignee: opts.assignee,
        branch: opts.branch,
        blocked_by: opts.blockedBy,
        acceptance_criteria: opts.criteria,
      });

      if (opts.json) {
        console.log(JSON.stringify(created, null, 2));
      } else {
        console.log(`Created ${created.id}: ${created.title} (${created.filePath})`);
        printSyncResult(created.sync);
      }
    }
  );

program
  .command('update <id>')
  .description('Update an existing item')
  .option('--title <title>', 'New title')
  .option('--description <text>', 'New description')
  .option('--parent <id>', 'New parent ID')
  .option('--order <number>', 'New sort order')
  .option('--assignee <name>', 'Set assignee (pass empty string to clear)')
  .option('--branch <name>', 'Set git branch (pass empty string to clear)')
  .option('--blocked-by <ids...>', 'Replace blocked_by list (pass empty to clear)')
  .option('--json', 'Output JSON')
  .action(
    async (
      id: string,
      opts: {
        title?: string;
        description?: string;
        parent?: string;
        order?: string;
        assignee?: string;
        branch?: string;
        blockedBy?: string[];
        json?: boolean;
      }
    ) => {
      const store = await ReqDriveStore.fromCwd();
      const updated = await store.updateItem(id, {
        title: opts.title,
        description: opts.description,
        parent: opts.parent,
        order: opts.order !== undefined ? Number(opts.order) : undefined,
        assignee: opts.assignee !== undefined ? opts.assignee || null : undefined,
        branch: opts.branch !== undefined ? opts.branch || null : undefined,
        blocked_by: opts.blockedBy,
      });
      if (opts.json) {
        console.log(JSON.stringify(updated, null, 2));
      } else {
        console.log(`Updated ${updated.id}: ${updated.title}`);
        printSyncResult(updated.sync);
      }
    }
  );

program
  .command('assign <id> [assignee]')
  .description('Assign an owner to an item (or --clear to unassign, --me for git user.name)')
  .option('--clear', 'Clear the assignee (unassign)')
  .option('--me', 'Assign to git config user.name')
  .option('--branch <name>', 'Also set associated git branch')
  .option('--json', 'Output JSON')
  .action(
    async (
      id: string,
      assignee: string | undefined,
      opts: { clear?: boolean; me?: boolean; branch?: string; json?: boolean }
    ) => {
      const store = await ReqDriveStore.fromCwd();
      let targetAssignee: string | null;
      if (opts.clear) {
        targetAssignee = null;
      } else if (opts.me) {
        const gitAuthor = await store.resolveDefaultAuthor('');
        if (!gitAuthor) {
          fail('Could not resolve git config user.name. Pass an explicit assignee.');
        }
        targetAssignee = gitAuthor;
      } else if (assignee && assignee.trim()) {
        targetAssignee = assignee.trim();
      } else {
        fail('Provide an assignee name, --me, or --clear to unassign.');
      }

      const updated = await store.assignItem(
        id,
        targetAssignee,
        opts.branch !== undefined ? opts.branch || null : undefined
      );
      if (opts.json) {
        console.log(JSON.stringify(updated, null, 2));
      } else if (updated.assignee) {
        console.log(`Assigned ${updated.id} -> ${updated.assignee}`);
        printSyncResult(updated.sync);
      } else {
        console.log(`Unassigned ${updated.id}`);
        printSyncResult(updated.sync);
      }
    }
  );

program
  .command('delete <id>')
  .description('Delete an item (fails if it has children)')
  .option('--json', 'Output JSON')
  .action(async (id: string, opts: { json?: boolean }) => {
    const store = await ReqDriveStore.fromCwd();
    const sync = await store.deleteItem(id);
    if (opts.json) {
      console.log(JSON.stringify({ deleted: id, ...(sync ? { sync } : {}) }, null, 2));
    } else {
      console.log(`Deleted ${id}`);
      printSyncResult(sync);
    }
  });

program
  .command('move <id> <state>')
  .description('Transition an item to a new state (enforces hard blocks)')
  .option('--force', 'Bypass hard block (requires --reason)')
  .option('--reason <text>', 'Audit reason when using --force')
  .option('--by <author>', 'Author name for audit log (defaults to git config user.name)')
  .option('--json', 'Output JSON')
  .action(
    async (
      id: string,
      state: string,
      opts: { force?: boolean; reason?: string; by?: string; json?: boolean }
    ) => {
      if (!ITEM_STATES.includes(state as ItemState)) {
        fail(`Invalid state "${state}". Must be one of: ${ITEM_STATES.join(', ')}`);
      }
      const store = await ReqDriveStore.fromCwd();
      try {
        const moved = await store.moveState(id, state as ItemState, {
          force: opts.force,
          reason: opts.reason,
          author: opts.by,
        });
        if (opts.json) {
          console.log(JSON.stringify(moved, null, 2));
        } else {
          console.log(`Moved ${moved.id} -> ${moved.effective_state}`);
          printSyncResult(moved.sync);
        }
      } catch (err) {
        if (err instanceof HardBlockError) {
          if (opts.json) {
            console.log(
              JSON.stringify(
                {
                  error: 'HARD_BLOCK',
                  itemId: err.itemId,
                  targetState: err.targetState,
                  reasons: err.reasons,
                },
                null,
                2
              )
            );
            process.exit(2);
          }
          console.error(err.message);
          for (const r of err.reasons) {
            for (const d of r.details) {
              console.error(`    • ${d}`);
            }
          }
          process.exit(2);
        }
        throw err;
      }
    }
  );

program
  .command('reset-override <id>')
  .description('Reset a parent item back to automatic child-state rollup')
  .option('--json', 'Output JSON')
  .action(async (id: string, opts: { json?: boolean }) => {
    const store = await ReqDriveStore.fromCwd();
    const updated = await store.resetParentOverride(id);
    if (opts.json) {
      console.log(JSON.stringify(updated, null, 2));
    } else {
      console.log(`Reset ${updated.id} to auto rollup (${updated.effective_state})`);
      printSyncResult(updated.sync);
    }
  });

program
  .command('check <id> <index>')
  .description('Check (or --uncheck) an acceptance criterion by 0-based index')
  .option('--uncheck', 'Mark criterion as unchecked')
  .option('--json', 'Output JSON')
  .action(async (id: string, indexStr: string, opts: { uncheck?: boolean; json?: boolean }) => {
    const store = await ReqDriveStore.fromCwd();
    const idx = parseInt(indexStr, 10);
    if (Number.isNaN(idx)) fail(`Invalid index: ${indexStr}`);
    const updated = await store.toggleCriterion(id, idx, !opts.uncheck);
    if (opts.json) {
      console.log(JSON.stringify(updated, null, 2));
    } else {
      const c = updated.acceptance_criteria[idx];
      console.log(`${updated.id} [${c.checked ? 'x' : ' '}] ${c.text}`);
      printSyncResult(updated.sync);
    }
  });

program
  .command('add-criterion <id> <text>')
  .description('Add a new acceptance criterion to an item')
  .option('--json', 'Output JSON')
  .action(async (id: string, text: string, opts: { json?: boolean }) => {
    const store = await ReqDriveStore.fromCwd();
    const updated = await store.addCriterion(id, text);
    if (opts.json) {
      console.log(JSON.stringify(updated, null, 2));
    } else {
      console.log(`Added criterion to ${updated.id}`);
      printSyncResult(updated.sync);
    }
  });

program
  .command('verify <id>')
  .description('Append a verification log entry to an item')
  .requiredOption('--note <text>', 'Verification evidence / notes')
  .option('--pr <pr>', 'PR reference (e.g. "PR #42")')
  .option('--by <author>', 'Author or agent name (defaults to git config user.name)')
  .option('--json', 'Output JSON')
  .action(
    async (
      id: string,
      opts: { note: string; pr?: string; by?: string; json?: boolean }
    ) => {
      const store = await ReqDriveStore.fromCwd();
      const updated = await store.addVerificationEntry(id, {
        author: opts.by,
        pr: opts.pr,
        body: opts.note,
      });
      if (opts.json) {
        console.log(JSON.stringify(updated, null, 2));
      } else {
        console.log(`Logged verification entry on ${updated.id}`);
        printSyncResult(updated.sync);
      }
    }
  );

program
  .command('link-pr <id> <url>')
  .description('Link a GitHub PR URL to an item')
  .option('--json', 'Output JSON')
  .action(async (id: string, url: string, opts: { json?: boolean }) => {
    const store = await ReqDriveStore.fromCwd();
    const updated = await store.linkPr(id, url);
    if (opts.json) {
      console.log(JSON.stringify(updated, null, 2));
    } else {
      console.log(`Linked ${url} to ${updated.id}`);
      printSyncResult(updated.sync);
    }
  });

program
  .command('sync')
  .description('Fetch live GitHub PR status and auto-transition eligible merged subtasks')
  .option('--no-auto-merge', 'Only fetch PR statuses without auto-transitioning')
  .option('--json', 'Output JSON')
  .action(async (opts: { autoMerge: boolean; json?: boolean }) => {
    const store = await ReqDriveStore.fromCwd();
    const gh = new GitHubClient();
    const result = await gh.syncStore(store, {
      forceRefresh: true,
      applyMergeSync: opts.autoMerge,
    });
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    console.log(`Synced ${Object.keys(result.prs).length} linked PR(s).`);
    if (result.autoTransitioned.length > 0) {
      console.log('Auto-moved to Done:');
      for (const t of result.autoTransitioned) {
        console.log(`  ✓ ${t.id} (${t.pr})`);
      }
    }
    if (result.blockedMerges.length > 0) {
      console.log('PR merged but hard-blocked from Done:');
      for (const b of result.blockedMerges) {
        console.log(`  ! ${b.id} (${b.pr}): ${b.reasons.map((r) => r.message).join('; ')}`);
      }
    }
  });

program
  .command('renumber <old-id> <new-id>')
  .description('Rename an item ID, its file, and update all parent and blocked_by references')
  .option('--file <path>', 'Target file path when resolving a duplicate-ID collision')
  .option('--json', 'Output JSON')
  .action(
    async (
      oldId: string,
      newId: string,
      opts: { file?: string; json?: boolean }
    ) => {
      const store = await ReqDriveStore.fromCwd();
      const result = await store.renumberItem(oldId, newId, {
        filePath: opts.file,
      });
      if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }
      console.log(`Renumbered ${result.oldId} -> ${result.newId}`);
      console.log(`  File: ${result.oldFilePath} -> ${result.newFilePath}`);
      if (result.skippedReferenceRewrite) {
        console.log(
          `  Note: Other item(s) still share ${result.oldId}; review parent/blocked_by references manually.`
        );
      } else if (result.updatedReferences.length > 0) {
        console.log(`  Updated references in: ${result.updatedReferences.join(', ')}`);
      }
      printSyncResult(result.sync);
    }
  );

program
  .command('validate')
  .description('Validate all requirement files for schema, parent, and dependency issues')
  .option('--json', 'Output JSON')
  .action(async (opts: { json?: boolean }) => {
    const store = await ReqDriveStore.fromCwd();
    const issues = await store.validate();
    if (opts.json) {
      console.log(JSON.stringify(issues, null, 2));
    } else if (issues.length === 0) {
      console.log('All requirement files are valid.');
    } else {
      for (const issue of issues) {
        const tag = issue.level === 'error' ? 'ERROR' : 'WARN ';
        console.log(`[${tag}] ${issue.itemId ?? ''} ${issue.message}`);
      }
    }
    if (issues.some((i) => i.level === 'error')) {
      process.exit(1);
    }
  });

function printItemLine(item: ComputedItem) {
  const criteria =
    item.acceptance_criteria.length > 0
      ? ` [${item.checked_criteria_count}/${item.acceptance_criteria.length}]`
      : '';
  const blocked =
    item.unresolved_blockers.length > 0
      ? ` BLOCKED(${item.unresolved_blockers.join(',')})`
      : '';
  const parent = item.parent ? ` (${item.parent})` : '';
  const assignee = item.assignee ? ` @${item.assignee}` : '';
  console.log(
    `${item.id.padEnd(16)} ${item.effective_state.padEnd(11)} ${item.title}${parent}${assignee}${criteria}${blocked}`
  );
}

function printSyncResult(sync?: MutationSyncResult) {
  if (!sync || sync.mode === 'local') return;
  if (sync.noChanges) {
    console.log(`Sync (${sync.mode}): no file changes to commit.`);
    return;
  }
  if (sync.prUrl) {
    const autoMergeNote =
      sync.mode === 'pr-auto-merge'
        ? sync.autoMergeEnabled
          ? ' (auto-merge enabled)'
          : ` (auto-merge not enabled: ${sync.autoMergeWarning ?? 'unknown reason'})`
        : '';
    console.log(`PR: ${sync.prUrl}${autoMergeNote}`);
  } else if (sync.mode === 'direct-push' && sync.commitSha) {
    console.log(`Pushed to ${sync.defaultBranch} (${sync.commitSha.slice(0, 7)})`);
  }
}

function openBrowser(url: string) {
  const cmd =
    process.platform === 'darwin'
      ? `open "${url}"`
      : process.platform === 'win32'
        ? `start "" "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

program.parseAsync(process.argv).catch((err) => {
  if (err instanceof SyncConflictError) {
    console.error(`SYNC CONFLICT (${err.defaultBranch}): ${err.message}`);
    process.exit(3);
  }
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
