---
name: awr-work
description: Execute a planned one-time task (from /goal or the ready queue) strictly following ## Plan and approved decisions, append ## Unplanned Work and ## Evidence, validate, and complete. Use whenever asked to implement or resume a one-time T-xxxx task. Do NOT use to create tasks (use awr-task), author ## Plan (use awr-plan), run daily tasks (use awr-daily), or approve/deprecate decisions.
version: 2.7.0
---

# awr-work

Execute a planned `one-time` task through the Workspace Work Runtime CLI (`node .harness/bin/harness.mjs <command>`). Run commands from the repository root and add `--json` when parsing fields.

## Role boundary

- Read `tasks/<T-ID>/references/` when it exists. Save anything new you extract from an external source there and list it in `references/README.md`, not only in a scratchpad or `.temp/`.
- Follow the relevant approved decisions in everything you do while this skill is active (task content, plan, code, evidence). Declaring them with `consult` is evidence that you reviewed them; it does not replace following them. If the work needs a rule no decision covers, raise it with `propose-decision`; never invent one.
- A decision is a general rule for how work is done across tasks, never a ruling on one task (PROTOCOL.md section 3, "Decisions are general rules"). Choose and propose decisions on that basis.
- Execute planned `one-time` tasks only. If a `one-time` task lacks `## Plan`, stop and direct the user to `awr-plan` (`complete` exits `3` without `## Plan`).
- Never call `new-task` on your own initiative, and never run `approve` or `deprecate` (human-only in `node .harness/server.mjs`). All CLI-created decisions start in `review` via `propose-decision`.
- Never archive a task (human-only in the web control plane), and never resume or work on an `archived` one.
- Act only on `approved` decisions. Treat `review` decisions as unresolved questions and `deprecated` decisions as dead history.
- Lessons are advisory experience, never rules: read approved ones with `lessons`, weigh them against the task, and never treat a `review` or outdated lesson as knowledge. Never approve, retire or promote a lesson (human-only in the web control plane); `propose-lesson` always creates a `review` lesson.
- Never edit `## Context`, `## Task`, `## Expected Output`, or `## Plan` once a task is claimed (`spec_sha256` locks everything before `## Unplanned Work` / `## Evidence`).
- Never hand-edit `.harness/master-prompts/**`, `.harness/wiki/index.md`, `.harness/wiki/log.md`, or `.harness/events/events.jsonl`.

## Session identity

Resolve `<session>` in this order and reuse the exact name on every command:
1. `HARNESS_SESSION` environment variable.
2. Explicit session name in the prompt or `/goal` handoff.
3. One descriptive session name you choose (e.g. `worker-t0001`). Never take over a task held by another session unless told explicitly.

## Workflow

### 1. Consult approved decisions
Start up and review the approved decisions before anything else, so the todo list carries this step:
```sh
node .harness/bin/harness.mjs boot --session <session> --json
```
Read only this compact summary first; never bulk-read `tasks/` or `decisions/`.
1. Read `approved_decisions` (id, title, summary). Find your target task: the `/goal` pointer, your own `in_progress` task, or the first planned task in `ready_tasks`. `boot` shows its `attached_decisions`, which are mandatory.
2. Choose the decisions relevant to this work (attached ones plus any others that apply). The harness does not choose for you. Choose by the rule each one states: declare it when that rule governs this kind of work, whatever task it came from. Leave out a decision that only settles another task's case. Declare them:
   ```sh
   node .harness/bin/harness.mjs consult --session <session> --task <T-ID> --decisions <D-ids>
   # or, only when none applies and the task has no attached decision:
   node .harness/bin/harness.mjs consult --session <session> --task <T-ID> --none --reason "<why no approved decision applies>"
   ```
   `consult` prints the full text of the chosen decisions: read it and follow it. `claim` is refused without this declaration. If `append` or `boot` later warns that a chosen decision was edited or removed, or that a new decision was approved, review it and re-run `consult`: `complete` is refused until you do.

### 2. Pick, verify plan, and claim
- **If assigned `<T-ID>` (e.g. via `/goal` pointer):**
  1. Treat `/goal` as a compact pointer only; run `show <T-ID> --json` to read `## Context`, `## Task`, `## Expected Output`, and `## Plan`.
  2. If `blocked`, `done`, or `cadence === 'daily'`, stop and report (`awr-daily` handles `daily` tasks).
  3. Confirm `## Plan` exists. If missing, stop and tell the user to run `awr-plan` first.
  4. Run `claim <T-ID> --session <session>` (resumes cleanly if already `in_progress` under your session).
- **If picking from the queue:**
  1. Resume your own `in_progress` `one-time` task (`session_id === <session>`).
  2. Otherwise pick the first planned task in `ready_tasks` and `claim` it.
  3. If none exist, end the session and report what is `awaiting_plan`, `blocked`, or `awaiting_human_review`.

### 3. Read narrowly
Run `show <T-ID> --json`. The declared decisions were printed by `consult`; re-read one with `show <D-ID>` if needed. Check `links`: a linked decision still in `review` blocks `complete`.

### 3b. Read relevant lessons (advisory)
Run `lessons --task <T-ID>` and read the ones that fit this kind of work with `show <L-ID>` (`boot` also shows `relevant_lessons`). A task without `task_type`/`project` labels has no automatic match: pass `--task-type` and `--project` yourself. Lessons are experience to weigh, not rules: an approved decision always wins. Record the ones you apply (or none):
```sh
node .harness/bin/harness.mjs use-lessons <T-ID> --lessons <L-ids> --session <session>
# or: use-lessons <T-ID> --none --session <session>
```
Only `approved` lessons can be declared. This never blocks `claim` or `complete`.

### 4. Execute `## Plan` or escalate
Follow the steps in `## Plan` and every decision you declared. What you produce (code, evidence, notes) must comply with them.

If requirements are missing, progress stalls, or an `approved` decision conflicts with the task, do not guess and do not retry in a loop. First sort the question:
- **It concerns only this task** (a missing fact, a preference, a one-time permission): ask the human in the session and record the answer with `append <T-ID> --unplanned-file -`. No decision is needed.
- **It needs a rule that later tasks would also follow:** propose that rule. Word the title and summary generally, with no task ID, file or model name, and put this task's case under context as the example that raised it.
- **It concerns only this task and nobody can answer now:** propose it anyway so the task is blocked and not guessed, and start the summary with `<T-ID> only:`.

To propose:
1. Pipe options and your recommendation via `stdin` (or write to a gitignored scratch file in `.temp/` as fallback):
2. Run:
   ```sh
   node .harness/bin/harness.mjs propose-decision --task <T-ID> \
     --title "<general rule>" --summary "<the rule in one line>" \
     --body-file - --session <session>
   ```
3. Delete the scratch file if used, then stop and report `D-xxxx` (or pick another ready task).

### 5. Record evidence and complete
1. Never rewrite `## Context`, `## Task`, `## Expected Output`, or `## Plan`.
2. Record unexpected findings (if any) via `append <T-ID> --unplanned-file - --session <session>` (passing UTF-8 text via `stdin`, or a `.temp/` scratch file as fallback).
3. Record proof (commands run, observed output, changed files, optional images under `tasks/<T-ID>/assets/`) via `append <T-ID> --evidence-file - --worker "<model name> <effort>" --session <session>` (`--worker` records which model and effort level did the work) (via `stdin`, or a `.temp/` scratch file as fallback).
4. Distil what this task taught into lessons: one transferable lesson each (what to do or avoid, and when it applies), via `propose-lesson --task <T-ID> --title "<lesson>" --summary "<one line>" --body-file - --session <session>` (add `--task-type` / `--project` if the task has no labels). Skip it when nothing transferable was learned; do not restate the task. Each lesson starts in `review`, does not block the task, and has no effect until a human approves it.
5. Validate and complete:
   ```sh
   node .harness/bin/harness.mjs reindex
   node .harness/bin/harness.mjs validate
   node .harness/bin/harness.mjs complete <T-ID> --worker "<model name> <effort>" --session <session>
   ```
   Fix any gate or validation failure from its error message; never hand-edit `status: done`.
   On success `complete` writes `## Decisions Applied` (the decisions you declared, or `none` with your reason) into the task, which is what the human reviewer reads.

## Exit codes

| Code | Meaning | Action |
|---|---|---|
| `0` | OK | Proceed |
| `1` | Validation failed | Run `validate`, fix schema/order/link errors |
| `2` | Usage error | Fix missing flag |
| `3` | Gate violation | Respect lock, `## Plan` / `## Evidence` gate, or decision block |
| `4` | Not found / conflict | Check ID with `list` or `boot` |
