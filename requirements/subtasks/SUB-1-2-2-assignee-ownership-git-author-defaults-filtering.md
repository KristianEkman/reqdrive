---
id: SUB-1-2-2
type: subtask
title: Assignee ownership, git author defaults & filtering
parent: FEAT-1-2
state: Done
order: 20
assignee: kristianekman
branch: multi-developer
created_at: 2026-12-12T04:00:31.268Z
updated_at: 2026-12-12T04:55:01.145Z
---

## Description
Add optional assignee and branch fields to FrontmatterSchema, resolve default verification/force-override author from git config user.name, and support assigning and filtering by assignee across CLI, MCP, and Web UI.

## Acceptance Criteria
- [x] FrontmatterSchema supports optional assignee and branch fields persisted in YAML frontmatter
- [x] CLI (reqdrive assign, reqdrive list --assignee/--unassigned), MCP (get_ready_subtasks), and Web UI display and filter by assignee
- [x] Verification log and --force override entries default author from git config user.name when not explicitly provided
- [x] Unit tests verify assignee persistence, filtering, and author resolution

## Verification Log
### 2026-12-12 04:55 UTC — kristianekman
Implemented assignee/branch frontmatter fields, git config user.name author defaults, CLI/MCP/Web UI display & filtering, and unit tests. Verified with npm run typecheck, npm test (16/16 passing), and npm run build.
