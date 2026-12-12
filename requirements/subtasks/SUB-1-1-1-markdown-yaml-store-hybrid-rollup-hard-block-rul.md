---
id: SUB-1-1-1
type: subtask
title: Markdown/YAML store, hybrid rollup & hard-block rules
parent: FEAT-1-1
state: Done
order: 10
created_at: 2026-12-12T01:54:37.587Z
updated_at: 2026-12-12T04:48:12.748Z
---

## Description
Core domain model, Markdown/YAML frontmatter parser/serializer, file-backed ReqDriveStore, hybrid parent state rollup with override support, hard-block transition guardrails, and Vitest unit tests (src/core/, tests/).

## Acceptance Criteria
- [x] Markdown files with YAML frontmatter are parsed and serialized for epics, features, and subtasks
- [x] Hybrid state rollup derives parent effective state from children while supporting manual overrides and reset
- [x] Hard-block rules prevent transitioning to Developing/Done with unresolved blockers or to Done with unchecked acceptance criteria, with audited force-override logging
- [x] Core parser, rules, and store unit tests pass (npm test)

## Verification Log
### 2026-12-12 01:54 UTC — ai-agent
Verified src/core/ (parser, rules, store, types) and passed npm test (3 files, 8 tests) + npm run typecheck.
