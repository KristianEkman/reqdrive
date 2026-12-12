---
id: SUB-1-2-5
type: subtask
title: Quick "Assign me" button on subtasks
parent: FEAT-1-2
state: Done
order: 50
assignee: kristianekman
branch: multi-developer
created_at: 2026-12-12T05:10:15.251Z
updated_at: 2026-12-12T05:18:15.903Z
---

## Description
Add a one-click "Assign me" button directly on subtasks in the Web UI (TreeView and KanbanBoard) so developers can claim a subtask immediately as the current git user without opening the detail drawer and manually saving.

## Acceptance Criteria
- [x] Subtasks not currently assigned to currentUser display a quick "Assign me" button in TreeView and KanbanBoard when currentUser is resolved
- [x] Clicking "Assign me" immediately persists the current git user as the subtask assignee via the API and refreshes the UI with confirmation feedback
- [x] Clicking "Assign me" stops event propagation so it does not open the detail drawer, and the button hides once assigned to currentUser

## Verification Log
### 2026-12-12 05:18 UTC — kristianekman
Added reusable AssignMeButton in Badges.tsx and wired quick one-click subtask self-assignment in App.tsx, TreeView.tsx, and KanbanBoard.tsx with event propagation stopping, pending state, accessible naming, and toast confirmation. Verified with npm run typecheck, npm test (26/26 passing), and npm run build.
