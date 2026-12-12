---
id: SUB-1-2-4
type: subtask
title: GitHub Actions CI validation & UI pending-PR indicators
parent: FEAT-1-2
state: Todo
order: 40
assignee: kristianekman
blocked_by:
  - SUB-1-2-1
  - SUB-1-2-3
created_at: 2026-12-12T04:00:31.577Z
updated_at: 2026-12-12T05:23:36.875Z
---

## Description
Provide a GitHub Actions workflow template (and init flag) that runs reqdrive validate on PRs touching requirements/, surface open claim/mutation PRs and authors on subtasks in the Web UI, and document multi-developer workflows.

## Acceptance Criteria
- [ ] reqdrive init --with-ci (or workflow template) scaffolds a GitHub Actions workflow running reqdrive validate on PRs
- [ ] Web UI displays active/pending PR badges and PR authors on subtasks
- [ ] README.md and REQDRIVE.md document multi-developer setup, sync modes, and conflict resolution

## Verification Log
