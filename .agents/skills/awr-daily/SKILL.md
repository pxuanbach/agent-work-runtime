---
name: awr-daily
description: Boot a session, check whether each daily task has run today, execute due daily tasks end-to-end without follow-up questions, record dated run proof, and report to the user if today's tasks already ran or no daily runs are due. Use when asked to run daily tasks or execute the daily queue. Do NOT use for one-time tasks (use awr-work), task creation (use awr-task), or approving/deprecating decisions.
version: 1.8.0
---

# awr-daily

Execute due `daily` tasks autonomously through the Workspace Work Runtime CLI (`node .harness/bin/harness.mjs <command>`).

## Role boundary

- Save anything you extract from an external source in `tasks/<T-ID>/references/` and list it in `references/README.md`, not only in a scratchpad or `.temp/`. Put the run date in file names so one day does not overwrite another.
- Follow the relevant approved decisions in everything you do while this skill is active (task content, plan, code, evidence). Declaring them with `consult` is evidence that you reviewed them; it does not replace following them. If the work needs a rule no decision covers, raise it with `propose-decision`; never invent one.
- A decision is a general rule for how work is done across tasks, never a ruling on one task (PROTOCOL.md section 3, "Decisions are general rules"). Choose and propose decisions on that basis.
- Lessons are advisory experience, never rules: read approved ones with `lessons --task <T-ID>`, never treat a `review` or outdated lesson as knowledge, and never approve, retire or promote a lesson (human-only). `propose-lesson` always creates a `review` lesson.
- Run `daily` tasks only (`cadence: daily`), never `one-time` tasks (`awr-work` handles those).
- Execute due daily tasks autonomously from the task specification and `approved` decisions without asking the user follow-up questions in chat.
- If a missing or conflicting decision blocks a daily task, call `propose-decision` and move on to the next due daily task.
- Never archive a task (human-only in the web control plane), and never resume or work on an `archived` one.
- Never approve/deprecate decisions or edit `.harness/master-prompts/**`, `.harness/wiki/index.md`, `.harness/wiki/log.md`, or `.harness/events/events.jsonl`.

## Today-only condition

Check only whether each `daily` task has run on **today's** local calendar date (`YYYY-MM-DD`). Ignore missed runs from earlier days (never backfill yesterday or older dates) and ignore future dates:

- **Not run today (`due_daily_tasks`):** run as normal (claim, execute, append dated proof, validate, complete).
- **Already run today (`completed_today_daily`) or no daily task runs due (`due_daily_tasks` empty):** do **not** run or re-run those tasks. Report back to the user in the agent session which daily tasks already ran today (flagging any item where `has_run_proof` is `false` because `tasks/<T-ID>/runs/YYYY-MM-DD.md` or dated `## Evidence` is missing) or that no daily tasks are due/present to run today.

## Session identity

Pick one consistent session name (e.g. `daily-YYYYMMDD` or `HARNESS_SESSION`) and pass it via `--session <name>` on every command.

## Workflow

### 1. Consult approved decisions
Start up and review the approved decisions before anything else, so the todo list carries this step:
```sh
node .harness/bin/harness.mjs boot --session <session> --json
```
1. Read `approved_decisions` (id, title, summary). Choose the ones relevant to the daily work you are about to do. The harness does not choose for you. Choose by the rule each one states: declare it when that rule governs this kind of work, whatever task it came from. Leave out a decision that only settles another task's case.
2. Declare them (once per task you will claim; `boot` shows each task's `attached_decisions`, which you must include):
   ```sh
   node .harness/bin/harness.mjs consult --session <session> --task <T-ID> --decisions <D-ids>
   # or, only when none applies and the task has no attached decision:
   node .harness/bin/harness.mjs consult --session <session> --task <T-ID> --none --reason "<why no approved decision applies>"
   ```
   `consult` prints the full text of the chosen decisions. Read it and follow it. `claim` is refused without this declaration, and `complete` is refused if a chosen decision was edited or removed, or a new decision was approved, since you declared. Re-run `consult` when told to.

### 2. Check today's daily queue
- Resume any `in_progress` daily task already held by `<session>` first.
- Inspect `due_daily_tasks` and `completed_today_daily` from the `boot` output for `today` (local `YYYY-MM-DD`).
- If `due_daily_tasks` is empty and you hold no `in_progress` daily task: stop and report in the agent session whether daily tasks already ran today (including any `has_run_proof: false` warning) or no daily tasks are due/configured today.

### 3. Loop through each due daily task
For each `<T-ID>` in `due_daily_tasks`:

1. **Declare and claim:** run `consult --task <T-ID> ...` as in step 1 for this task (reuse your choice; include its `attached_decisions`), then:
   ```sh
   node .harness/bin/harness.mjs claim <T-ID> --session <session>
   ```
2. **Read narrowly:**
   Run `show <T-ID> --json`. The decisions you declared were printed by `consult`; re-read one with `show <D-ID>` if needed. Run `lessons --task <T-ID>` for advisory experience from earlier runs (read with `show <L-ID>`; record the ones you apply with `use-lessons <T-ID> --lessons <L-ids> --session <session>`). If a run teaches something transferable, record it after the dated proof with `propose-lesson --task <T-ID> ... --body-file - --session <session>`; it starts in `review` and does not block the run.
3. **Plan internally and execute (or escalate):**
   - Form a short internal plan from `## Context`, `## Task`, `## Expected Output`, and approved decisions. Do not write `## Plan` to a `daily` task (the CLI rejects `plan` on `daily` tasks).
   - If blocked by missing requirements or conflicting approved decisions, propose the general rule that would settle this and later runs, worded without task IDs, with this case as the example. If the question concerns only this task, start the summary with `<T-ID> only:`. Pass options and a recommendation via `stdin` to `propose-decision --task <T-ID> --title "<general rule>" --summary "<the rule in one line>" --body-file - --session <session>` (or use a gitignored scratch file in `.temp/` as fallback and delete it after), and continue to the next due daily task.
   - Otherwise execute the task and run verification checks.
4. **Record dated run proof:**
   Pipe concise proof (checks run, observed output, changed files) via `stdin` (or use a gitignored scratch file in `.temp/` as fallback and delete it after):
   ```sh
   node .harness/bin/harness.mjs append <T-ID> --evidence-file - --worker "<model name> <effort>" --session <session>
   ```
   (This writes dated proof to `tasks/<T-ID>/runs/YYYY-MM-DD.md` without modifying `## Context`, `## Task`, or `## Expected Output`.)
5. **Validate and complete:**
   ```sh
   node .harness/bin/harness.mjs validate
   node .harness/bin/harness.mjs complete <T-ID> --worker "<model name> <effort>" --session <session>
   ```
   Completing a `daily` task updates `last_run_at`, logs `task.daily_completed`, clears the session lock, and returns the task to `todo` so it is excluded from `due_daily_tasks` for the rest of today.

### 4. Report to the user in the session
Report:
- Completed daily tasks from this session (`<T-ID>`, proof file, checks passed).
- Any daily tasks already completed earlier today (`completed_today_daily`), noting if `has_run_proof` is `false`.
- Any blocked or skipped daily tasks (`D-xxxx` raised via `propose-decision`), or a clear notice if no daily tasks needed a run today.
