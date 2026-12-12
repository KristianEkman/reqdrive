---
id: SUB-1-2-5
type: subtask
title: Quick "Assign me" button on subtasks
parent: FEAT-1-2
state: Preparing
order: 50
created_at: 2026-12-12T05:10:15.251Z
updated_at: 2026-12-12T05:10:15.251Z
---

## Description
Add a one-click "Assign me" button directly on subtasks in the Web UI (TreeView and KanbanBoard) so developers can claim a subtask immediately as the current git user without opening the detail drawer and manually saving.

## Acceptance Criteria
- [ ] Subtasks not currently assigned to currentUser display a quick "Assign me" button in TreeView and KanbanBoard when currentUser is resolved
- [ ] Clicking "Assign me" immediately persists the current git user as the subtask assignee via the API and refreshes the UI with confirmation feedback
- [ ] Clicking "Assign me" stops event propagation so it does not open the detail drawer, and the button hides once assigned to currentUser

## Verification Log
