import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  HardBlockError,
  ITEM_STATES,
  ITEM_TYPES,
  ReqDriveStore,
  SyncConflictError,
} from '../core/index.js';
import { GitHubClient } from '../github/client.js';

export async function startMcpServer(store: ReqDriveStore): Promise<void> {
  const gh = new GitHubClient();
  const server = new McpServer({
    name: 'reqdrive',
    version: '0.1.0',
  });

  server.tool(
    'list_items',
    'List epics, features, and subtasks in the repository with optional filters.',
    {
      type: z.enum(ITEM_TYPES).optional().describe('Filter by item type'),
      state: z.enum(ITEM_STATES).optional().describe('Filter by effective state'),
      parent: z.string().optional().describe('Filter by parent ID'),
      assignee: z.string().optional().describe('Filter by assignee'),
      unassigned: z.boolean().optional().describe('Show only unassigned items'),
    },
    async ({ type, state, parent, assignee, unassigned }) => {
      const items = await store.listItems({
        type,
        state,
        parent,
        assignee,
        unassigned,
      });
      return okJson(items);
    }
  );

  server.tool(
    'get_item',
    'Get full details of a specific epic, feature, or subtask by ID.',
    {
      id: z.string().describe('Item ID, e.g. EPIC-1, FEAT-1-1, SUB-1-1-1'),
    },
    async ({ id }) => {
      const item = await store.getItem(id);
      if (!item) return errText(`Item ${id} not found`);
      return okJson(item);
    }
  );

  server.tool(
    'get_ready_subtasks',
    'Return all subtasks currently in Todo with no unresolved blocked_by dependencies, optionally filtered by assignee or unassigned.',
    {
      assignee: z.string().optional().describe('Filter ready subtasks by assignee'),
      unassigned: z
        .boolean()
        .optional()
        .describe('Show only unassigned ready subtasks'),
    },
    async ({ assignee, unassigned }) => {
      const ready = await store.getReadySubtasks({ assignee, unassigned });
      return okJson(ready);
    }
  );

  server.tool(
    'create_item',
    'Create a new epic, feature, or subtask Markdown file.',
    {
      type: z.enum(ITEM_TYPES),
      title: z.string().min(1),
      parent: z.string().optional().describe('Parent ID (epic for feature, feature for subtask)'),
      description: z.string().optional(),
      state: z.enum(ITEM_STATES).optional(),
      order: z.number().optional(),
      assignee: z.string().optional().describe('Assignee / owner'),
      branch: z.string().optional().describe('Associated git branch'),
      blocked_by: z.array(z.string()).optional(),
      acceptance_criteria: z.array(z.string()).optional(),
    },
    async (args) => {
      try {
        const created = await store.createItem(args);
        return okJson(created);
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'update_item',
    'Update metadata, description, dependencies, or acceptance criteria of an item.',
    {
      id: z.string(),
      title: z.string().optional(),
      parent: z.string().nullable().optional(),
      description: z.string().optional(),
      order: z.number().optional(),
      assignee: z.string().nullable().optional().describe('Assignee name or null to unassign'),
      branch: z.string().nullable().optional().describe('Git branch name or null to clear'),
      blocked_by: z.array(z.string()).optional(),
      prs: z.array(z.string()).optional(),
    },
    async ({ id, ...patch }) => {
      try {
        const updated = await store.updateItem(id, patch);
        return okJson(updated);
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'assign_item',
    'Assign an owner to an item, or pass null to unassign.',
    {
      id: z.string(),
      assignee: z.string().nullable().describe('Assignee name, or null to unassign'),
      branch: z.string().nullable().optional().describe('Optional associated git branch'),
    },
    async ({ id, assignee, branch }) => {
      try {
        const updated = await store.assignItem(id, assignee, branch);
        return okJson(updated);
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'transition_state',
    'Transition an item to Preparing, Todo, Developing, or Done. Enforces hard blocks for unresolved blocked_by items and unchecked acceptance criteria.',
    {
      id: z.string(),
      state: z.enum(ITEM_STATES),
      force: z.boolean().optional().describe('Bypass hard block (requires reason)'),
      reason: z.string().optional().describe('Audit reason when force=true'),
      author: z
        .string()
        .optional()
        .describe('Author or agent name (defaults to git config user.name)'),
    },
    async ({ id, state, force, reason, author }) => {
      try {
        const moved = await store.moveState(id, state, {
          force,
          reason,
          author,
        });
        return okJson(moved);
      } catch (err) {
        if (err instanceof HardBlockError) {
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify(
                  {
                    error: 'HARD_BLOCK',
                    itemId: err.itemId,
                    targetState: err.targetState,
                    reasons: err.reasons,
                  },
                  null,
                  2
                ),
              },
            ],
          };
        }
        return errText(err);
      }
    }
  );

  server.tool(
    'reset_parent_override',
    'Reset a manually overridden epic or feature back to automatic child-state rollup.',
    {
      id: z.string(),
    },
    async ({ id }) => {
      try {
        const updated = await store.resetParentOverride(id);
        return okJson(updated);
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'toggle_criterion',
    'Check or uncheck an acceptance criterion by 0-based index.',
    {
      id: z.string(),
      index: z.number().int().min(0),
      checked: z.boolean(),
    },
    async ({ id, index, checked }) => {
      try {
        const updated = await store.toggleCriterion(id, index, checked);
        return okJson(updated);
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'add_criterion',
    'Add a new acceptance criterion to an item.',
    {
      id: z.string(),
      text: z.string().min(1),
    },
    async ({ id, text }) => {
      try {
        const updated = await store.addCriterion(id, text);
        return okJson(updated);
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'add_verification_entry',
    'Append verification evidence (test results, PR review notes, etc.) to an item.',
    {
      id: z.string(),
      note: z.string().min(1),
      author: z
        .string()
        .optional()
        .describe('Author or agent name (defaults to git config user.name)'),
      pr: z.string().optional(),
    },
    async ({ id, note, author, pr }) => {
      try {
        const updated = await store.addVerificationEntry(id, {
          author,
          pr,
          body: note,
        });
        return okJson(updated);
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'link_pr',
    'Link a GitHub Pull Request URL to an item.',
    {
      id: z.string(),
      pr_url: z.string().url(),
    },
    async ({ id, pr_url }) => {
      try {
        const updated = await store.linkPr(id, pr_url);
        return okJson(updated);
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'sync_github',
    'Fetch live GitHub PR status via gh CLI and auto-transition eligible merged subtasks (respecting hard blocks).',
    {
      apply_merge_sync: z.boolean().optional().default(true),
    },
    async ({ apply_merge_sync }) => {
      try {
        const result = await gh.syncStore(store, {
          forceRefresh: true,
          applyMergeSync: apply_merge_sync,
        });
        return okJson(result);
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'renumber_item',
    'Renumber an item to a new ID, renaming its file and updating parent and blocked_by references.',
    {
      old_id: z.string().min(1),
      new_id: z.string().min(1),
      file_path: z
        .string()
        .optional()
        .describe('Specific file path when disambiguating a duplicate-ID collision'),
    },
    async ({ old_id, new_id, file_path }) => {
      try {
        const result = await store.renumberItem(old_id, new_id, {
          filePath: file_path,
        });
        return okJson(result);
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'validate_requirements',
    'Validate all requirement files for schema, parent, and dependency cycle issues.',
    {},
    async () => {
      const issues = await store.validate();
      return okJson({ valid: !issues.some((i) => i.level === 'error'), issues });
    }
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

function okJson(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errText(err: unknown) {
  if (err instanceof SyncConflictError) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              error: 'SYNC_CONFLICT',
              defaultBranch: err.defaultBranch,
              conflictingFiles: err.conflictingFiles,
              message: err.message,
            },
            null,
            2
          ),
        },
      ],
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: message }],
  };
}
