---
id: SUB-1-1-2
type: subtask
title: CLI for requirement management & agent guide
parent: FEAT-1-1
state: Done
order: 20
created_at: 2026-12-12T01:54:37.736Z
updated_at: 2026-12-12T04:48:12.898Z
---

## Description
Commander-based CLI exposing init, list, show, create, update, delete, move, reset-override, check, add-criterion, verify, link-pr, sync, validate, ui, and mcp commands plus REQDRIVE.md agent guide generation (src/cli/).

## Acceptance Criteria
- [x] reqdrive init scaffolds requirements/ with .reqdrive.json and optional REQDRIVE.md AI workflow guide
- [x] CRUD, state transitions, acceptance criteria, verification logging, PR linking, and validation commands support --json output
- [x] reqdrive list supports filtering by type, state, parent, and --ready unblocked Todo subtasks

## Verification Log
### 2026-12-12 01:54 UTC — ai-agent
Verified src/cli/ commands (init, list, show, create, update, delete, move, check, verify, link-pr, sync, validate, ui, mcp) and npm run typecheck.
