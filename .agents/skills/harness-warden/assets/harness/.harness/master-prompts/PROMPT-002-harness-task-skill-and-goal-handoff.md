---
id: PROMPT-002
type: prompt
title: Harness Task Skill & /goal Handoff Workflow
status: approved
created_at: 2026-12-14T11:45:35+07:00
updated_at: 2026-12-14T11:45:35+07:00
tags:
  - agent-harness
  - skill
  - workflow
  - dashboard
links:
  - PROMPT-001
summary: Master prompt specifying a shared .agents/skills/ task-authoring skill (linked to .claude), dependency-consistent blocked status on task creation, and a copyable /goal handoff view in the web control plane.
---

<context>
**Background.** `agent-work-runtime` is a local work harness for AI coding agents and humans, built around Markdown tasks and decisions with OKF frontmatter, a deterministic CLI, and a local web control plane where humans review and approve decisions. Agents start every session from the harness state, act only on approved decisions, and escalate uncertainty as review decisions.

**Current state.** Today, tasks can be created through a raw form or CLI command, and the web control plane displays task metadata and Markdown content. However, there is no guided skill to turn rough ideas into clear tasks with pre-identified decisions, and the dashboard offers no quick way to copy a ready-to-run `/goal` assignment instruction for an agent.

**The real problem.** Creating a task directly from a bare form pushes ambiguity onto the executing agent, causing mid-run blocks or rework. Even after a task is defined and approved, the human still has to manually piece together context, rules, and commands before handing it off to a new agent session.

**Why now / what is at stake.** Adding an upfront clarification-and-decision skill alongside a copyable `/goal` handoff view closes the loop between rough human intent and safe autonomous execution, while keeping the human-only approval gate intact.

The repository is `agent-work-runtime`. Explore it directly to understand the existing protocol, schema, CLI, web control plane, and test suite before planning and implementing.
</context>

<task>
Enable an intent-driven task creation and agent handoff workflow in `agent-work-runtime` with three connected capabilities:

1. **Shared Skill Standard & Task-Authoring Skill:**
   - Establish `.agents/skills/` as the shared skill location in the repository and link `.claude` to `.agents` so Claude and other agents share the same skills.
   - Author a task-creation skill (e.g., `harness-task`) that transforms a rough user request into a harness-compliant task:
     - Inspects existing harness state first to avoid duplicate work and reuse relevant approved or pending decisions.
     - Clarifies the real problem, scope, non-goals, and acceptance criteria through bounded questioning with recommended defaults.
     - Surfaces open technical or product choices that need human sign-off, creating them as `review` decisions linked to the task (or linking existing relevant decisions).
     - Registers the task and decisions through the harness workflow, validates the workspace, and outputs a concise summary with the ready-to-copy `/goal` command.

2. **Dependency-Consistent Task Status:**
   - Ensure that whenever a task is created with unresolved dependencies on non-approved decisions, its lifecycle state and unblocking behavior remain consistent with tasks blocked by proposed decisions (it must not appear ready to claim until approved).

3. **Dashboard `/goal` Handoff View:**
   - Update the web control plane's task detail view so any task presents a copyable `/goal` assignment prompt with instructions tailored for an executing agent (combining the task's context/requirements with harness execution rules), a one-click copy action, and a clear indicator when the task is still blocked by pending decisions.
</task>

<constraints>
- **Stack & simplicity:** Stay aligned with the repository's zero-dependency architecture (Node.js built-ins and vanilla web assets; no external packages or build steps).
- **Human-only approval gate:** Never allow an agent or CLI command to approve or deprecate decisions; human review in the control plane remains mandatory.
- **Protected files:** Never alter the authoritative master-prompts specification or hand-edit generated wiki/event-log files outside harness mechanisms.
- **Role boundary of the new skill:** The task-creation skill must stop after creating and validating the task/decisions and presenting the `/goal` handoff; it must never proceed to implement the task itself.
- **Backwards compatibility:** Existing CLI commands, exit codes, API behavior, and rendering of existing tasks without special sections must continue to work cleanly.
</constraints>

<acceptance_criteria>
- [ ] `.agents/skills/` holds the new task-creation skill and `.claude` resolves to `.agents` seamlessly.
- [ ] Running the skill against a rough request checks existing decisions, clarifies ambiguities in bounded rounds, creates a valid task linked to existing/new `review` decisions, passes harness validation, and stops without executing the task.
- [ ] A task created with dependencies on unapproved decisions starts in a blocked state and automatically becomes claimable once those decisions are approved in the control plane.
- [ ] Viewing any task in the web control plane shows a clear `/goal` + instructions block with a working copy button and pending-decision status cues.
- [ ] All existing and newly added harness tests and validation checks pass.
</acceptance_criteria>
