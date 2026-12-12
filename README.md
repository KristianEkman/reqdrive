# ReqDrive

A lightweight, git-native requirements manager for solo developers and teams collaborating with AI coding agents.

Requirements live inside each repository as plain Markdown files with YAML frontmatter (`requirements/epics/`, `requirements/features/`, `requirements/subtasks/`). ReqDrive provides a **CLI**, an **MCP server**, **live GitHub PR integration**, **hard-block verification guardrails**, **multi-developer worktree/PR sync**, and a **local web UI**.

## Quick Start

Inside any git repository:

```bash
reqdrive init --with-agent-guide --with-ci
reqdrive ui
```

## Hierarchy & States

- **Hierarchy**: `Epic` → `Feature` → `Subtask` with parent-scoped hierarchical IDs (`EPIC-1`, `FEAT-1-2`, `SUB-1-2-4`) to minimize ID collisions across branches.
- **States** (shared across all levels): `Preparing`, `Todo`, `Developing`, `Done`
- **Hybrid Rollup**: Epics and Features automatically derive their state from children, while allowing manual overrides (`reqdrive reset-override <ID>` resets back to automatic rollup).
- **Hard Blocks**:
  - Moving a subtask to `Developing` or `Done` is hard-blocked while any `blocked_by` item is not `Done`.
  - Moving a subtask to `Done` is hard-blocked while any Acceptance Criterion checkbox is unchecked (including during GitHub PR-merge sync).
  - An audited escape hatch (`--force --reason "..."`) records the bypass in the Verification Log (author defaults to `git config user.name`).

## Multi-Developer Setup

ReqDrive supports both solo local workflows and multi-developer teams via `requirements/.reqdrive.json` and GitHub Actions CI validation.

### 1. Initialize with CI & Sync Mode

```bash
reqdrive init --with-agent-guide --with-ci --default-branch main --sync-mode pr-auto-merge
```

- `--with-ci` scaffolds `.github/workflows/reqdrive-validate.yml`, which runs `reqdrive validate` on every pull request touching `requirements/**` to catch schema errors, broken parent/blocker references, and duplicate IDs before merge.
- `--default-branch` sets the shared integration branch (defaults to `main`).
- `--sync-mode` controls how requirement mutations (`create`, `update`, `assign`, `move`, `check`, `verify`, `link-pr`, `delete`, `renumber`) are persisted and shared.

Example `requirements/.reqdrive.json`:

```json
{
  "requirementsDir": "requirements",
  "autoSyncOnMerge": true,
  "defaultBranch": "main",
  "syncMode": "pr-auto-merge"
}
```

### 2. Sync Modes

| Mode | Behavior | Best For |
| --- | --- | --- |
| `local` *(default)* | Edits files directly in your local working tree with zero git operations. | Solo developers and offline work |
| `direct-push` | Fetches `defaultBranch`, applies the mutation in a temporary `git worktree`, commits, and pushes directly to `defaultBranch` without touching your active branch or dirty working tree. | Small trusted teams without branch protection on `requirements/` |
| `pr-auto-merge` | Applies the mutation in a temporary `git worktree`, pushes a `reqdrive/<action>-<id>-...` branch, opens a PR via `gh`, enables auto-merge (`--auto --squash`), and returns immediately with the PR URL. | Teams with protected `main` and CI checks |
| `pr-review` | Same as `pr-auto-merge`, but opens a PR for manual review without enabling auto-merge. | Teams requiring human approval on requirement changes |

All non-local sync modes run inside an isolated temporary `git worktree` and clean it up automatically—your active feature branch and uncommitted code changes are never disturbed.

### 3. Ownership, Claiming & Pending PR Indicators

- Assign subtasks via CLI (`reqdrive assign SUB-1-2-4 --me`), MCP (`assign_item`), or the one-click **Assign me** button in the Web UI (TreeView and KanbanBoard).
- Filter ready work by owner (`reqdrive list --ready --unassigned` or `--assignee <name>`).
- In `pr-auto-merge` and `pr-review` modes, the Web UI surfaces open claim/mutation PRs (`Claim PR #N by @author` / `Pending PR #N by @author`) and linked PR authors directly on subtasks so teammates can see active claims before PRs merge. Click **Sync GitHub** in the UI to refresh live PR and check statuses.

### 4. Conflict Resolution

ReqDrive detects and prevents multi-developer conflicts at three layers:

1. **Semantic assignee claim conflicts**: Before applying a mutation in non-local sync modes, ReqDrive checks the latest `defaultBranch`. If another developer already claimed the subtask, it aborts with a `SyncConflictError` instead of overwriting their assignment.
2. **Merge-tree conflicts**: After committing in the temporary worktree, ReqDrive re-fetches `defaultBranch` and runs `git merge-tree --write-tree` against the latest commit. If another change touched the same file concurrently, it aborts cleanly and reports the conflicting file(s) so you can pull and retry.
3. **Duplicate IDs across branches**: If two developers create items with the same ID on separate branches, `reqdrive validate` (and the GitHub Actions CI workflow) flags the duplicate. Resolve it cleanly with:

```bash
reqdrive renumber SUB-1-2-5 SUB-1-2-6
```

`renumber` renames the item's ID and filename and updates all `parent` and `blocked_by` references automatically.

## CLI Reference

```bash
reqdrive init [--with-agent-guide] [--with-ci] [--default-branch main] [--sync-mode local|direct-push|pr-auto-merge|pr-review]
reqdrive ui [--port 4321] [--no-open]
reqdrive list [--type epic|feature|subtask] [--state ...] [--parent ...] [--assignee NAME | --unassigned] [--ready] [--json]
reqdrive show <ID> [--json]
reqdrive create <epic|feature|subtask> --title "..." [--parent ID] [--assignee NAME] [--branch NAME] [--criteria "..."] [--json]
reqdrive update <ID> [--title ...] [--description ...] [--assignee NAME] [--branch NAME] [--blocked-by IDs...] [--json]
reqdrive assign <ID> [assignee] [--me | --clear] [--json]
reqdrive delete <ID> [--json]
reqdrive move <ID> <Preparing|Todo|Developing|Done> [--force --reason "..."] [--json]
reqdrive reset-override <ID> [--json]
reqdrive check <ID> <0-based-index> [--uncheck] [--json]
reqdrive add-criterion <ID> "Testable criterion" [--json]
reqdrive verify <ID> --note "Test evidence" [--pr "PR #42"] [--by author] [--json]
reqdrive link-pr <ID> https://github.com/owner/repo/pull/42 [--json]
reqdrive sync [--no-auto-merge] [--json]
reqdrive renumber <OLD_ID> <NEW_ID> [--json]
reqdrive validate [--json]
reqdrive mcp
```

## MCP Server Setup (AI Coding Agents)

Point your coding agent's MCP configuration at `reqdrive mcp` (run with the target repository as working directory):

```json
{
  "mcpServers": {
    "reqdrive": {
      "command": "reqdrive",
      "args": ["mcp"]
    }
  }
}
```
