---
id: SUB-1-2-4
type: subtask
title: GitHub Actions CI validation & UI pending-PR indicators
parent: FEAT-1-2
state: Done
order: 40
assignee: kristianekman
branch: multi-developer
blocked_by:
  - SUB-1-2-1
  - SUB-1-2-3
created_at: 2026-12-12T04:00:31.577Z
updated_at: 2026-12-12T08:14:26.854Z
---

## Description
Provide a GitHub Actions workflow template (and init flag) that runs reqdrive validate on PRs touching requirements/, surface open claim/mutation PRs and authors on subtasks in the Web UI, and document multi-developer workflows.

## Acceptance Criteria
- [x] reqdrive init --with-ci (or workflow template) scaffolds a GitHub Actions workflow running reqdrive validate on PRs
- [x] Web UI displays active/pending PR badges and PR authors on subtasks
- [x] README.md and REQDRIVE.md document multi-developer setup, sync modes, and conflict resolution

## Verification Log
### 2026-12-12 08:14 UTC — kristianekman
Added GitHub Actions validation workflow template and reqdrive init --with-ci flag (src/cli/ci-workflow.ts), PR author and open/pending claim PR discovery in GitHubClient and /api/state, PendingPrBadge and PR author rendering across TreeView/KanbanBoard/DetailDrawer, multi-developer documentation in README.md and REQDRIVE.md, and 5 unit tests in tests/github-ci.test.ts. Verified with npm run typecheck, npm test (31/31 passing), npm run build, and reqdrive validate.
