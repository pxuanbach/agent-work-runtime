---
name: awr-daily
description: Boot a session, check whether each daily task has run today, execute due daily tasks end-to-end without follow-up questions, record dated run proof, and report to the user if today's tasks already ran or no daily runs are due. Use when asked to run daily tasks or execute the daily queue. Do NOT use for one-time tasks (use awr-work), task creation (use awr-task), or approving/deprecating decisions.
version: 1.1.0
---

# awr-daily

Execute due `daily` tasks autonomously through the Workspace Work Runtime CLI (`node .harness/bin/harness.mjs <command>`).

## Role boundary

- Run `daily` tasks only (`cadence: daily`), never `one-time` tasks (`awr-work` handles those).
- Execute due daily tasks autonomously from the task specification and `approved` decisions without asking the user follow-up questions in chat.
- If a missing or conflicting decision blocks a daily task, call `propose-decision` and move on to the next due daily task.
- Never approve/deprecate decisions or edit `.harness/master-prompts/**`, `.harness/wiki/index.md`, `.harness/wiki/log.md`, or `.harness/events/events.jsonl`.

## Today-only condition

Check only whether each `daily` task has run on **today's** local calendar date (`YYYY-MM-DD`). Ignore missed runs from earlier days (never backfill yesterday or older dates) and ignore future dates:

- **Not run today (`due_daily_tasks`):** run as normal (claim, execute, append dated proof, validate, complete).
- **Already run today (`completed_today_daily`) or no daily task runs due (`due_daily_tasks` empty):** do **not** run or re-run those tasks. Report back to the user in the agent session which daily tasks already ran today (flagging any item where `has_run_proof` is `false` because `tasks/<T-ID>/runs/YYYY-MM-DD.md` or dated `## Evidence` is missing) or that no daily tasks are due/present to run today.

## Session identity

Pick one consistent session name (e.g. `daily-YYYYMMDD` or `HARNESS_SESSION`) and pass it via `--session <name>` on every command.

## Workflow

### 1. Boot and check today's daily queue
```sh
node .harness/bin/harness.mjs boot --session <session> --json
```
- Resume any `in_progress` daily task already held by `<session>` first.
- Inspect `due_daily_tasks` and `completed_today_daily` for `today` (local `YYYY-MM-DD`).
- If `due_daily_tasks` is empty and you hold no `in_progress` daily task: stop and report in the agent session whether daily tasks already ran today (including any `has_run_proof: false` warning) or no daily tasks are due/configured today.

### 2. Loop through each due daily task
For each `<T-ID>` in `due_daily_tasks`:

1. **Claim:**
   ```sh
   node .harness/bin/harness.mjs claim <T-ID> --session <session>
   ```
2. **Read narrowly:**
   Run `show <T-ID> --json` and `show <D-ID>` for every `approved` decision in `depends_on` or `links`.
3. **Plan internally and execute (or escalate):**
   - Form a short internal plan from `## Context`, `## Task`, `## Expected Output`, and approved decisions. Do not write `## Plan` to a `daily` task (the CLI rejects `plan` on `daily` tasks).
   - If blocked by missing requirements or conflicting approved decisions, write options and a recommendation to a temporary file outside the repo, run `propose-decision --task <T-ID> --title "..." --summary "..." --body-file <temp.md> --session <session>`, delete the temp file, and continue to the next due daily task.
   - Otherwise execute the task and run verification checks.
4. **Record dated run proof:**
   Write concise proof (checks run, observed output, changed files) to a temporary file outside the repo, run:
   ```sh
   node .harness/bin/harness.mjs append <T-ID> --evidence-file <temp-ev.md> --session <session>
   ```
   (This writes dated proof to `tasks/<T-ID>/runs/YYYY-MM-DD.md` without modifying `## Context`, `## Task`, or `## Expected Output`.) Delete the temp file.
5. **Validate and complete:**
   ```sh
   node .harness/bin/harness.mjs validate
   node .harness/bin/harness.mjs complete <T-ID> --session <session>
   ```
   Completing a `daily` task updates `last_run_at`, logs `task.daily_completed`, clears the session lock, and returns the task to `todo` so it is excluded from `due_daily_tasks` for the rest of today.

### 3. Report to the user in the session
Report:
- Completed daily tasks from this session (`<T-ID>`, proof file, checks passed).
- Any daily tasks already completed earlier today (`completed_today_daily`), noting if `has_run_proof` is `false`.
- Any blocked or skipped daily tasks (`D-xxxx` raised via `propose-decision`), or a clear notice if no daily tasks needed a run today.
