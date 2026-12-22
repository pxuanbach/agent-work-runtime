# OKF Schema Convention

Every task (`tasks/<T-ID>/index.md`), decision (`decisions/<D-ID>-<slug>.md`) and lesson (`lessons/<L-ID>-<slug>.md`) is Markdown with a YAML frontmatter block. The frontmatter plus `summary` is the **top section**: an agent can inspect state, cadence, and dependencies without reading the body.

## File naming

- Tasks: one directory per task, `tasks/<T-ID>/index.md`, for example `tasks/T-0001/index.md`. The directory name is the ID. Task assets live in `tasks/<T-ID>/` or `tasks/<T-ID>/assets/`. Daily run logs live in `tasks/<T-ID>/runs/YYYY-MM-DD.md`.
- Reference material: whatever is extracted from an external source for a task (downloaded video, audio or images, frames, contact sheets, spectrograms, metadata, analysis notes) lives in `tasks/<T-ID>/references/`, with a `references/README.md` that lists the source URL, retrieval date and each file. Task text cites these files by relative path, such as `references/sheet.jpg`. Saved metadata carries no cookies, tokens or signed download URLs.
- Decisions: `decisions/<D-ID>-<slug>.md`.
- Lessons: `lessons/<L-ID>-<slug>.md`, flat files like decisions.
- Task IDs: `T-` followed by 4 digits. Decision IDs: `D-` followed by 4 digits. Lesson IDs: `L-` followed by 4 digits.
- Legacy flat task files (`tasks/T-0001-slug.md`) are still read, but never created.

## Frontmatter fields

| Field | Required | Type | Notes |
|---|---|---|---|
| `id` | yes | string | `T-0000`, `D-0000` or `L-0000`, unique |
| `type` | yes | `task` \| `decision` \| `lesson` | must match the folder |
| `cadence` | task (optional on legacy) | `one-time` \| `daily` | defaults to `one-time` when omitted on legacy tasks; forbidden on decisions |
| `title` | yes | string | |
| `status` | yes | enum | task: `todo`, `in_progress`, `blocked`, `done`, `archived` (closed by a human without being finished). decision and lesson: `review`, `approved`, `deprecated` (a deprecated lesson is shown as outdated) |
| `summary` | yes | string | 1-2 lines; shown by `boot` and the index |
| `created_at` | yes | ISO-8601 | with offset, e.g. `2026-12-13T10:00:00+07:00` |
| `updated_at` | yes | ISO-8601 | |
| `tags` | yes | list | may be `[]` |
| `links` | yes | list of IDs | related items (informational) |
| `depends_on` | task, decision | list of IDs | hard dependencies; a task cannot complete until every decision here is `approved`. Forbidden on lessons: they never block anything |
| `task_type` | lesson (required), task (optional) | slug | kind of work, e.g. `research`; lowercase letters, digits, `.`, `_`, `-`, at most 48 chars. Forbidden on decisions |
| `project` | lesson (required), task (optional) | slug | project or workspace the work belongs to; same slug rule |
| `source_task` | lesson | `T-0000` | the task the lesson was distilled from; must exist |
| `promoted_to` | lesson (optional) | list of `D-` IDs | decisions a human created from this lesson (set by the web Promote action) |
| `claimed_by` | task | string | set by `claim` (cleared on `daily` completion) |
| `session_id` | task | string | required while `in_progress` (cleared on `daily` completion) |
| `claimed_at` | task | ISO-8601 | set by `claim` (cleared on `daily` completion) |
| `spec_sha256` | task | string | set by `claim`: hash of everything before `## Unplanned Work` / `## Evidence` (includes `## Plan` on `one-time` tasks) |
| `completed_at` | task | ISO-8601 | set by `complete` on `one-time` tasks |
| `worker_model` | task | string | model that completed the task (for example `sonnet 5.5`); set by `complete` from `--worker` or the evidence `Worker:` line. Optional; older tasks have none |
| `worker_effort` | task | string, no spaces | effort level of that session (for example `medium`); set together with `worker_model` |
| `last_run_at` | task (`daily`) | ISO-8601 | set by `complete` on `daily` tasks; compared against local calendar `YYYY-MM-DD` to determine if due today |
| `archived_at` | task | ISO-8601 | set by the web Archive action; required when `status` is `archived` |
| `archived_reason` | task | string, one line, at most 500 characters | why the human closed the task (failed or abandoned); required when `status` is `archived` |

Every ID in `links` and `depends_on` must exist. `validate` reports dangling references.

## Supported YAML subset

- Scalars: bare (`status: todo`) or double-quoted (`summary: "a: b"`).
- Lists: inline (`tags: [a, b]`) or block (`- a` on following lines).
- No nested maps and no multi-line scalars.

The CLI writes keys in a fixed order, so diffs stay small and output is deterministic.

## Task body structure

Every newly created task starts with `# Title`, the summary repeated as the first paragraph, and three required base sections in exact order:

1. `## Context`: why the task exists, constraints, and background.
2. `## Task`: concrete work to perform.
3. `## Expected Output`: measurable deliverables and verification checks.

A decision states a general rule that holds across tasks (PROTOCOL.md section 3). Decisions use `# Title`, the summary, and sections such as `## Context`, `## Options considered`, `## Decision`, and `## Consequences`. IDs like `D-0001` in the body are rendered as links in the web UI.

Lessons use `# Title`, the summary, `## Context` (what happened and the source task), `## Lesson` (what to do or avoid) and `## When it applies`. A lesson is advisory: it never binds an agent.

### Append-only sections and immutability

After the base sections, append-only sections must appear in this exact order:

1. `## Plan` (`one-time` tasks only, written via `plan <T-ID> --plan-file <file>`): ordered execution steps. Forbidden on `daily` tasks. Required before `/goal` unlocks and before `complete` on `one-time` tasks.
2. `## Unplanned Work` (optional, via `append --unplanned-file`): findings or scope changes discovered during execution.
3. `## Decisions Applied` (written by `complete` from the session's `consult` declaration: the decisions applied, or `None` with the reason; present only when approved decisions existed or a declaration was made; agents never write it). On `daily` tasks it goes into `runs/YYYY-MM-DD.md` instead.
4. `## Evidence` (required before `complete` on `one-time` tasks; must be the last section): commands run, observed output, changed files, or relative images (`![alt](assets/shot.png)` inside `tasks/<T-ID>/`). Evidence starts with a `Worker: <model name> <effort>` line (for example `Worker: sonnet-5.5 medium`), written by `append --worker`; `append` warns when it is missing, it never counts as proof by itself, and older evidence without it stays valid.

Once `claim` runs, `spec_sha256` locks everything before `## Unplanned Work` / `## Decisions Applied` / `## Evidence` (including `## Plan`, which starts with the harness-written `Decisions applied:` header).

For `daily` tasks, `append <T-ID> --evidence-file <file>` writes dated proof to `tasks/<T-ID>/runs/YYYY-MM-DD.md` (alternatively, `complete` accepts a dated `YYYY-MM-DD` entry in `## Evidence`).

Legacy tasks created before the three-section or `## Plan` conventions remain valid under `validate`.

## Wiki layer (`.harness/wiki/`)

| File | Source | Edit by hand? |
|---|---|---|
| `index.md` | generated from frontmatter by `reindex` and every lifecycle command | no |
| `log.md` | generated from `.harness/events/events.jsonl` | no |
| `SCHEMA.md` | this document | yes |
