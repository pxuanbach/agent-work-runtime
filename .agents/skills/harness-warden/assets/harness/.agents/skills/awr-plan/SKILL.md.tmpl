---
name: awr-plan
description: Inspect an unplanned one-time harness task and its approved decisions, escalate blockers via propose-decision if needed, record ## Plan with the CLI, validate, and stop so /goal unlocks. Use when asked to plan an existing T-xxxx task. Do NOT use to create new tasks (use awr-task), execute tasks (use awr-work), run daily tasks (use awr-daily), or approve/deprecate decisions.
version: 1.5.0
---

# awr-plan

Turn an existing unplanned `one-time` task into a planned task by writing `## Plan`, unlocking `/goal`. Run commands from the repository root as `node .harness/bin/harness.mjs <command>`; add `--json` when parsing fields.

## Role boundary

- Read `tasks/<T-ID>/references/` when it exists. Save anything new you extract from an external source there and list it in `references/README.md`, not only in a scratchpad or `.temp/`.
- Follow the relevant approved decisions in everything you do while this skill is active (task content, plan, code, evidence). Declaring them with `consult` is evidence that you reviewed them; it does not replace following them. If the work needs a rule no decision covers, raise it with `propose-decision`; never invent one.
- A decision is a general rule for how work is done across tasks, never a ruling on one task (PROTOCOL.md section 3, "Decisions are general rules"). Choose and propose decisions on that basis.
- Lessons are advisory experience, never rules: read approved ones with `lessons`, weigh them against the task, and never treat a `review` or outdated lesson as knowledge. Never approve, retire or promote a lesson (human-only in the web control plane); `propose-lesson` always creates a `review` lesson.
- Plan the task only; do not claim it (`claim`) or implement it (`awr-work` does that after `/goal` unlocks).
- Never archive a task (human-only in the web control plane), and never resume or work on an `archived` one.
- Do not create tasks (`new-task`), approve/deprecate decisions (human-only in the web control plane), or edit `## Context`, `## Task`, or `## Expected Output`.
- Never plan `daily`, `done`, or `in_progress` tasks (the CLI refuses with exit `3`).

## Session identity

Use one unique session name per run, e.g. `plan-<T-ID>-<YYYYMMDD-HHMM>`, or `HARNESS_SESSION`. Pass it as `--session <session>` on every command. A declaration belongs to the session that made it, so never reuse another run's name (the executing session must declare on its own).

## Workflow

### 1. Consult approved decisions
Start up and review the approved decisions before anything else, so the todo list carries this step:
1. Run `boot --session <session> --json` and read `approved_decisions` (id, title, summary). Note any `attached_decisions` on the target task.
2. Choose the decisions relevant to the plan you are about to write. The harness does not choose for you. Choose by the rule each one states: declare it when that rule governs this kind of work, whatever task it came from. Leave out a decision that only settles another task's case. Declare them:
   ```sh
   node .harness/bin/harness.mjs consult --session <session> --task <T-ID> --decisions <D-ids>
   # or, only when none applies and the task has no attached decision:
   node .harness/bin/harness.mjs consult --session <session> --task <T-ID> --none --reason "<why no approved decision applies>"
   ```
   Decisions a human attached to the task are mandatory. `consult` prints the full text of the chosen decisions: read it and make the plan comply. `plan` is refused without this declaration, and records the decisions applied at the top of `## Plan`.

### 2. Inspect the target task
1. Identify the target `T-xxxx` (explicitly named by the user, or the first unplanned `one-time` task in `ready_tasks`).
2. Run `show <T-ID> --json`:
   - Confirm `cadence` is `one-time` and `status` is `todo` (if `blocked`, `in_progress`, or `done`, stop and report why it cannot be planned yet).
   - Read `## Context`, `## Task`, and `## Expected Output`.
3. Ignore `review` and `deprecated` decisions as instructions.
4. Run `lessons --task <T-ID>` (advisory experience from similar finished work; pass `--task-type` / `--project` if the task has no labels) and read the relevant ones with `show <L-ID>`. Let them shape the plan where they fit; an approved decision always wins. The executing session declares the lessons it applies with `use-lessons`.

### 3. Escalate blockers before planning
If requirements are ambiguous, an `approved` decision conflicts with the task, or an unapproved technical choice is required, do not guess. First sort the question:
- **It concerns only this task** (a missing fact, a preference, a one-time permission): ask the human in the session and write the answer into `## Plan`. No decision is needed.
- **It needs a rule that later tasks would also follow:** propose that rule. Word the title and summary generally, with no task ID, file or model name, and put this task's case under context as the example that raised it.
- **It concerns only this task and nobody can answer now:** propose it anyway so the task is blocked and not guessed, and start the summary with `<T-ID> only:`.

To propose:
1. Pipe options and your recommendation via `stdin` (or write to a gitignored scratch file in `.temp/` as fallback):
2. Run `propose-decision --task <T-ID> --title "<general rule>" --summary "<the rule in one line>" --body-file - --session <session>`.
3. Delete the scratch file if used, and **stop** (the task is now `blocked` until a human approves the decision in `node .harness/server.mjs`).

### 4. Author and record `## Plan`
1. Inspect the relevant codebase files (read-only) to build a concrete, ordered step-by-step execution plan covering files to edit, edge cases, and verification commands.
2. Run the `.agents/skills/awr-humanizer/SKILL.md` editorial pass on the plan prose while preserving exact file paths, symbol names, and CLI commands.
3. Pipe the ordered steps via `stdin` (numbered list `1.`, `2.`, ...; or use a gitignored scratch file in `.temp/` as fallback). Make every step comply with the decisions you declared; do not write the `Decisions applied:` header yourself, the CLI adds it from your declaration. Then run:
   ```sh
   node .harness/bin/harness.mjs plan <T-ID> --plan-file - --session <session>
   ```
4. Delete the scratch file if used.

### 5. Validate and output the unlocked `/goal`
1. Run `validate` (must exit `0`).
2. Run `goal <T-ID>` (without `--json`) to confirm `/goal` is now unlocked.
3. Reply with `<T-ID>`, a concise summary of the recorded plan, and the `goal <T-ID>` output in one fenced code block, then **stop**.
