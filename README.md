# ReqDrive

A lightweight, git-native requirements manager for solo developers collaborating with AI coding agents.

Requirements live inside each repository as plain Markdown files with YAML frontmatter (`requirements/epics/`, `requirements/features/`, `requirements/subtasks/`). ReqDrive provides a **CLI**, an **MCP server**, **live GitHub PR integration**, **hard-block verification guardrails**, and a **local web UI**.

## Quick Start

Inside any git repository:

```bash
reqdrive init --with-agent-guide
reqdrive ui
```

## Hierarchy & States

- **Hierarchy**: `Epic` → `Feature` → `Subtask`
- **States** (shared across all levels): `Preparing`, `Todo`, `Developing`, `Done`
- **Hybrid Rollup**: Epics and Features automatically derive their state from children, while allowing manual overrides (`reqdrive reset-override <ID>` resets back to automatic rollup).
- **Hard Blocks**:
  - Moving a subtask to `Developing` or `Done` is hard-blocked while any `blocked_by` item is not `Done`.
  - Moving a subtask to `Done` is hard-blocked while any Acceptance Criterion checkbox is unchecked (including during GitHub PR-merge sync).
  - An audited escape hatch (`--force --reason "..."`) records the bypass in the Verification Log.

## CLI Reference

```bash
reqdrive init [--with-agent-guide]
reqdrive ui [--port 4321] [--no-open]
reqdrive list [--type epic|feature|subtask] [--state ...] [--parent ...] [--ready] [--json]
reqdrive show <ID> [--json]
reqdrive create <epic|feature|subtask> --title "..." [--parent ID] [--criteria "..."] [--json]
reqdrive update <ID> [--title ...] [--description ...] [--blocked-by IDs...] [--json]
reqdrive move <ID> <Preparing|Todo|Developing|Done> [--force --reason "..."] [--json]
reqdrive check <ID> <0-based-index> [--uncheck] [--json]
reqdrive add-criterion <ID> "Testable criterion" [--json]
reqdrive verify <ID> --note "Test evidence" [--pr "PR #42"] [--by ai-agent] [--json]
reqdrive link-pr <ID> https://github.com/owner/repo/pull/42 [--json]
reqdrive sync [--no-auto-merge] [--json]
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
