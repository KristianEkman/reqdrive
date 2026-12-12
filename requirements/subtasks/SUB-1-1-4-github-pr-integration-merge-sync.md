---
id: SUB-1-1-4
type: subtask
title: GitHub PR integration & merge sync
parent: FEAT-1-1
state: Done
order: 40
created_at: 2026-12-12T01:54:38.038Z
updated_at: 2026-12-12T04:48:13.192Z
---

## Description
GitHub PR client and sync flow to fetch live PR status, cache metadata, and auto-transition eligible merged subtasks to Done while respecting hard-block verification checks (src/github/client.ts).

## Acceptance Criteria
- [x] GitHub PR URLs can be linked to requirement items and queried for live status
- [x] reqdrive sync auto-transitions eligible merged subtasks to Done while blocking merges with unchecked criteria or unresolved blockers

## Verification Log
### 2026-12-12 01:54 UTC — ai-agent
Verified src/github/client.ts PR status caching and sync integration with hard-block checks; npm run typecheck passed.
