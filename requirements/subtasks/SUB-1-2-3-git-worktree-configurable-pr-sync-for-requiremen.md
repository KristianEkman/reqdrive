---
id: SUB-1-2-3
type: subtask
title: Git worktree & configurable PR sync for requirement mutations
parent: FEAT-1-2
state: Done
order: 30
assignee: kristianekman
branch: multi-developer
blocked_by:
  - SUB-1-2-2
created_at: 2026-12-12T04:00:31.423Z
updated_at: 2026-12-12T05:09:37.188Z
---

## Description
Add configurable defaultBranch and syncMode (local, direct-push, pr-auto-merge, pr-review) in .reqdrive.json. Execute non-local requirement mutations inside a temporary git worktree (pull default branch, edit item, commit, push branch/PR, clean up worktree) without disturbing the developer's active branch or dirty working tree.

## Acceptance Criteria
- [x] .reqdrive.json supports defaultBranch and syncMode (local, direct-push, pr-auto-merge, pr-review)
- [x] Requirement mutations in non-local modes execute in a temporary git worktree without modifying the user's active branch or dirty working tree
- [x] pr-auto-merge and pr-review modes push a branch and open a PR returning immediately with the PR URL while detecting conflicts against the latest default branch
- [x] local mode preserves existing instant local file edits for solo developers

## Verification Log
### 2026-12-12 05:09 UTC — kristianekman
Implemented defaultBranch and syncMode (local, direct-push, pr-auto-merge, pr-review) in .reqdrive.json, isolated temporary git worktree execution with merge-tree and semantic conflict detection in src/core/sync.ts, CLI/MCP/server sync result and conflict handling, and 10 integration tests in tests/sync.test.ts. Verified with npm run typecheck, npm test (26/26 passing), and npm run build.
