---
name: awr-plan
description: Inspect an unplanned one-time harness task and its approved decisions, escalate blockers via propose-decision if needed, record ## Plan with the CLI, validate, and stop so /goal unlocks. Use when asked to plan an existing T-xxxx task. Do NOT use to create new tasks (use awr-task), execute tasks (use awr-work), run daily tasks (use awr-daily), or approve/deprecate decisions.
version: 1.0.0
---

# awr-plan

Turn an existing unplanned `one-time` task into a planned task by writing `## Plan`, unlocking `/goal`. Run commands from the repository root as `node .harness/bin/harness.mjs <command>`; add `--json` when parsing fields.

## Role boundary

- Plan the task only; do not claim it (`claim`) or implement it (`awr-work` does that after `/goal` unlocks).
- Do not create tasks (`new-task`), approve/deprecate decisions (human-only in the web control plane), or edit `## Context`, `## Task`, or `## Expected Output`.
- Never plan `daily`, `done`, or `in_progress` tasks (the CLI refuses with exit `3`).

## Workflow

### 1. Boot and inspect the target task
1. Run `boot --session awr-plan --json`.
2. Identify the target `T-xxxx` (explicitly named by the user, or the first unplanned `one-time` task in `ready_tasks`).
3. Run `show <T-ID> --json`:
   - Confirm `cadence` is `one-time` and `status` is `todo` (if `blocked`, `in_progress`, or `done`, stop and report why it cannot be planned yet).
   - Read `## Context`, `## Task`, and `## Expected Output`.
4. Read every `approved` decision in `depends_on` or `links` with `show <D-ID>`. Ignore `review` and `deprecated` decisions as instructions.

### 2. Escalate blockers before planning
If requirements are ambiguous, an `approved` decision conflicts with the task, or an unapproved technical choice is required:
1. Write options and your recommendation to a temporary file outside the repository.
2. Run `propose-decision --task <T-ID> --title "<question>" --summary "<one line>" --body-file <temp.md> --session awr-plan`.
3. Delete the temporary file and **stop** (the task is now `blocked` until a human approves the decision in `node .harness/server.mjs`).

### 3. Author and record `## Plan`
1. Inspect the relevant codebase files (read-only) to build a concrete, ordered step-by-step execution plan covering files to edit, edge cases, and verification commands.
2. Run the `.agents/skills/awr-humanizer/SKILL.md` editorial pass on the plan prose while preserving exact file paths, symbol names, and CLI commands.
3. Write the ordered steps to a temporary file outside the repository (numbered list `1.`, `2.`, ...), then run:
   ```sh
   node .harness/bin/harness.mjs plan <T-ID> --plan-file <temp-plan.md> --session awr-plan
   ```
4. Delete the temporary file.

### 4. Validate and output the unlocked `/goal`
1. Run `validate` (must exit `0`).
2. Run `goal <T-ID>` (without `--json`) to confirm `/goal` is now unlocked.
3. Reply with `<T-ID>`, a concise summary of the recorded plan, and the `goal <T-ID>` output in one fenced code block, then **stop**.
