---
id: SUB-1-3-1
type: subtask
title: Make columns scrollable
parent: FEAT-1-3
state: Done
order: 10
assignee: kristianekman
created_at: 2026-12-12T08:22:59.092Z
updated_at: 2026-12-12T08:30:12.640Z
---

## Description
Allow individual Kanban board columns to scroll vertically when they contain many items so column headers remain visible and long columns do not stretch the entire page.

## Acceptance Criteria
- [x] Each Kanban column scrolls vertically within the viewport height when its cards overflow
- [x] Column headers stay visible while scrolling through cards in a column
- [x] Drag-and-drop across columns continues to work smoothly with scrollable columns

## Verification Log
### 2026-12-12 08:30 UTC — kristianekman
Constrained the Kanban board viewport layout in web/src/App.tsx (xl:h-dvh xl:overflow-hidden) and web/src/components/KanbanBoard.tsx (max-h-[70dvh] below xl, xl:h-full, shrink-0 column headers, min-h-0 flex-1 scrollable card lists), and added .kanban-column-scroll styling with overscroll-behavior: contain, scrollbar-gutter: stable, and theme-aware scrollbar-color/scrollbar-width with WebKit fallback in web/src/index.css. Verified with npm run typecheck, npm test (31/31 passing), and npm run build.
