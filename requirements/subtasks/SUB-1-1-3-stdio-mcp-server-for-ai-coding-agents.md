---
id: SUB-1-1-3
type: subtask
title: Stdio MCP server for AI coding agents
parent: FEAT-1-1
state: Done
order: 30
created_at: 2026-12-12T01:54:37.888Z
updated_at: 2026-12-12T04:48:13.045Z
---

## Description
Model Context Protocol stdio server exposing ReqDrive operations as structured tools for AI coding agents (src/mcp/server.ts).

## Acceptance Criteria
- [x] reqdrive mcp starts a stdio MCP server exposing read, create, update, state transition, verification, and PR tools
- [x] get_ready_subtasks returns unblocked Todo subtasks for AI agents
- [x] State transitions enforce hard blocks and return structured error details on blocked moves

## Verification Log
### 2026-12-12 01:54 UTC — ai-agent
Verified src/mcp/server.ts stdio MCP server tools and hard-block error handling; npm run typecheck passed.
