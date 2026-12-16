# Agent Session Boot

This repository is run by the **Workspace Work Runtime**. Any agent working here follows the protocol below at the start of **every** session. Full rules: [PROTOCOL.md](PROTOCOL.md).

All commands are run from the repository root:

```sh
node .harness/bin/harness.mjs <command> [--json]
```

## Every session, in order

1. **Boot.** Run `node .harness/bin/harness.mjs boot --session <your-session-name> --json`.
   Read only this summary. Do not open every file in `tasks/` or `decisions/`.
2. **Pick one task.**
   - If you have a task `in_progress` under your session name, resume it.
   - For **daily** work (`awr-daily`): check `due_daily_tasks` for today's local `YYYY-MM-DD` only (ignore missed past days and future days). If not run today, run as usual; if already run today (`completed_today_daily`), missing today's run proof (`has_run_proof: false`), or no daily tasks are due, report back to the user in the session instead of running.
   - For **one-time** work (`awr-work`): select a planned task from `ready_tasks` (or an assigned `/goal` task). If a `one-time` task lacks `## Plan`, record it first via `awr-plan` (`plan <T-ID> --plan-file <file>`).
   - Claim it with `claim <T-ID> --session <name>`. If nothing is due or ready, end the session.
3. **Read narrowly.** Run `show <T-ID>` for your active task, then `show <D-ID>` only for the **approved** decisions it links to or depends on.
4. **Work.** Follow the recorded `## Plan` (on `one-time` tasks) and approved decisions only. Ignore decisions in `review` or `deprecated`.
5. **If blocked or unsure, escalate. Do not guess and do not retry in a loop.**
   `propose-decision --task <T-ID> --title "..." --summary "..." --body "..." --session <name>`
   This creates a `review` decision and marks your task `blocked`. Then move to another task, or end the session.
6. **Finish.** Record proof with `append <T-ID> --evidence-file <file> --session <name>` (writes `## Evidence` for `one-time` tasks or `tasks/<T-ID>/runs/YYYY-MM-DD.md` for `daily` tasks; `--unplanned-file` for unexpected findings). Then run `validate`, then `complete <T-ID> --session <name>`. A non-zero exit code means the gate refused: read the message and fix the cause.

## Hard rules

- Never approve or deprecate a decision. Only a human can, from the web control plane. The CLI rejects `approve`/`deprecate` with exit code 3.
- Never create tasks on your own initiative. Tasks come from humans. Use `new-task` only when a human asked you to, via the `awr-task` skill (`.agents/skills/awr-task/`, also visible as `.claude/skills/`). It authors the three-section task (`## Context`, `## Task`, `## Expected Output`), runs the `awr-humanizer` pass, validates, and stops.
- Never rewrite `## Context`, `## Task`, `## Expected Output`, or `## Plan` once claimed. Add `## Unplanned Work` / `## Evidence` only through `append`; record `## Plan` on `one-time` tasks only through `plan`.
- Never edit, overwrite, move or delete existing files in `.harness/master-prompts/`. Those files are the authoritative specification. Creating a new file there is only allowed when a human explicitly asks you to.
- Never hand-edit `.harness/wiki/index.md`, `.harness/wiki/log.md` or `.harness/events/events.jsonl`. They are maintained by the CLI.
- Change task/decision status only through CLI commands, so events and the index stay in sync.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | OK |
| 1 | Validation failed |
| 2 | Usage error |
| 3 | Gate violation (rule refused the transition) |
| 4 | Not found / conflict |
