---
id: SUB-1-1-5
type: subtask
title: Local web UI & live SSE server
parent: FEAT-1-1
state: Done
order: 50
created_at: 2026-12-12T01:54:38.200Z
updated_at: 2026-12-12T04:48:13.370Z
---

## Description
Express REST API with chokidar file watching + SSE live updates (src/server/app.ts) and React/Vite/Tailwind UI featuring Tree View, Kanban Board, Detail Drawer, filtering, item creation, GitHub sync, and hard-block override dialogs (web/).

## Acceptance Criteria
- [x] reqdrive ui serves the React web UI and REST API backed by ReqDriveStore
- [x] Chokidar file watcher broadcasts live updates over /api/events SSE when requirement files change on disk
- [x] UI provides Tree View, Kanban Board, Detail Drawer, filtering/search, item creation, GitHub sync, and hard-block override dialogs

## Verification Log
### 2026-12-12 01:54 UTC — ai-agent
Verified src/server/app.ts (Express + chokidar + SSE) and web/src/ (TreeView, KanbanBoard, DetailDrawer, Dialogs); server started at http://127.0.0.1:4321 and npm run typecheck passed.
