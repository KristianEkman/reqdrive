---
id: SUB-1-2-2
type: subtask
title: Assignee ownership, git author defaults & filtering
parent: FEAT-1-2
state: Todo
order: 20
created_at: 2026-12-12T04:00:31.268Z
updated_at: 2026-12-12T04:48:13.661Z
---

## Description
Add optional assignee and branch fields to FrontmatterSchema, resolve default verification/force-override author from git config user.name, and support assigning and filtering by assignee across CLI, MCP, and Web UI.

## Acceptance Criteria
- [ ] FrontmatterSchema supports optional assignee and branch fields persisted in YAML frontmatter
- [ ] CLI (reqdrive assign, reqdrive list --assignee/--unassigned), MCP (get_ready_subtasks), and Web UI display and filter by assignee
- [ ] Verification log and --force override entries default author from git config user.name when not explicitly provided
- [ ] Unit tests verify assignee persistence, filtering, and author resolution

## Verification Log
