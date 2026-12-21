---
id: PROMPT-006
type: prompt
title: Post-Task System Decisions & Slim /goal Handoff
status: approved
created_at: 2026-12-20T01:04:23+07:00
updated_at: 2026-12-20T01:04:23+07:00
tags:
  - agent-harness
  - decisions
  - goal
  - handoff
links:
  - PROMPT-002
  - PROMPT-004
  - PROMPT-005
summary: Master prompt specifying system-level decisions proposed after task creation (always review, human approval on the web only) and a minimal pointer-style /goal handoff.
---
<context>
**Background.** The project is a local control plane that manages tasks and decisions for AI agents through Markdown files with metadata, a CLI, and a web UI. The workflow keeps task creation, planning, human approval of decisions on the web, and execution handoff through `/goal` separate. Explore the codebase, the protocol documents, and the skills yourself to learn the current structure.

**Current state.** After a task is created, there is no separate step to propose the system-level conventions that come up during the conversation as decisions. On the execution handoff side, the `/goal` content is too long because it copies all of the task's details and a long list of rules that the agent can read on its own through the CLI and the repo's documents.

**The real problem.** Important system conventions are easily missed after a task is settled, and a bulky `/goal` spends context from the very first turn of an execution session.

**Why now / what is at stake.** As the number of tasks and the length of specifications grow, `/goal` needs to be compact enough to keep the context clean, and every newly created decision must still pass through the single human approval gate on the web UI before any task that depends on it can start.
</context>

<task>
Update the system for two goals: (1) add a step that proposes and creates candidate decisions in the pending-approval state after a task is created, always requiring human approval before work starts on a task that depends on an unapproved decision; and (2) shrink `/goal` into a minimal pointer.

Requirements:
1. **Propose system-level decisions after a task is created:**
   - After a task is created, the task-creation skill analyzes and proposes a short list of system-level conventions worth saving as decisions (separate from details that belong only to that task).
   - If the user chooses to create any decision, the system creates it in the pending-approval state (`review`), links it both ways and attaches it as a dependency of the task just created, and moves that task to the blocked state (`blocked`).
2. **Always require human approval before work on a dependent task:**
   - There is no CLI shortcut to create a decision that is already approved or to approve a decision on one's own. Every decision created through the CLI starts in the pending-approval state, and only a human can approve or cancel it on the web UI.
   - A task that depends on an unapproved decision cannot be claimed and must clearly show that it is waiting for human approval; it unlocks only after a human handles that decision on the web.
3. **Shrink `/goal` into a minimal pointer:**
   - For a one-time task that has a plan, `/goal` keeps only the task identity, a one-line summary, a status warning (if blocked or done), the list of approved decisions to follow and linked decisions still pending approval (if any), and a short instruction for the agent to start the session, claim the task, and read the full specification on its own.
   - Remove the copied task details and the long rules block from the `/goal` string entirely.
   - Keep the current behavior for tasks without a plan, daily recurring tasks, and the status data used by the web UI.
4. **Sync workflow, documentation, and tests:**
   - Update the related skills and protocol documents to match the pending-approval flow and the minimal `/goal`.
   - Provide full tests for: the flow where a pending decision blocks the task until a human approves it on the web, the refusal of every attempt to create or pre-approve through the CLI, and the new `/goal` format.
</task>

<constraints>
- Keep the existing architecture; do not add external libraries.
- Do not change the existing lifecycle protection gates (immutability of the specification after a task is claimed, plan and evidence conditions at completion, protection of the master prompt directory).
- **Non-goals:** Do not change the web UI beyond showing the shorter `/goal` string; do not add any mechanism to approve decisions from the CLI.
- **Errors to avoid:** Letting a CLI path create pre-approved decisions slip through; shrinking `/goal` so much that it loses the blocked-task warning or the list of decisions to read.
</constraints>

<acceptance_criteria>
- [ ] After a task is created, the agent can propose system-level decision candidates; when the user chooses to create one, the decision is always in the pending-approval state, is attached as a dependency of the source task, and blocks that task until a human approves it on the web.
- [ ] Every attempt to create a pre-approved decision or to approve/cancel a decision through the CLI is refused with the gate-violation error code.
- [ ] The `/goal` of a one-time task that has a plan no longer copies the task details or the long rules block, but still has the task ID, title, summary, blocked/done status, the list of related decisions, and the instruction to read on its own.
- [ ] The full test suite and the workspace validity check both pass.
</acceptance_criteria>
