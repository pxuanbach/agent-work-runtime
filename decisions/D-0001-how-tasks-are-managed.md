---
id: D-0001
type: decision
title: How tasks are managed
status: approved
summary: "Tasks come only from humans and move through todo, in_progress, blocked and done, only via CLI or control-plane actions. Each transition is gated and logged."
created_at: 2026-12-15T09:00:00+07:00
updated_at: 2026-12-20T00:57:18+07:00
tags: [protocol, tasks]
links: [D-0002]
depends_on: []
---

# How tasks are managed

Tasks come only from humans and move through todo, in_progress, blocked and done, only via CLI or control-plane actions. Each transition is gated and logged.

## Context

A task is a work item to execute. Across sessions, an agent can lose context, guess when information is missing, or close work that is not really finished. Managing tasks as small Markdown files with OKF frontmatter, changed only through deterministic commands, keeps state recoverable by the next session and keeps the index and event log in sync (see `.harness/wiki/SCHEMA.md`).

## Decision

### 1. Who creates tasks

- Tasks originate from humans only: through the web control plane, or `new-task` when a human asked for it. An agent never invents tasks on its own initiative.
- Every task has an `id` (`T-0000`), `title`, `status`, a standalone 1-2 line `summary`, `tags`, `links` and `depends_on`. The `summary` must be enough to understand the task without opening the body.
- Open choices that need human sign-off are registered as `review` decisions and listed in the task's `depends_on` at creation time. See D-0002.
- The body does not repeat the title or summary. It holds context, scope, non-goals and acceptance criteria.

### 2. Lifecycle

| From | To | Trigger | Gate |
|---|---|---|---|
| (new) | `todo` | human creates the task | none |
| (new) | `blocked` | human creates the task with a `depends_on` decision that is not `approved` | none |
| `todo` | `in_progress` | `claim <T-ID> --session <name>` | every `depends_on` decision is `approved`; no other session holds it |
| `in_progress` or `todo` | `blocked` | `propose-decision --task <T-ID> ...` | task is not `done`; held by the same session |
| `blocked` | `in_progress` (claimed) or `todo` (never claimed) | human approves, or deprecates, the last pending decision in the web control plane | none for the agent |
| `in_progress` | `done` | `complete <T-ID> --session <name>` | see section 4 |

Nothing else changes task status. Agents do not edit the `status` field by hand.

### 3. Picking and working a task

1. Run `boot --session <name> --json` and read the metadata only. Never scan `tasks/`.
2. Pick in this order: own `in_progress` task, then the first ready `todo` task (`claim` it), otherwise end the session. A `blocked` task is never picked.
3. Run `show <T-ID>` for that one task only. Never `show` other tasks. Then `show <D-ID>` only for `approved` decisions it links to or depends on.
4. If blocked or unsure, do not guess and do not retry in a loop. Run `propose-decision`, which marks the task `blocked`, then move to another task or end the session.

### 4. Completion gate

`complete` succeeds only when all of these hold:

- the task is `in_progress` and, if a session is given, held by that session;
- every `depends_on` decision is `approved`;
- no linked decision is still in `review`;
- `validate` passes;
- the task content before `## Unplanned Work` / `## Evidence` (including `## Plan`) is unchanged since `claim`;
- a `one-time` task has a substantive `## Plan` and `## Evidence`, and a `daily` task has dated proof for today (`runs/YYYY-MM-DD.md` or a dated `## Evidence` entry);
- the session has declared the approved decisions it applies with `consult`, and since then no chosen decision was edited (ignoring whitespace) or removed, and no new decision was approved. Decisions a human attached to the task must be in the declaration. Pre-work steps (`new-task`, `plan`, `claim`) need the declaration too, but only `complete` blocks on changes made after it. Without approved decisions in the workspace this check does not apply.

On success `complete` records the decisions applied in the task (`## Decisions Applied`, or `runs/YYYY-MM-DD.md` for `daily` tasks) for the human reviewer.

Otherwise the CLI refuses: exit 3 for a gate violation, exit 1 for a validation failure. The agent reads the message and fixes the cause. It does not work around the gate.

### 5. Traceability

- Every transition appends one line to `.harness/events/events.jsonl` (`task.created`, `task.claimed`, `task.blocked`, `task.unblocked`, `task.completed`). The task file, `index.md` and `log.md` are updated in the same command.
- Task metrics (completed per day, week and month) come only from this log.
- If a task file is edited by hand, run `validate` and then `reindex`.

### 6. Handoff

`goal <T-ID>` prints the same `/goal` prompt as the control plane: title, summary, approved decisions and the task body (truncated at 6000 characters; the rest via `show`). For a `blocked` or `done` task the prompt tells the agent not to start work.

## Consequences

- Context cost per session stays roughly constant as the number of tasks grows.
- Task authors must write a self-sufficient `summary` and acceptance criteria.
- An agent cannot move a task past a missing decision. It can only escalate.
- Work stops cleanly on a `blocked` task and resumes automatically after a human decides.
