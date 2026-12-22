# AWR harness architecture (knowledge base)

The map harness-warden reviews every change against. It says where things live, which rules hold the design together, and which files must change together. It does not copy the rules themselves: the source of truth stays in `PROTOCOL.md`, `.harness/wiki/SCHEMA.md` and `.harness/master-prompts/`. Re-read those when a change touches the area they cover.

## Contents

1. Layers
2. Component map
3. Invariants (what a change must not break)
4. Sync pairs (files that must change together)
5. Lifecycle at a glance
6. Master prompts history

## 1. Layers

```
Humans ── web control plane (.harness/server.mjs + .harness/web/)  ── approve/deprecate decisions and lessons, promote lessons, create and archive tasks, metrics
Agents ── skills (.agents/skills/awr-*) ── CLI (.harness/bin/harness.mjs) ──┐
                                                                         ▼
                                  core (.harness/lib/*.mjs): lifecycle gates, consult gate, store, validate, wiki, events
                                                                         ▼
                              data: tasks/<T-ID>/index.md, decisions/D-xxxx-slug.md, lessons/L-xxxx-slug.md (OKF Markdown)
                              derived: .harness/wiki/index.md, log.md; append-only .harness/events/events.jsonl
Spec ── .harness/master-prompts/PROMPT-NNN-*.md (immutable once written) + index.md (rows added by the warden; prompt files stay immutable)
Rules ── AGENTS.md (boot summary), PROTOCOL.md (full rules), SCHEMA.md (file format), README.md (CLI + layout)
```

Both the CLI and the server call the same `lib/lifecycle.mjs`. No gate lives only in the CLI or only in the web UI, apart from approve/deprecate/promote and archive, which exist only on the server.

## 2. Component map

| Component | Responsibility | Notes for changes |
|---|---|---|
| `.harness/bin/harness.mjs` | Argument parsing, `HELP`, command dispatch, `boot` summary, text/JSON output, exit-code mapping | Thin: business rules belong in `lib/`. `BOOL_FLAGS` decides which flags take no value. `--*-file -` reads stdin (PROMPT-008). |
| `lib/lifecycle.mjs` | State machine: `createTask`, `planTask`, `claim`, `proposeDecision`, `decide` (approve/deprecate), `proposeLesson`, `approveLesson`/`deprecateLesson`, `promoteLesson`, `archiveTask`, `complete`, `appendSection`. Defines `EXIT` and `HarnessError` | The one place gates are enforced. Every transition appends an event and reindexes. |
| `lib/consult.mjs` | Decision-consult gate (PROMPT-007): declarations, fingerprints (whitespace-insensitive), `requireConsult`, `consultStatus`, `## Decisions Applied` text, plan header | A declaration belongs to one session. Changes warn during work and block only at `complete`. |
| `lib/lessons.mjs` | Advisory lessons (PROMPT-009): `findLessons` (approved only, ranked by label match, small limit), `vocabulary`, `relevantIds`, `useLessons` (agent's advisory declaration, event `lessons.consulted`) | Never gates anything. Only approved lessons are ever returned or declarable. Approve/retire/promote live in `lifecycle.mjs` and are server-only. |
| `lib/sections.mjs` | Body sections: base three, `## Plan`, `## Unplanned Work`, `## Decisions Applied`, `## Evidence`; spec hashing; evidence/plan checks; daily run proof; image path safety | Section order and the `spec_sha256` lock come from here. |
| `lib/store.mjs` | Loading tasks/decisions/lessons, IDs, statuses, cadences, label slug rule, local-date helpers, `saveItem`, `nextId` | Enums live here (`TASK_STATUSES`, `TASK_CADENCES`, `DECISION_STATUSES`, `LESSON_STATUSES`, `LABEL_RE`). |
| `lib/frontmatter.mjs` | Minimal YAML subset parser/serializer with fixed `KEY_ORDER` | No nested maps, no multi-line scalars. New fields need `KEY_ORDER` and SCHEMA.md. |
| `lib/validate.mjs` | Required fields per type, enums, section order, IDs, label slugs, dangling links (`links`, `depends_on`, `source_task`, `promoted_to`) | Runs before `complete` and in `reindex`. |
| `lib/wiki.mjs` | Generates `wiki/index.md` and `log.md`; reconciles events for hand-edited files | The only writer of the wiki files. |
| `lib/events.mjs` | `EVENT_TYPES`, `appendEvent`, `readEvents` | Unknown event types throw. |
| `lib/goal.mjs` | `buildGoal`: copy-ready `/goal` prompt, `next_step` per task state (PROMPT-005/006) | Must stay a pointer-style prompt (no task body or rules copied in). The CLI `goal` and `/api/item` share it. |
| `lib/metrics.mjs` | Completion counts per day/week/month, decision counts | Computed from the event log. |
| `lib/paths.mjs` | `rootDir` (`HARNESS_ROOT` override), `paths`, `safeWrite`/`safeAppend`/`safeUnlink` | Every write goes through these. They refuse to modify existing master-prompt files. |
| `.harness/server.mjs` | Local HTTP API + static web, bound to `127.0.0.1`, host check, JSON-only POST | Approve/deprecate endpoints are the only human path to decide. |
| `.harness/web/` | Vanilla HTML/CSS/JS control plane, `md.js` safe Markdown renderer | No build step, no framework. Design notes: `DESIGN.md`, `PRODUCT.md`, `.impeccable/` (source repo only). |
| `.harness/tests/harness.test.mjs` | `node:test` suite, grouped by PROMPT, run on temp workspaces via `HARNESS_ROOT` | Also asserts skill frontmatter and the `.claude` link. |
| `.harness/wiki/SCHEMA.md` | OKF frontmatter and body rules | Hand-edited; the file-format source of truth. |
| `.agents/skills/awr-*` | Agent workflows: `awr-task` (author), `awr-plan` (plan), `awr-work` (execute one-time), `awr-daily` (run daily), `awr-humanizer` (prose pass) | Each starts with "Consult approved decisions" and states the follow-decisions rule in its role boundary. |
| `.agents/skills/harness-warden` | This skill: init, operate, gate harness changes, keep the bundle current | Not a task workflow; does not run the consult gate itself. |
| `.claude -> .agents` | Link so every agent sees one skills folder | Junction on Windows; `.claude/skills` link when a real `.claude/` exists. |

## 3. Invariants

A change that breaks one of these is a design change, not a fix. It needs the human's explicit decision (usually a new master prompt) before any code moves.

| # | Invariant | Enforced in |
|---|---|---|
| I1 | Exit codes: 0 ok, 1 validation failed, 2 usage, 3 gate violation, 4 not found/conflict | `lifecycle.mjs` `EXIT`, AGENTS.md, README |
| I2 | Only a human approves or deprecates a decision, from the web control plane. The CLI refuses `approve`/`deprecate` (exit 3) | `harness.mjs`, `server.mjs` |
| I3 | Every decision starts in `review`. `--approved` / `--human-confirmed` are refused | `proposeDecision` |
| I4 | Tasks come from humans. Agents create one only when asked (`awr-task`) | AGENTS.md, PROTOCOL §3 |
| I5 | Status changes only through CLI/server lifecycle functions, each appending one event and reindexing | `lifecycle.mjs`, `events.mjs` |
| I6 | `wiki/index.md`, `wiki/log.md`, `events/events.jsonl` are written only by the CLI/server | `wiki.mjs`, `events.mjs` |
| I7 | Existing files in `.harness/master-prompts/` are immutable; new files only when a human asks | `paths.mjs` guard, AGENTS.md |
| I8 | Every write goes through `safeWrite`/`safeAppend`/`safeUnlink` (atomic, guarded) | `paths.mjs` |
| I9 | Task body order: `## Context`, `## Task`, `## Expected Output`, then `## Plan` (one-time only), `## Unplanned Work`, `## Decisions Applied`, `## Evidence` (last) | `sections.mjs`, SCHEMA.md |
| I10 | `claim` locks everything before `## Unplanned Work`/`## Decisions Applied`/`## Evidence` with `spec_sha256`; `complete` refuses if it changed | `lifecycle.mjs`, `sections.mjs` |
| I11 | Consult gate: `new-task`, `plan`, fresh `claim` need the session's own declaration when approved decisions exist; attached decisions cannot be omitted; `--none` needs a reason; changes warn during work and block at `complete`. A workspace with no decisions works as before | `consult.mjs` |
| I12 | `complete` gates: validate passes, all `depends_on` approved, no linked `review` decision, `## Plan` + `## Evidence` (one-time) or today's run proof (daily) | `lifecycle.mjs` |
| I13 | Act only on `approved` decisions; `review` = open question, `deprecated` = history | PROTOCOL §3, `boot` |
| I14 | `daily` tasks: due by local calendar date only, no backfill; no `## Plan`; completion returns to `todo` with `last_run_at` | `store.mjs`, `lifecycle.mjs` |
| I15 | No external dependencies, no build, no database; Node 22+ | README, `package.json` absent on purpose |
| I16 | The server binds to `127.0.0.1`, rejects non-local hosts, accepts only JSON POST bodies | `server.mjs` |
| I17 | Tests run only on temporary workspaces (`HARNESS_ROOT`), never on the real `tasks/` and `decisions/` | `harness.test.mjs` |
| I18 | Skills: frontmatter is exactly `name`/`description`/`version` (LF endings), description carries a "Do NOT use" clause; every `/awr-` skill starts with "Consult approved decisions" | tests, `check.mjs` |
| I19 | Harness artifacts and documents are written in English (approved decision D-0003 in the source workspace) | AGENTS.md hard rule |
| I20 | `/goal` is a slim pointer prompt (PROMPT-006): no task body or rule dump | `goal.mjs`, tests |
| I21 | Backward compatibility: legacy flat task files and tasks without `## Plan`/three sections stay valid under `validate`; tasks without `task_type`/`project` and workspaces without `lessons/` stay valid | `store.mjs`, `validate.mjs` |
| I22 | Lessons are advisory and human-gated: they start in `review` (`--approved` refused), only a human approves, retires or promotes one (server only; the CLI refuses `approve`/`deprecate` for any ID), they never appear as knowledge unless `approved`, they carry no `depends_on` and never block `claim`/`plan`/`complete`, and promotion creates a `review` decision that links only the lesson | `lifecycle.mjs`, `lessons.mjs`, `validate.mjs`, `server.mjs` |
| I23 | Only a human ends a task without completing it, and the record says why: a human archives a task, from the web control plane, with a reason (the CLI refuses `archive`, exit 3). `archived` is final: no command or decision reopens it, and it never counts as a completion | `lifecycle.mjs` `archiveTask`, `server.mjs`, `harness.mjs`, `goal.mjs` |

Invariants are the design rules of the harness. General operating rules that a human approved live in `decisions/`; a decision about a single task or use case is not a source for an invariant (see "What belongs in a decision" in SKILL.md).

## 4. Sync pairs

When the left side changes, the right side must change in the same patch. `scripts/check.mjs` detects the starred ones.

| Change | Must also update |
|---|---|
| CLI command or flag added/renamed/removed | `HELP` in `harness.mjs`* · README CLI table* · PROTOCOL (if it changes the workflow) · affected `awr-*` skills · tests |
| Flag that takes no value | `BOOL_FLAGS` in `harness.mjs` · test for value parsing |
| New gate or changed gate | `lifecycle.mjs`/`consult.mjs` · PROTOCOL §5 table · AGENTS.md hard rules if agent-facing · skills that hit it · tests for refuse + fix message |
| What a decision is, or how agents choose and propose one | PROTOCOL §3-4 · AGENTS.md steps 2 and 6 · SCHEMA.md · all `awr-*` skills · "What belongs in a decision" in this skill · tests |
| New exit code | `EXIT`* · AGENTS.md table* · README table · PROTOCOL §5 |
| New entity type or folder | `store.mjs` (`ID_RE`, `readDir`, `loadAll`) · `validate.mjs` (`KINDS`) · `wiki.mjs` index + `reconcileEvents` · `metrics.mjs` · `server.mjs` (`ID_PARAM`, endpoints) · `web/` (`ID` regexes, view) · SCHEMA.md · PROTOCOL §1 · `init.mjs` keep list + `check.mjs` · tests |
| New event type | `EVENT_TYPES` · PROTOCOL §7* · `wiki.mjs` log rendering if needed · `metrics.mjs` if counted |
| New frontmatter field | `frontmatter.mjs` `KEY_ORDER`/`LIST_KEYS` · `validate.mjs` · SCHEMA.md table · `meta()` / `short()` if shown in boot |
| New body section or order change | `sections.mjs` · `validate.mjs` · SCHEMA.md · PROTOCOL §1 · `awr-*` skills · spec-hash tests |
| New status or cadence | `store.mjs` enums · `validate.mjs` · `boot` buckets · web filters/chips · SCHEMA.md · PROTOCOL §1-2 · goal/next_step |
| Where task reference material is stored (`tasks/<T-ID>/references/`) | SCHEMA.md file naming · PROTOCOL §6 · AGENTS.md hard rules · README layout · `awr-task`/`awr-plan`/`awr-work`/`awr-daily` role boundary |
| New skill | `.agents/skills/<name>/SKILL.md` · README skills list + layout* · tests' `requiredSkills` · `HARNESS_PATHS` in `scripts/manifest.mjs` (if init should ship it) |
| New harness file/folder | `HARNESS_PATHS` in `scripts/manifest.mjs` · README layout |
| Server endpoint | `server.mjs` · `web/app.js` · tests (`createServer`) · README "web UI can" list |
| New master prompt file | warden appends its row to `master-prompts/index.md`* (the only editable file there); Done `[x]` only after verification |
| Any verified harness change | `scripts/snapshot.mjs` to refresh the bundle* |

## 5. Lifecycle at a glance

- Task, one-time: `todo` → (`plan` writes `## Plan`) → `claim` → `in_progress` ⇄ `blocked` (via `propose-decision` / human decision) → `complete` → `done`.
- Task, daily: `todo` → `claim` → `in_progress` → `append` run proof → `complete` → `todo` with `last_run_at`.
- Task, either cadence: `todo` / `in_progress` / `blocked` → human Archive with a reason → `archived` (final).
- Decision: `propose-decision` → `review` → human `approve` (dependent tasks unblock) or `deprecate` (removed from `depends_on`, kept in `links`).
- Every agent session: `boot` → `consult` → pick one task → `show` → work → `append` → `validate` → `complete`.

## 6. Master prompts history

Read `.harness/master-prompts/index.md` for the authoritative list. In the source workspace, as of this skill's writing:

- PROMPT-001 greenfield MVP (OKF files, CLI, web control plane)
- PROMPT-002 task-authoring skill, blocked-on-create, `/goal` handoff
- PROMPT-003 directory-per-task, append-only sections, evidence gate
- PROMPT-004 cadences (daily/one-time), three-section tasks, persisted `## Plan`, `awr-*` skills
- PROMPT-005 dashboard Next Step via `next_step`
- PROMPT-006 post-task decisions (always `review`), slim `/goal`
- PROMPT-007 decision consult gate
- PROMPT-008 stdin for `--*-file -`, `--`-prefixed inline values
- PROMPT-009 advisory lessons: `lessons/` entity, task type and project labels, human-approved, promotable to decisions

Before approving a change, grep the prompts for the area it touches (`grep -l "<keyword>" .harness/master-prompts/*.md`). A request that contradicts an earlier prompt's requirement or non-goal needs a new prompt from the human; earlier prompts are never edited.
