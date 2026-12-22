---
id: D-0006
type: decision
title: Let a human archive a task that will not be finished
status: approved
summary: "Amends D-0001 section 2: add a final archived status that only a human can set, from the web control plane, with a reason. T-0003 would be the first task archived."
created_at: 2026-12-22T11:21:25+07:00
updated_at: 2026-12-22T11:22:14+07:00
tags: []
links: [T-0003]
depends_on: []
---

# Let a human archive a task that will not be finished

Amends D-0001 section 2: add a final archived status that only a human can set, from the web control plane, with a reason. T-0003 would be the first task archived.

## Context

Raised while working on T-0003.

## Options considered

The human asked on 2026-12-22 to mark T-0003 as failed or archived. D-0001 section 2 allows only `todo`, `in_progress`, `blocked` and `done`, and says nothing else changes task status, so the harness cannot be changed without this decision.

1. **Add one `archived` status (recommended).** It covers both failed and abandoned work; the reason says which.
2. **Add separate `failed` and `archived` statuses.** More detail in filters and metrics, but more states to maintain.
3. **Add nothing.** T-0003 stays `blocked` for as long as this decision stays in `review`.

## Proposed rule (option 1)

This amends D-0001 section 2. The rest of D-0001 stays in force.

| From | To | Trigger | Gate |
|---|---|---|---|
| `todo`, `in_progress` or `blocked` | `archived` | human archives the task in the web control plane | a non-empty reason is given |

- The CLI refuses `archive` with exit code 3, as it does for `approve` and `deprecate`.
- `archived` is final. An archived task cannot be planned, claimed, appended to or completed, and a later decision on it does not reopen it.
- The task file, its evidence and its references are kept. The reason is recorded in the task and in a `task.archived` event.
- An archived task does not count as completed in the metrics, and `boot` does not offer it as work.

## Consequences

- Approving this returns T-0003 to `in_progress` under the current rules. No agent may resume its video work: the human aborted it. It stays there only until the archive action exists and the human uses it.
- Deprecating this also returns T-0003 to `in_progress`, with no way to close it.
- After approval, the change goes through the `harness-warden` skill: code, web UI, docs, skills, tests and install bundle together.

## Decision

_Pending human approval._
