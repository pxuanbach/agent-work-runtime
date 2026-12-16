# Rules of Engagement

The agent-agnostic protocol for working in this repository. It applies to any automated agent and to humans using the CLI. The short version is in [AGENTS.md](AGENTS.md).

## 1. Knowledge model

| Kind | Folder | ID | Cadence & Statuses |
|---|---|---|---|
| Task: a work item to execute | `tasks/<T-ID>/index.md` | `T-0000` | `one-time` (default): `todo` -> `in_progress` -> `blocked` <-> `in_progress` -> `done`; `daily`: returns to `todo` after each day's completion with `last_run_at` |
| Decision: a technical or business choice | `decisions/` | `D-0000` | `review` -> `approved` or `deprecated` |

Each file is Markdown with OKF frontmatter (see [.harness/wiki/SCHEMA.md](.harness/wiki/SCHEMA.md)). The frontmatter and `summary` are enough to inspect state and dependencies. Read a full body only when working that item.

Newly created tasks use three base sections in exact order: `## Context`, `## Task`, `## Expected Output`, followed by append-only sections `## Plan` (`one-time` only), `## Unplanned Work` (optional), and `## Evidence` (final section).

## 2. Workflows by cadence

### One-time tasks (`cadence: one-time`)
1. **Author (`awr-task`):** creates `T-xxxx` with `## Context`, `## Task`, `## Expected Output`, applies the `awr-humanizer` editorial pass, registers any `review` decisions, validates, and stops (`Awaiting plan`).
2. **Plan (`awr-plan`):** reads the unplanned `one-time` task and approved decisions, escalates blockers if needed, records `## Plan` via `plan <T-ID> --plan-file <file>`, validates, and stops. Recording `## Plan` unlocks `/goal`.
3. **Execute (`awr-work`):**
   1. `boot --session <name> --json`: resume your own `in_progress` task, or `claim` a planned task from `ready_tasks` (or the `/goal` target).
   2. `show <T-ID>` and `show <D-ID>` for approved decisions only.
   3. Implement `## Plan` without altering `## Context`, `## Task`, `## Expected Output`, or `## Plan`.
   4. Record unexpected findings with `append <T-ID> --unplanned-file <file> --session <name>` and proof with `append <T-ID> --evidence-file <file> --session <name>`.
   5. Run `validate`, then `complete <T-ID> --session <name>` (transitions to `done`).

### Daily tasks (`cadence: daily`)
A `daily` task is evaluated strictly for today's local calendar date (`YYYY-MM-DD`), without backfilling missed earlier days or acting on future dates. It is due when `status` is `todo`, every `depends_on` decision is `approved`, and `last_run_at` is missing or falls on an earlier local calendar date (`YYYY-MM-DD`) than today.

1. `boot --session <name> --json`: check `due_daily_tasks` and `completed_today_daily`. If a task already ran today (`completed_today_daily`), lacks today's run proof (`has_run_proof: false`), or no daily tasks are due (`due_daily_tasks` empty), report that status to the user in the agent session instead of running.
2. For each due daily task, `awr-daily` claims it, plans internally, executes without asking follow-up questions in chat (or calls `propose-decision` and moves on if blocked), records dated proof (`append <T-ID> --evidence-file <file> --session <name>`, writing `tasks/<T-ID>/runs/YYYY-MM-DD.md`), runs `validate`, and runs `complete <T-ID> --session <name>`.
3. Completing a `daily` run updates `last_run_at`, appends `task.daily_completed`, clears the session lock, and returns the task to `todo`.

## 3. Compliance

- Tasks originate from humans. Do not invent tasks; create one with `new-task` only when a human asked for it.
- A task created with `--depends-on` on a decision that is not `approved` starts `blocked` and returns to `todo` when a human approves every such decision. A deprecated decision in `--depends-on` is kept in `links` only.
- Act **only** on decisions with status `approved`.
- Treat `review` decisions as unresolved questions, not as instructions.
- Treat `deprecated` decisions as history. Never follow them.
- If an approved decision conflicts with the task, do not choose between them yourself. Escalate (section 4).

## 4. Escalation

When information is missing, a choice is needed, or progress stalls:

1. Do not guess, and do not retry the same approach in a loop.
2. Run:
   ```sh
   node .harness/bin/harness.mjs propose-decision --task <T-ID> \
     --title "Short question" --summary "The question, in one line" \
     --body-file <temp.md> --session <name>
   ```
   This creates `D-xxxx` with status `review`, links it to the task both ways, adds it to the task's `depends_on`, and sets the task to `blocked`.
3. Move to another available task, or end the session if none remain.

A human resolves the decision in the web control plane:

- **Approve:** once all of the task's decisions are approved, the task returns to `in_progress` for its original session (or to `todo` if it was never claimed).
- **Deprecate:** the decision is removed from the task's `depends_on` (it stays in `links` as history), and the task resumes. Pick a different approach, or escalate again.

## 5. Gates the CLI enforces

| Rule | Exit code |
|---|---|
| `approve` / `deprecate` from the CLI is always refused | 3 |
| `plan` on a `daily`, `done`, or `in_progress` task is refused | 3 |
| `claim` only works on a `todo` task whose decisions are all approved, and not on a task held by another session | 3 |
| `complete` only works on an `in_progress` task | 3 |
| `complete` is refused while any `depends_on` decision is not `approved`, or any linked decision is still in `review` | 3 |
| `complete` is refused when `validate` fails | 1 |
| `complete` on a `one-time` task is refused when `## Plan` or `## Evidence` is missing or non-substantive | 3 |
| `complete` on a `daily` task is refused when dated proof for today (`runs/YYYY-MM-DD.md` or dated `## Evidence`) is missing | 3 |
| `complete` is refused when any section before `## Unplanned Work` / `## Evidence` (including `## Plan`) changed since `claim` | 3 |
| Overwriting, appending to, or deleting existing files in `.harness/master-prompts/` is refused | error |

## 6. Files the agent must not edit by hand

- Existing files in `.harness/master-prompts/**`: authoritative specification, immutable (creating new files is allowed only when explicitly requested by a human).
- `.harness/wiki/index.md` and `.harness/wiki/log.md`: generated by `reindex`.
- `.harness/events/events.jsonl`: append-only, written by the CLI and server.

If you edit a task or decision body by hand, run `validate` and then `reindex`. Never edit the base sections or `## Plan` of a claimed task: use `plan` before `claim`, and `append` for `## Unplanned Work` and `## Evidence`. Optional evidence images go in `tasks/<T-ID>/` or `tasks/<T-ID>/assets/` and are referenced relatively, e.g. `![alt](assets/shot.png)`.

## 7. Events

Each lifecycle transition appends one line to `.harness/events/events.jsonl`:

`task.created`, `task.planned`, `task.claimed`, `task.blocked`, `task.unblocked`, `task.completed`, `task.daily_completed`, `decision.created`, `decision.approved`, `decision.deprecated`.

`reindex` also adds any missing events for files edited by hand. Metrics are computed from this log.
