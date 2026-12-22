# Rules of Engagement

The agent-agnostic protocol for working in this repository. It applies to any automated agent and to humans using the CLI. The short version is in [AGENTS.md](AGENTS.md).

## 1. Knowledge model

| Kind | Folder | ID | Cadence & Statuses |
|---|---|---|---|
| Task: a work item to execute | `tasks/<T-ID>/index.md` | `T-0000` | `one-time` (default): `todo` -> `in_progress` -> `blocked` <-> `in_progress` -> `done`; `daily`: returns to `todo` after each day's completion with `last_run_at`; both: any open status -> `archived` (final, human only) |
| Decision: a technical or business choice | `decisions/` | `D-0000` | `review` -> `approved` or `deprecated` |
| Lesson: advisory knowledge distilled from finished work (section 9) | `lessons/` | `L-0000` | `review` -> `approved` or `deprecated` (shown as outdated); `approved` -> `deprecated` when it goes stale |

Each file is Markdown with OKF frontmatter (see [.harness/wiki/SCHEMA.md](.harness/wiki/SCHEMA.md)). The frontmatter and `summary` are enough to inspect state and dependencies. Read a full body only when working that item.

Newly created tasks use three base sections in exact order: `## Context`, `## Task`, `## Expected Output`, followed by append-only sections `## Plan` (`one-time` only), `## Unplanned Work` (optional), `## Decisions Applied` (written by `complete`, never by the agent), and `## Evidence` (final section).

## 2. Workflows by cadence

### One-time tasks (`cadence: one-time`)
1. **Author (`awr-task`):** first runs `boot` and `consult` (Consult approved decisions), then creates `T-xxxx` with `## Context`, `## Task`, `## Expected Output`, applies the `awr-humanizer` editorial pass, registers any `review` decisions (including human-selected system decision candidates via `propose-decision`, which block `T-xxxx` until a human approves them in the web control plane), validates, and stops (`Awaiting plan` or `Blocked`).
2. **Plan (`awr-plan`):** first runs `boot` and `consult --task <T-ID>` (Consult approved decisions), reads the unplanned `one-time` task, escalates blockers if needed, records `## Plan` via `plan <T-ID> --plan-file -` from `stdin` (or a scratch file in `.temp/` as fallback; the CLI writes `Decisions applied:` at the top of the plan from the declaration), validates, and stops. Recording `## Plan` unlocks `/goal`.
3. **Execute (`awr-work`):**
   1. **Consult approved decisions:** `boot --session <name> --json`, read the approved summaries, then `consult --session <name> --task <T-ID> --decisions <D-ids>` (or `--none --reason "..."`). Decisions attached to the task must be included.
   2. Resume your own `in_progress` task, or `claim` a planned task from `ready_tasks` (or the `/goal` target).
   3. `show <T-ID>`. The declared decisions were printed by `consult`.
   4. Implement `## Plan` and the declared decisions without altering `## Context`, `## Task`, `## Expected Output`, or `## Plan`.
   5. Record unexpected findings with `append <T-ID> --unplanned-file - --session <name>` and proof with `append <T-ID> --evidence-file - --worker "<model name> <effort>" --session <name>` via `stdin` (or a scratch file in `.temp/` as fallback). `append` warns if a declared decision changed.
   6. Run `validate`, then `complete <T-ID> --worker "<model name> <effort>" --session <name>` (transitions to `done`, writes `## Decisions Applied`, and records `worker_model` / `worker_effort` in the task frontmatter; without `--worker` it reads the evidence `Worker:` line and warns if none).

### Daily tasks (`cadence: daily`)
A `daily` task is evaluated strictly for today's local calendar date (`YYYY-MM-DD`), without backfilling missed earlier days or acting on future dates. It is due when `status` is `todo`, every `depends_on` decision is `approved`, and `last_run_at` is missing or falls on an earlier local calendar date (`YYYY-MM-DD`) than today.

1. **Consult approved decisions:** `boot --session <name> --json`, read the approved summaries, and `consult --session <name> --task <T-ID> ...` for each task you will run. Then check `due_daily_tasks` and `completed_today_daily`. If a task already ran today (`completed_today_daily`), lacks today's run proof (`has_run_proof: false`), or no daily tasks are due (`due_daily_tasks` empty), report that status to the user in the agent session instead of running.
2. For each due daily task, `awr-daily` declares its decisions, claims it, plans internally, executes without asking follow-up questions in chat (or calls `propose-decision` and moves on if blocked), records dated proof (`append <T-ID> --evidence-file - --worker "<model name> <effort>" --session <name>` via `stdin`, or a scratch file in `.temp/`, writing `tasks/<T-ID>/runs/YYYY-MM-DD.md`), runs `validate`, and runs `complete <T-ID> --session <name>`.
3. Completing a `daily` run writes `## Decisions Applied` into `runs/YYYY-MM-DD.md`, updates `last_run_at`, appends `task.daily_completed`, clears the session lock, and returns the task to `todo`.

## 3. Compliance

- Tasks originate from humans. Do not invent tasks; create one with `new-task` only when a human asked for it.
- A task created with `--depends-on` on a decision that is not `approved` starts `blocked` and returns to `todo` when a human approves every such decision. A deprecated decision in `--depends-on` is kept in `links` only.
- Act **only** on decisions with status `approved`.
- **Consult first.** Every `/awr-` skill starts with Consult approved decisions: read the `boot` summaries, choose the relevant approved decisions yourself (the harness never infers relevance, and every approved decision applies to the whole workspace), and declare them with `consult --session <name> [--task <T-ID>] --decisions <D-ids>` or `--none --reason "<why>"`. Decisions a human attached to a task (`depends_on` / `links`) cannot be left out. `consult` returns the full text of the chosen decisions.
- **Follow what you declared.** Declaring is evidence of review, not a substitute for following. Task content, plans, code and evidence must comply. Humans check this against the `## Decisions Applied` section.
- A declaration belongs to the session that made it. Another session, or a session without an identity, cannot use it.
- If the work needs a rule no decision covers, escalate with `propose-decision` (section 4). Never invent a rule.
- Treat `review` decisions as unresolved questions, not as instructions.
- Treat `deprecated` decisions as history. Never follow them.
- If an approved decision conflicts with the task, do not choose between them yourself. Escalate (section 4).

### Decisions are general rules

A decision is a general rule for how the harness and its agents work, across tasks and use cases. It is not a ruling on one task. Test it: with every task ID, file, model and date removed, it still tells a later session what to do and why.

- **Choosing:** declare a decision when the rule it states governs the kind of work you are doing, whatever task it came from. An older decision that settles one task's case binds only that task; leave it out elsewhere. Decisions attached to your task stay mandatory.
- **Proposing:** write the title and summary as a general rule. The case that raised it goes in the body as context.
- **Not a decision:** a missing fact, a preference or a one-time permission for one task. Ask the human in the session and record the answer in the task (the body while authoring, `## Plan` while planning, `## Unplanned Work` once claimed).
- **Last resort:** when such a question blocks the task and nobody can answer now, propose it anyway so the task is `blocked` and not guessed. Start its summary with `<T-ID> only:` so other sessions leave it out.

| Too specific | General rule |
|---|---|
| "Allow three model files for this trial?" | "Agents download large files or install software only with the human's explicit permission." |
| "How should T-0003 be closed?" | "Only a human ends a task without completing it, and the record says why." |

## 4. Escalation

When information is missing, a choice is needed, or progress stalls:

1. Do not guess, and do not retry the same approach in a loop. If the question concerns only this task and a human is in the session, ask there and record the answer (section 3).
2. Otherwise propose the general rule that would settle it. Run:
   ```sh
   node .harness/bin/harness.mjs propose-decision --task <T-ID> \
     --title "<general rule>" --summary "<the rule, in one line>" \
     --body-file - --session <name>
   ```
   (Pass `-` to any `--*-file` flag to read UTF-8 text from `stdin`, or use a scratch file in `.temp/`.)
   This creates `D-xxxx` with status `review`, links it to the task both ways, adds it to the task's `depends_on`, and sets the task to `blocked`.
3. Move to another available task, or end the session if none remain.

A human resolves the decision in the web control plane:

- **Approve:** once all of the task's decisions are approved, the task returns to `in_progress` for its original session (or to `todo` if it was never claimed).
- **Deprecate:** the decision is removed from the task's `depends_on` (it stays in `links` as history), and the task resumes. Pick a different approach, or escalate again.

A human can also close a task that will not be finished, with **Archive** in the web control plane and a reason. `archived` is final: the task cannot be planned, claimed, appended to or completed, a later decision does not reopen it, and it does not count as completed. Its files, evidence and references stay. If the human tells you to stop a task for good, stop work and ask them to archive it.

## 5. Gates the CLI enforces

| Rule | Exit code |
|---|---|
| `approve` / `deprecate` / `archive` from the CLI is always refused | 3 |
| `consult --task`, `plan`, `claim`, `append`, `propose-decision` and `complete` on an `archived` task are refused | 3 |
| `propose-decision` with `--approved` or `--human-confirmed` is refused (decisions always start in `review`) | 3 |
| `propose-lesson` with `--approved` or `--human-confirmed` is refused (lessons always start in `review`); so is a source task that is `todo` or `blocked`, archived without ever being claimed, or held by another session | 3 |
| `propose-lesson` without a `task_type` and a `project` (from the flags or the source task) | 2 |
| `use-lessons` of a lesson that is not `approved` (review or outdated), or on a task held by another session | 3 |
| `new-task`, `plan`, and a fresh `claim` are refused when the session has not declared decisions with `consult` (or has no identity), or when its declaration omits a decision attached to the task. Applies only when approved decisions exist; the web UI creating tasks is exempt | 3 |
| `consult` of a `review` or `deprecated` decision, `--none` without a real reason, or `--none` on a task with attached decisions is refused | 3 |
| `complete` is refused when the session has no declaration, or a declared decision was edited (content, ignoring whitespace) or removed, or a new decision was approved since. While work is in progress these are warnings only (`append`, `boot`, resumed `claim`) | 3 |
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
- Lessons in `lessons/`: created only by `propose-lesson`, never edited by an agent, approved or retired only by a human in the web control plane.

If you edit a task or decision body by hand, run `validate` and then `reindex`. Never edit the base sections or `## Plan` of a claimed task: use `plan` before `claim`, and `append` for `## Unplanned Work` and `## Evidence`. Never write `## Decisions Applied` yourself: `complete` writes it from your `consult` declaration. Optional evidence images go in `tasks/<T-ID>/` or `tasks/<T-ID>/assets/` and are referenced relatively, e.g. `![alt](assets/shot.png)`.

Material extracted from an external source for a task (downloaded media, frames, audio analysis, metadata) goes in `tasks/<T-ID>/references/` with a `README.md` naming the source, not in a session scratchpad or `.temp/`, so later sessions can use it. Before the task ID exists (`awr-task`), stage it in `.temp/<session>/` and move it right after `new-task`. Layout rules: [SCHEMA.md](.harness/wiki/SCHEMA.md).

## 7. Events

Each lifecycle transition appends one line to `.harness/events/events.jsonl`:

`task.created`, `task.planned`, `task.claimed`, `task.blocked`, `task.unblocked`, `task.completed`, `task.daily_completed`, `task.archived`, `decision.created`, `decision.approved`, `decision.deprecated`, `decisions.consulted`, `lesson.created`, `lesson.approved`, `lesson.deprecated`, `lessons.consulted`.

`task.archived` carries the previous status and the human's reason.

`decisions.consulted` is the declaration: session, optional task, chosen decisions with content hashes, the approved set at that moment, and the reason when none applies. `task.planned`, `task.completed` and `task.daily_completed` carry `decisions_applied`.

`lessons.consulted` is the agent's advisory declaration of the approved lessons it read and applies (task, session, lessons with content hashes). No gate reads it.

`reindex` also adds any missing events for files edited by hand. Metrics are computed from this log.

## 8. Changing and installing the harness

The harness (`.harness/` code, server, web UI, tests, `AGENTS.md`, this file, `README.md`, `SCHEMA.md`, the `awr-*` skills) is changed only through the `harness-warden` skill. Harness maintenance is not task work: it does not go through `tasks/`, but approved decisions still bind it.

1. **Review first.** Map the request to components, check it against the invariants in `.agents/skills/harness-warden/references/architecture.md`, the master prompts, and the approved decisions, and give a verdict (`COMPATIBLE`, `COMPATIBLE WITH ADJUSTMENTS`, `BREAKS ARCHITECTURE`) before any edit. A change that breaks an invariant waits for the human: a new master prompt or a changed decision.
2. **Change together.** Code, docs, skills, and tests that describe the same behavior change in one pass.
3. **Verify.** The test suite, `validate`, and `scripts/check.mjs` all pass.
4. **Refresh the bundle.** `scripts/snapshot.mjs` copies the verified harness into the skill, so `scripts/init.mjs` installs the current version in other workspaces.

To install AWR in another workspace, run `node .agents/skills/harness-warden/scripts/init.mjs --target <dir>` (add `--seed-decisions` to add D-0001/D-0002 in `review`).

## 9. Lessons (advisory knowledge)

Lessons carry what finished work taught across tasks, so a later session on the same kind of work or the same project starts with more understanding. They are **advisory**: a lesson never binds an agent and never blocks a task. Only decisions bind.

| | Decision (`D-`) | Lesson (`L-`) |
|---|---|---|
| Meaning | a general rule that binds work across tasks | experience to consider |
| Agent behaviour | follow it, declare it with `consult` | read it, apply it if it fits, optionally declare it with `use-lessons` |
| Gates | attached decisions are mandatory; `complete` checks the declaration | none: no lesson blocks `claim`, `plan` or `complete` |
| Created by | `propose-decision` (blocks the task) | `propose-lesson` (does not touch the task) |
| Approved or retired by | a human, web only | a human, web only |
| Binding step | approval | a human **promotes** an approved lesson to a decision (a new `review` decision) |

**Labels.** `task_type` (kind of work, such as `research` or `coding`) and `project` (project or workspace the task belongs to) are lowercase slugs. The agent that authors a task sets them with `new-task --task-type X --project Y`, reusing the values `boot` lists under labels in use so variants do not multiply. Lessons carry the same two labels. A task without labels stays valid; its lessons then take labels from `propose-lesson --task-type --project`.

**Using the library while working.**
1. `boot` shows each task's `relevant_lessons` (up to 5 ids, best match first) and the labels in use.
2. `lessons --task <T-ID>` (or `--task-type X --project Y`, `--limit N`) lists approved lessons ranked: both labels match, then project only, then task type only. `show <L-ID>` reads one. `review` and outdated lessons never appear as current knowledge.
3. `use-lessons <T-ID> --lessons L-1,L-2 --session <name>` (or `--none`) records which lessons you apply. Only approved lessons can be declared. It is evidence for the reviewer, not a gate.
4. Before `complete`, distil what the task taught into lessons with `propose-lesson --task <T-ID> --title T --summary S --body-file - --session <name>`: one transferable lesson each (what to do or avoid, and when). A lesson proposed from a task that is `in_progress` or `done` starts in `review` and has no effect until a human approves it.
5. A human reviews lessons in the web control plane (**Lessons** tab): **Approve**, **Mark outdated** (a review lesson is rejected, an approved one is retired when it goes stale), and, for an approved lesson, **Promote to decision**. Promotion creates a decision in `review` that links the lesson; it binds only after a human approves that decision.

**Why this differs from harness2.** harness2 keeps a persistent per-domain experience library (`EXPERIENCE.md` entries with a cue, lesson, evidence and confidence, plus an `INDEX.md`) that the next refinement session reads. AWR keeps the idea of reusable, retrievable, per-domain experience and changes who is in control:

- A human approves every lesson. In harness2 a model distils and adopts entries; here an agent can only propose.
- Lessons are advisory and decisions bind. harness2 feeds entries into its optimiser; AWR agents decide for themselves whether a lesson applies.
- No self-modifying loop, no model acting as judge or selector, and no parallel rollouts. Nothing in the library edits harness code.
- Retrieval is narrow and deterministic: label match and a small limit, not the whole library each session.
- Outdated lessons are retired by a human and stay as history.
