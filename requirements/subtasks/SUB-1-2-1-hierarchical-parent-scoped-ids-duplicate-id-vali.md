---
id: SUB-1-2-1
type: subtask
title: Hierarchical parent-scoped IDs & duplicate-ID validation
parent: FEAT-1-2
state: Done
order: 10
created_at: 2026-12-12T04:00:31.111Z
updated_at: 2026-12-12T04:48:13.515Z
---

## Description
Replace global sequential IDs with parent-scoped hierarchical IDs (EPIC-<e>, FEAT-<e>-<f>, SUB-<e>-<f>-<s>) so parallel work across different features never collides. Add duplicate-ID checks to reqdrive validate and a reqdrive renumber helper for resolving rare same-feature collisions.

## Acceptance Criteria
- [x] nextId generates EPIC-<e>, FEAT-<e>-<f>, and SUB-<e>-<f>-<s> IDs scoped to their parent
- [x] reqdrive validate reports an error when two requirement files share the same ID
- [x] reqdrive renumber <old-id> <new-id> renames the item file and updates all parent and blocked_by references
- [x] Unit tests cover hierarchical ID generation, duplicate-ID validation, and renumbering

## Verification Log
### 2026-12-12 04:38 UTC — ai-agent
Implemented parent-scoped hierarchical IDs (EPIC-<e>, FEAT-<e>-<f>, SUB-<e>-<f>-<s>) in ReqDriveStore.nextId, enhanced case-insensitive duplicate-ID detection with file paths in validateItems, and added store.renumberItem + reqdrive renumber CLI command & MCP tool. Verified with npm test (13/13 passed), npm run typecheck, and npm run build:server.
