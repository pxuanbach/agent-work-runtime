# Agent Session Boot

This repository is run by the **Workspace Work Runtime**. Any agent working here follows the protocol below at the start of **every** session. Full rules: [PROTOCOL.md](PROTOCOL.md).

All commands are run from the repository root:

```sh
node .harness/bin/harness.mjs <command> [--json]
```

## Every session, in order

1. **Boot.** Run `node .harness/bin/harness.mjs boot --session <your-session-name> --json`.
   Read only this summary. Do not open every file in `tasks/` or `decisions/`.
2. **Consult approved decisions.** Every `/awr-` skill starts here, whether or not it touches a task. Read `approved_decisions` from `boot`, choose the ones whose rule governs your kind of work (the harness does not choose for you; leave out a decision that only settles another task's case; decisions a human attached to a task are mandatory), then declare them:
   `consult --session <name> [--task <T-ID>] --decisions <D-ids>` (or `--none --reason "<why none applies>"`).
   It prints the full text of the chosen decisions. Follow them: declaring is evidence of review and does not replace following. `new-task`, `plan` and `claim` are refused without your session's declaration. If `append` or `boot` warns that a chosen decision changed, or a new one was approved, review and run `consult` again: `complete` is refused until you do.
3. **Pick one task.**
   - If you have a task `in_progress` under your session name, resume it.
   - For **daily** work (`awr-daily`): check `due_daily_tasks` for today's local `YYYY-MM-DD` only (ignore missed past days and future days). If not run today, run as usual; if already run today (`completed_today_daily`), missing today's run proof (`has_run_proof: false`), or no daily tasks are due, report back to the user in the session instead of running.
   - For **one-time** work (`awr-work`): select a planned task from `ready_tasks` (or an assigned `/goal` task). If a `one-time` task lacks `## Plan`, record it first via `awr-plan` (`plan <T-ID> --plan-file -` via `stdin`, or `--plan-file <file>`).
   - Claim it with `claim <T-ID> --session <name>`. If nothing is due or ready, end the session.
4. **Read narrowly.** Run `show <T-ID>` for your active task. The decisions you declared were printed by `consult`; use `show <D-ID>` to re-read one. For lessons (advisory experience from past work), run `lessons --task <T-ID>`, `show <L-ID>` for the ones that fit, and record the ones you apply with `use-lessons <T-ID> --lessons <L-ids> --session <name>` (or `--none`). Lessons never replace approved decisions.
5. **Work.** Follow the recorded `## Plan` (on `one-time` tasks) and approved decisions only. Ignore decisions in `review` or `deprecated`.
6. **If blocked, unsure, or the work needs a rule no decision covers, escalate. Do not guess and do not retry in a loop.**
   `propose-decision --task <T-ID> --title "..." --summary "..." --body "..." --session <name>`
   A decision is a general rule, not a ruling on one task: word it so later tasks can follow it. A question that concerns only this task goes to the human in the session, and the answer into the task. If nobody can answer, propose it with a summary that starts with `<T-ID> only:` (PROTOCOL.md section 3).
   This creates a `review` decision and marks your task `blocked`. Then move to another task, or end the session.
7. **Finish.** Record proof with `append <T-ID> --evidence-file - --worker "<model name> <effort>" --session <name>` (`--worker` writes the `Worker:` line of the evidence: the model you run as and its effort level) via `stdin` (or `--evidence-file <file>`; writes `## Evidence` for `one-time` tasks or `tasks/<T-ID>/runs/YYYY-MM-DD.md` for `daily` tasks; `--unplanned-file -` for unexpected findings). Distil what the task taught into advisory lessons with `propose-lesson --task <T-ID> --title "..." --summary "..." --body-file - --session <name>` (always `review`; it does not block you). Then run `validate`, then `complete <T-ID> --worker "<model name> <effort>" --session <name>` (it records `worker_model`/`worker_effort` in the task frontmatter and records `## Decisions Applied` in the task for the human reviewer). A non-zero exit code means the gate refused: read the message and fix the cause.

## Hard rules

- Follow the relevant approved decisions in all work (task content, plans, code, evidence), in every `/awr-` skill. A `consult` declaration records that you reviewed them; it never replaces following them. Humans check your output against the list in `## Decisions Applied`.
- Never approve or deprecate a decision or a lesson, and never promote a lesson to a decision. Only a human can, from the web control plane. The CLI rejects `approve`/`deprecate` with exit code 3. Lessons are advisory: act on approved ones only as experience to weigh, never as rules.
- Never archive a task. Only a human can, from the web control plane; the CLI rejects `archive` with exit code 3. An `archived` task is closed for good: never resume it.
- Label every task you author with `--task-type` and `--project` (lowercase slugs; reuse the labels `boot` lists) so lessons can be matched to similar work later.
- Never create tasks on your own initiative. Tasks come from humans. Use `new-task` only when a human asked you to, via the `awr-task` skill (`.agents/skills/awr-task/`, also visible as `.claude/skills/`). It authors the three-section task (`## Context`, `## Task`, `## Expected Output`), runs the `awr-humanizer` pass, validates, and stops.
- Never rewrite `## Context`, `## Task`, `## Expected Output`, or `## Plan` once claimed. Add `## Unplanned Work` / `## Evidence` only through `append` (`## Decisions Applied` is written by `complete`, never by you); record `## Plan` on `one-time` tasks only through `plan`.
- Never edit, overwrite, move or delete existing files in `.harness/master-prompts/`. Those files are the authoritative specification. Creating a new file there is only allowed when a human explicitly asks you to. The one exception is `index.md`, which the `harness-warden` skill (and only it) maintains: it appends a row per new prompt and ticks Done after verification.
- Never hand-edit `.harness/wiki/index.md`, `.harness/wiki/log.md` or `.harness/events/events.jsonl`. They are maintained by the CLI.
- Change task/decision status only through CLI commands, so events and the index stay in sync.
- Harness artifacts & documents should be written in English.
- Save material extracted from external sources for a task (video, frames, audio analysis, metadata) in `tasks/<T-ID>/references/`, never only in a session scratchpad or `.temp/` (PROTOCOL.md section 6).
- Changes to the harness itself (`.harness/` code, server, web UI, tests, `AGENTS.md`, `PROTOCOL.md`, `README.md`, `SCHEMA.md`, the `awr-*` skills) go through the `harness-warden` skill (`.agents/skills/harness-warden/`). It reviews the request against the architecture and invariants before any edit, then implements, verifies and refreshes its install bundle. It is also how AWR is installed in a new workspace.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | OK |
| 1 | Validation failed |
| 2 | Usage error |
| 3 | Gate violation (rule refused the transition) |
| 4 | Not found / conflict |
