---
id: SUB-1-3-2
type: subtask
title: "Change color of: Hard blocks done"
parent: FEAT-1-3
state: Done
order: 20
assignee: kristianekman
created_at: 2026-12-12T08:28:18.135Z
updated_at: 2026-12-12T08:35:15.107Z
---

## Description

Update the 'Hard-blocks Done' indicator in the DetailDrawer Acceptance Criteria header to use a more subtle/neutral color instead of amber warning styling, and remove the ShieldAlert warning icon.

## Acceptance Criteria

- [x] The 'Hard-blocks Done' indicator in DetailDrawer uses a non-warning color (e.g., muted/secondary text) in both light and dark modes
- [x] The ShieldAlert warning icon is removed from the 'Hard-blocks Done' indicator

## Verification Log

### 2026-12-12 08:35 UTC — kristianekman

Updated the 'Hard-blocks Done' indicator in web/src/components/DetailDrawer.tsx to use neutral text-[var(--text-secondary)] styling in light and dark modes and removed the ShieldAlert warning icon and unused import. Verified with npm run typecheck, npm test (31/31 passing), and npm run build.
