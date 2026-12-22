# Workspace Work Runtime

A local harness that lets any agent work in this repository across sessions without losing context and without acting on unapproved decisions.

- **Knowledge:** `tasks/`, `decisions/` (binding) and `lessons/` (advisory), stored as Markdown with OKF frontmatter.
- **CLI:** deterministic state transitions, gates, and exit codes in `.harness/`.
- **Rules:** [AGENTS.md](AGENTS.md) and [PROTOCOL.md](PROTOCOL.md).
- **Control plane:** a local website where humans create tasks, approve decisions, inspect `/goal` handoffs, and view metrics.

Requirements: Node.js 22 or later (tested on 24). No install step, no external dependencies, no database, no build.

## Start the control plane

```sh
node .harness/server.mjs
```

Open <http://localhost:4317/>. Use `--port N` or the `HARNESS_PORT` variable to change the port. `node .harness/bin/harness.mjs serve` does the same.

The web UI can:
- create a new `one-time` or `daily` task using the three-section prompt (`## Context`, `## Task`, `## Expected Output`)
- filter tasks by status (`todo` / `in_progress` / `blocked` / `done` / `archived`) and cadence (`one-time` / `daily`), with `DAILY` and `DUE TODAY` / `DONE TODAY` chips
- show a **Waiting for Approval** list with **Approve** / **Deprecate** buttons, plus approved and deprecated lists
- archive a task that will not be finished (failed or abandoned), with a required reason; this is final, and the task does not count as completed
- show a **Lessons** tab where a human approves a proposed lesson, marks one outdated, or promotes an approved lesson to a decision in `review`, filtered by task type and project; lessons are always tagged `ADVISORY`
- show any item as rendered Markdown, with clickable `T-`/`D-`/`L-` links, backlinks, and recent daily run logs
- gate **Handoff · `/goal`** on `one-time` tasks (`Awaiting plan` until `## Plan` is recorded; copy-ready `/goal` once planned, or blocked cue if decisions await approval) and show daily status (`Due today` / `Completed today` / `Blocked`) on `daily` tasks
- show one-time completions and daily runs per day, week, and month, plus decision counts by status

## CLI

```sh
node .harness/bin/harness.mjs <command> [options] [--json]
```

| Command | What it does |
|---|---|
| `boot [--session S]` | Compact work state: approved decisions, in-progress, due daily today, ready one-time, and blocked tasks, plus lesson counts, the task type and project labels in use, and `relevant_lessons` per task |
| `list [--type task\|decision\|lesson] [--status S] [--cadence one-time\|daily]` | Metadata-only listing |
| `consult --session S [--task T-ID] (--decisions D-1,D-2 \| --none --reason R)` | Declare which approved decisions you apply (the first step of every `/awr-` skill). Prints their full text and records a `decisions.consulted` event. `new-task`, `plan`, and `claim` are refused without it; `complete` is refused if a declared decision changed since. `complete` writes `## Decisions Applied` for the reviewer |
| `show <ID>` | Full file for one item |
| `new-task --title T --summary S [--cadence one-time\|daily] [--task-type X] [--project Y] [--tags a,b] [--links ..] [--depends-on ..] [--body B \| --body-file F]` | Create a task with `## Context`, `## Task`, `## Expected Output` (`blocked` if `--depends-on` has unapproved decisions) |
| `plan <T-ID> (--plan T \| --plan-file F) [--session S]` | Write or update `## Plan` on a `one-time` task without modifying base sections (unlocks `/goal`) |
| `goal <T-ID>` | Print the copy-ready `/goal` prompt (planned `one-time` tasks), `Awaiting plan`, or `daily` run status |
| `claim <T-ID> --session S` (alias `start`) | `todo` -> `in_progress`, recording session, timestamp, and `spec_sha256` (includes `## Plan`) |
| `propose-decision --task <T-ID> --title T --summary S [--body B \| --body-file F]` | New `review` decision, linked both ways; task -> `blocked` |
| `propose-lesson --task <T-ID> --title T --summary S [--body B \| --body-file F] [--task-type X] [--project Y]` | New advisory `review` lesson distilled from a task that is `in_progress` or `done`; it does not block the task and has no effect until a human approves it |
| `lessons [--task T-ID \| --task-type X --project Y] [--limit N]` | Approved lessons relevant to a task or labels, best match first (advisory) |
| `use-lessons <T-ID> (--lessons L-1,L-2 \| --none) --session S` | Declare which approved lessons you read and apply; recorded as a `lessons.consulted` event, never a gate |
| `append <T-ID> --evidence-file F [--worker "<model> <effort>"] \| --unplanned-file F` | Append `## Unplanned Work` / `## Evidence` (or dated `runs/YYYY-MM-DD.md` for `daily` tasks). `--worker` writes a `Worker: <model name> <effort>` line at the top of the evidence; `append` warns when it is missing |
| `complete <T-ID> [--worker "<model> <effort>"] [--session S]` | Records `worker_model` / `worker_effort` in the task frontmatter (from `--worker`, else the evidence `Worker:` line; warns if neither). `one-time`: `in_progress` -> `done` (needs `## Plan` + `## Evidence`); `daily`: updates `last_run_at`, clears lock, returns to `todo` |
| `validate` | Check OKF fields, enums, section ordering, IDs, and cross-links |
| `reindex` | Rebuild `.harness/wiki/index.md` and `log.md`, and add missing events |
| `metrics` | Completion counts, daily run counts, and decision counts |
| `approve` / `deprecate` | Always refused (exit 3), for decisions and lessons. Human-only actions in the web UI |
| `archive` | Always refused (exit 3). A human archives a task in the web UI |

The session name can also come from the `HARNESS_SESSION` environment variable. Pass `-` to any `--*-file` flag (`--body-file`, `--plan-file`, `--evidence-file`, `--unplanned-file`) to read UTF-8 text from `stdin`.

### Exit codes

| Code | Meaning | Example |
|---|---|---|
| 0 | OK | `boot` |
| 1 | Validation failed | `validate` with a missing `summary`; `complete` while validation fails |
| 2 | Usage error | `claim` without `--session`; `new-task` missing required three-section headings |
| 3 | Gate violation | `complete` without `## Plan` / `## Evidence`; `plan` on a `daily` task; any CLI `approve` |
| 4 | Not found / conflict | `show T-9999` |

## Starting state

The repository ships with no tasks and no events. Tasks come from humans via the web UI (**New task**) or `new-task` (`awr-task`). Decisions appear when an agent or author calls `propose-decision`, and only humans approve them. Lessons appear when an agent calls `propose-lesson` after finishing work, and only humans approve them; they stay advisory until a human promotes one to a decision (see PROTOCOL section 9).

## End-to-end walkthrough

Works the same in PowerShell, cmd, and POSIX shells. Run one line at a time on a scratch copy or delete created files afterwards.

```sh
node .harness/bin/harness.mjs new-task --title "Export metrics as CSV" --summary "Print completions per day as CSV"
node .harness/bin/harness.mjs goal T-0001
node .harness/bin/harness.mjs plan T-0001 --plan "1. Format daily counts as CSV. 2. Add unit test."
node .harness/bin/harness.mjs goal T-0001
node .harness/bin/harness.mjs claim T-0001 --session demo
node .harness/bin/harness.mjs propose-decision --task T-0001 --title "CSV report format" --summary "Every CSV report is UTF-8, comma-separated, and starts with a header row." --session demo
node .harness/bin/harness.mjs complete T-0001 --session demo
```

The first `goal` reports `Awaiting plan`; after `plan`, `goal` emits the `/goal` prompt. `complete` exits 3 while `D-0001` is in `review`. Approve `D-0001` in the web UI under **Waiting for Approval**, then:

```sh
node .harness/bin/harness.mjs append T-0001 --evidence "Ran node --test: all passed" --session demo
node .harness/bin/harness.mjs validate
node .harness/bin/harness.mjs complete T-0001 --session demo
```

Both `validate` and `complete` exit 0.

## Layout

```
AGENTS.md, PROTOCOL.md, README.md   neutral agent boot instructions and docs
.agents/skills/                     shared agent skills (awr-humanizer, awr-task, awr-plan, awr-daily, awr-work, harness-warden)
.claude -> .agents                  symlink so agents share one skills folder
tasks/<T-ID>/index.md               one directory per task (OKF), plus assets/, references/ and runs/YYYY-MM-DD.md
decisions/                          decision files (OKF, binding)
lessons/                            lesson files (OKF, advisory, human-approved)
.harness/
  master-prompts/                   authoritative specification (read-only to all tooling)
  bin/harness.mjs                   CLI
  lib/                              shared core (parser, store, validate, lifecycle, lessons, goal, sections, wiki, events, metrics)
  server.mjs                        local HTTP server (127.0.0.1 only)
  web/                              vanilla HTML/CSS/JS control plane
  wiki/                             index.md, log.md (generated) and SCHEMA.md
  events/events.jsonl               append-only lifecycle event log
  tests/                            node:test suite
```

## Tests

```sh
node --test ".harness/tests/*.test.mjs"
```

The tests run against temporary workspaces built by the tests themselves (via `HARNESS_ROOT`). They never read or modify `tasks/` and `decisions/`.

## Shared skills and the `.claude` link

Skills live in `.agents/skills/`:
- `awr-humanizer`: strips AI prose habits without changing facts, paths, commands, IDs, or YAML.
- `awr-task`: captures cadence (`one-time` or `daily`), authors the three-section task prompt, runs `awr-humanizer`, registers review decisions, validates, and stops.
- `awr-plan`: inspects an unplanned `one-time` task, escalates blockers if needed, writes `## Plan` via `plan`, and unlocks `/goal`.
- `awr-daily`: boots a session and runs all due `daily` tasks end-to-end with dated proof.
- `awr-work`: executes a planned `one-time` task strictly following `## Plan` and approved decisions.
- `harness-warden`: owns the harness itself. Every change to the CLI, core, server, web UI, tests, docs, or skills goes through it: it reviews the request against the architecture and invariants, implements, verifies, and refreshes its bundle. Its `scripts/init.mjs --target <dir>` installs AWR in another workspace, and `scripts/check.mjs` reports health and drift.

`.claude` is a symlink to `.agents`, so agents reading either directory share the same skills. Recreate it after a fresh clone if your OS did not keep it: `mklink /D .claude .agents` (Windows, Developer Mode on or an elevated shell) or `ln -s .agents .claude` (macOS/Linux). Because the link covers the whole folder, a local `settings.local.json` inside it is git-ignored.
