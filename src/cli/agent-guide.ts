export const AGENT_GUIDE_CONTENT = `# ReqDrive AI Workflow Guide

This repository uses **ReqDrive** (\`requirements/\`) to manage requirements as **Epics → Features → Subtasks**.

## Core Concepts
- **Hierarchy**: \`Epic\` → \`Feature\` → \`Subtask\`
- **Subtask**: A single, testable piece of functionality with explicit Acceptance Criteria.
- **States**: \`Preparing\` → \`Todo\` → \`Developing\` → \`Done\`
- **Hard Blocks**:
  - A subtask **cannot** move to \`Developing\` or \`Done\` while any \`blocked_by\` item is not \`Done\`.
  - A subtask **cannot** move to \`Done\` while any Acceptance Criterion checkbox is unchecked.

## Recommended AI Workflow

### 1. Breaking Down Work
1. Inspect existing epics/features via MCP (\`list_items\`) or CLI (\`reqdrive list --json\`).
2. Create Features under an Epic, then break each Feature into small, independently testable Subtasks.
3. Every Subtask MUST include concrete, testable Acceptance Criteria.
4. Set \`blocked_by\` links between subtasks when strict ordering is required.

### 2. Implementing a Subtask
1. Find the next unblocked \`Todo\` subtask via \`get_ready_subtasks\` (or \`reqdrive list --ready --json\`).
2. Transition the subtask to \`Developing\` (\`transition_state\` or \`reqdrive move SUB-XXX Developing\`).
3. Implement the change and open a GitHub PR, then link it (\`link_pr\` or \`reqdrive link-pr SUB-XXX <PR_URL>\`).

### 3. Verifying & Completing a Subtask
1. Run all relevant automated tests and verify every Acceptance Criterion.
2. Append your verification evidence (commands run, test results, PR checks) using \`add_verification_entry\` (or \`reqdrive verify SUB-XXX --note "..." --pr "PR #N"\`).
3. Check off each verified criterion using \`toggle_criterion\` (or \`reqdrive check SUB-XXX <index>\`).
4. Transition the subtask to \`Done\` (\`transition_state\` or \`reqdrive move SUB-XXX Done\`).
`;
