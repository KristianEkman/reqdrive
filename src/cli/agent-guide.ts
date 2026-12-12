export const AGENT_GUIDE_CONTENT = `# ReqDrive AI Workflow Guide

This repository uses **ReqDrive** (\`requirements/\`) to manage requirements as **Epics → Features → Subtasks**.

## Core Concepts
- **Hierarchy & IDs**: \`Epic\` (\`EPIC-1\`) → \`Feature\` (\`FEAT-1-2\`) → \`Subtask\` (\`SUB-1-2-3\`). Parent-scoped IDs reduce collisions across parallel branches.
- **Subtask**: A single, testable piece of functionality with explicit Acceptance Criteria.
- **States**: \`Preparing\` → \`Todo\` → \`Developing\` → \`Done\`
- **Ownership**: Subtasks support optional \`assignee\` and \`branch\` metadata. Author fields default to \`git config user.name\`.
- **Hard Blocks**:
  - A subtask **cannot** move to \`Developing\` or \`Done\` while any \`blocked_by\` item is not \`Done\`.
  - A subtask **cannot** move to \`Done\` while any Acceptance Criterion checkbox is unchecked.

## Multi-Developer Setup & Sync Modes
Check \`requirements/.reqdrive.json\` for the repository's \`defaultBranch\` and \`syncMode\`:
- \`local\` *(default)*: Mutations write directly to local files in \`requirements/\`.
- \`direct-push\`: Mutations run inside an isolated temporary \`git worktree\`, commit, and push to \`defaultBranch\` without disturbing your active branch or dirty working tree.
- \`pr-auto-merge\`: Mutations run in a temporary \`git worktree\`, push a \`reqdrive/<action>-<id>-...\` branch, open a GitHub PR with auto-merge enabled, and return immediately with the PR URL.
- \`pr-review\`: Same as \`pr-auto-merge\`, but opens a PR for human review without auto-merge.

Use \`reqdrive init --with-ci\` to scaffold \`.github/workflows/reqdrive-validate.yml\`, which runs \`reqdrive validate\` on PRs touching \`requirements/**\`.

## Recommended AI Workflow

### 1. Breaking Down Work
1. Inspect existing epics/features via MCP (\`list_items\`) or CLI (\`reqdrive list --json\`).
2. Create Features under an Epic, then break each Feature into small, independently testable Subtasks.
3. Every Subtask MUST include concrete, testable Acceptance Criteria.
4. Set \`blocked_by\` links between subtasks when strict ordering is required.

### 2. Claiming & Implementing a Subtask
1. Find the next unassigned, unblocked \`Todo\` subtask via \`get_ready_subtasks\` (with \`unassigned: true\`) or \`reqdrive list --ready --unassigned --json\`.
2. Claim the subtask via \`assign_item\` (or \`reqdrive assign SUB-XXX --me\`) and record the working branch if applicable.
3. Transition the subtask to \`Developing\` (\`transition_state\` or \`reqdrive move SUB-XXX Developing\`).
4. Implement the change and open a GitHub PR, then link it (\`link_pr\` or \`reqdrive link-pr SUB-XXX <PR_URL>\`).

### 3. Verifying & Completing a Subtask
1. Run all relevant automated tests and verify every Acceptance Criterion.
2. Append your verification evidence (commands run, test results, PR checks) using \`add_verification_entry\` (or \`reqdrive verify SUB-XXX --note "..." --pr "PR #N"\`).
3. Check off each verified criterion using \`toggle_criterion\` (or \`reqdrive check SUB-XXX <index>\`).
4. Transition the subtask to \`Done\` (\`transition_state\` or \`reqdrive move SUB-XXX Done\`).

## Conflict Resolution
- **Assignee / Merge Conflicts (\`SyncConflictError\`)**: In non-local sync modes, ReqDrive checks the latest \`defaultBranch\` for concurrent assignee claims and merge conflicts. If a conflict is reported, pull/inspect the latest state, pick another unassigned subtask if already claimed, or retry the mutation.
- **Duplicate IDs**: Run \`reqdrive validate\` to detect duplicate IDs or broken references across branches. Resolve duplicate IDs with \`reqdrive renumber <OLD_ID> <NEW_ID>\`, which renames the file and updates all \`parent\` and \`blocked_by\` references.
`;
