---
id: PROMPT-005
type: prompt
title: Dashboard Next Step Command
status: approved
created_at: 2026-12-20T01:04:23+07:00
updated_at: 2026-12-20T01:04:23+07:00
tags:
  - agent-harness
  - dashboard
  - goal
  - web-ui
links:
  - PROMPT-002
  - PROMPT-004
summary: Master prompt specifying a dashboard Next Step card driven by a next_step field from buildGoal, with a copyable command for each task state.
---
<context>
**Background.** `agent-work-runtime` is a local control plane that manages tasks and decisions for AI agents through a CLI and a web dashboard. The dashboard shows each task's details with a card that guides the next action, so the user can copy a command and paste it into the agent's working session.

**Current state.** The system uses one shared goal-building function in the backend to serve both the CLI and the dashboard's detail API. However, the dashboard still hard-codes the card title as `Handoff · /goal` and only offers a copyable command block when a `one-time` task has a valid `## Plan`.

**The real problem.** When a task has not been planned yet, or is a `daily` task due today, the user cannot see the next command to run and copy it right away. When a task is blocked or already done, the message still carries the `/goal` framing. This forces the user to remember the correct slash command for each lifecycle state.

**Why now / what is at stake.** As the number of tasks in different states grows, showing the correct next step prevents out-of-flow actions and keeps the CLI workflow and the dashboard consistent. The solution must keep all current gate controls intact and must not break backward compatibility of the API in use.

The project is `agent-work-runtime`. Explore the codebase yourself to find the exact modules involved and follow the repository's existing conventions.
</context>

<task>
Replace the `Handoff · /goal` card on the dashboard with a card that shows a dynamic **Next Step** based on the task's state, and extend the shared backend data source so it determines exactly which command to copy.

Functional requirements:
1. **Backend data source (`buildGoal` in `.harness/lib/goal.mjs`):**
   - Return an additional `next_step` field (for example with `title`/`label`, `command` or `prompt`, a `copyable` boolean, and `cue`/`reason`) that reflects the task's correct next step.
   - Keep all existing fields (`cadence`, `daily_status`, `awaiting_plan`, `blocked`, `done`, `completed_today`, `pending`, `approved`, `completion_waiting_on`, `prompt`) and keep the text output of the CLI command `node .harness/bin/harness.mjs goal <T-ID>` unchanged.
2. **State mapping rules for `next_step`:**
   - **`one-time` task without `## Plan` (`awaiting_plan: true`) and not `blocked`:** `copyable: true`, the copied content is `/awr-plan <T-ID>`.
   - **`one-time` task with `## Plan`, not `blocked`, not `done`:** `copyable: true`, the copied content is the existing full prompt `/goal Complete harness task <T-ID>: ...`.
   - **`daily` task in the `due_today` state (not `blocked`):** `copyable: true`, the copied content is `/awr-daily`.
   - **Any `blocked`, `done`, or `daily` `completed_today` state:** `copyable: false`; no Copy button, only the reason it is waiting for approval or the completed status.
3. **Dashboard UI (`goalCard` in `.harness/web/app.js` and `.harness/web/style.css`):**
   - Replace the fixed `Handoff · /goal` title with a title that shows the **Next Step** for the task's current state (read from `it.goal.next_step` first).
   - When `copyable: true`, show the command/prompt block with a Copy button that works with the clipboard and shows the matching toast.
   - When `copyable: false`, show only a clear status message and hide the Copy button.
</task>

<constraints>
- **Stack & conventions:** Use plain Node.js ESM and vanilla HTML/CSS/JS following the current `.harness/` architecture. Do not install external packages.
- **Backward compatibility:** The `GET /api/item/:id` API must keep every existing field so that clients and the tests checking `prompt`, `awaiting_plan`, `blocked`, `done` do not break.
- **Non-Goals:** Do not change the task/decision lifecycle gate rules (such as requiring `## Plan` before `/goal` unlocks, or blocking claim/complete while a decision is unapproved). Do not change any tab or card outside the Next Step card.
- **Failure modes to avoid:** Do not let a `blocked` or `done` state show a Copy button for an execution command. Do not alter the output of `harness.mjs goal` for `awaiting_plan` or `daily`.
</constraints>

<acceptance_criteria>
- [ ] When viewing a `one-time` task without `## Plan` that is not blocked (for example `T-0001`), the dashboard shows the Next Step card with the command `/awr-plan T-0001`, and the Copy button copies exactly the string `/awr-plan T-0001`.
- [ ] When a `one-time` task has `## Plan` and is ready, the dashboard shows the Next Step card with a Copy button that copies the full `/goal ...` prompt as before.
- [ ] When viewing a `daily` task that is `due_today`, the dashboard shows the `/awr-daily` command and allows Copy.
- [ ] When a task is `blocked`, `done`, or `daily` `completed_today`, the Next Step card shows only the waiting/completed status and has no Copy button.
- [ ] `GET /api/item/:id` keeps the backward-compatible fields and adds a complete `next_step`.
- [ ] Unit/API tests for the new `next_step` states are added to `.harness/tests/harness.test.mjs`; `node --test .harness/tests/harness.test.mjs` and `node .harness/bin/harness.mjs validate` both pass with exit code `0`.
</acceptance_criteria>
