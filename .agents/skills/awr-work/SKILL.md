---
name: awr-work
description: Execute a planned one-time task (from /goal or the ready queue) strictly following ## Plan and approved decisions, append ## Unplanned Work and ## Evidence, validate, and complete. Use whenever asked to implement or resume a one-time T-xxxx task. Do NOT use to create tasks (use awr-task), author ## Plan (use awr-plan), run daily tasks (use awr-daily), or approve/deprecate decisions.
version: 2.0.0
---

# awr-work

Execute a planned `one-time` task through the Workspace Work Runtime CLI (`node .harness/bin/harness.mjs <command>`). Run commands from the repository root and add `--json` when parsing fields.

## Role boundary

- Execute planned `one-time` tasks only. If a `one-time` task lacks `## Plan`, stop and direct the user to `awr-plan` (`complete` exits `3` without `## Plan`).
- Never call `new-task` on your own initiative, and never run `approve` or `deprecate` (human-only in `node .harness/server.mjs`).
- Act only on `approved` decisions. Treat `review` decisions as unresolved questions and `deprecated` decisions as dead history.
- Never edit `## Context`, `## Task`, `## Expected Output`, or `## Plan` once a task is claimed (`spec_sha256` locks everything before `## Unplanned Work` / `## Evidence`).
- Never hand-edit `.harness/master-prompts/**`, `.harness/wiki/index.md`, `.harness/wiki/log.md`, or `.harness/events/events.jsonl`.

## Session identity

Resolve `<session>` in this order and reuse the exact name on every command:
1. `HARNESS_SESSION` environment variable.
2. Explicit session name in the prompt or `/goal` handoff.
3. One descriptive session name you choose (e.g. `worker-t0001`). Never take over a task held by another session unless told explicitly.

## Workflow

### 1. Boot the session
```sh
node .harness/bin/harness.mjs boot --session <session> --json
```
Read only this compact summary first; never bulk-read `tasks/` or `decisions/`.

### 2. Pick, verify plan, and claim
- **If assigned `<T-ID>` (e.g. via `/goal`):**
  1. Check `boot` and `show <T-ID> --json`.
  2. If `blocked`, `done`, or `cadence === 'daily'`, stop and report (`awr-daily` handles `daily` tasks).
  3. Confirm `## Plan` exists. If missing, stop and tell the user to run `awr-plan` first.
  4. Run `claim <T-ID> --session <session>` (resumes cleanly if already `in_progress` under your session).
- **If picking from the queue:**
  1. Resume your own `in_progress` `one-time` task (`session_id === <session>`).
  2. Otherwise pick the first planned task in `ready_tasks` and `claim` it.
  3. If none exist, end the session and report what is `awaiting_plan`, `blocked`, or `awaiting_human_review`.

### 3. Read narrowly
Run `show <T-ID> --json` and `show <D-ID>` only for `approved` decisions in `depends_on` or `links`. Check `links` too: a linked decision still in `review` blocks `complete`.

### 4. Execute `## Plan` or escalate
Follow the steps in `## Plan` and every referenced `approved` decision.

If requirements are missing, progress stalls, or an `approved` decision conflicts with the task, do not guess and do not retry in a loop:
1. Write options and your recommendation to a temporary file outside the repository.
2. Run:
   ```sh
   node .harness/bin/harness.mjs propose-decision --task <T-ID> \
     --title "Short question" --summary "One-line question" \
     --body-file <temp-decision-body.md> --session <session>
   ```
3. Delete the temporary file, then stop and report `D-xxxx` (or pick another ready task).

### 5. Record evidence and complete
1. Never rewrite `## Context`, `## Task`, `## Expected Output`, or `## Plan`.
2. Record unexpected findings (if any) via `append <T-ID> --unplanned-file <file> --session <session>`.
3. Record proof (commands run, observed output, changed files, optional images under `tasks/<T-ID>/assets/`) via `append <T-ID> --evidence-file <file> --session <session>`.
4. Validate and complete:
   ```sh
   node .harness/bin/harness.mjs reindex
   node .harness/bin/harness.mjs validate
   node .harness/bin/harness.mjs complete <T-ID> --session <session>
   ```
   Fix any gate or validation failure from its error message; never hand-edit `status: done`.

## Exit codes

| Code | Meaning | Action |
|---|---|---|
| `0` | OK | Proceed |
| `1` | Validation failed | Run `validate`, fix schema/order/link errors |
| `2` | Usage error | Fix missing flag |
| `3` | Gate violation | Respect lock, `## Plan` / `## Evidence` gate, or decision block |
| `4` | Not found / conflict | Check ID with `list` or `boot` |
