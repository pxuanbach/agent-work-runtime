---
id: D-0005
type: decision
title: "How should the aborted task T-0003 be closed?"
status: deprecated
summary: "The human aborted T-0003 on 2026-12-22, but the harness has no aborted status. Keep it parked as blocked, or add a cancel action to the harness?"
created_at: 2026-12-22T11:18:55+07:00
updated_at: 2026-12-22T11:19:45+07:00
tags: []
links: [T-0003]
depends_on: []
---

# How should the aborted task T-0003 be closed?

The human aborted T-0003 on 2026-12-22, but the harness has no aborted status. Keep it parked as blocked, or add a cancel action to the harness?

## Context

Raised while working on T-0003.

## Options considered

## Context

The human aborted T-0003 in the session on 2026-12-22 and had its outputs and models deleted. The harness knows only `todo`, `in_progress`, `blocked` and `done`. No approved decision covers an aborted task. `done` would be false, because the expected output was not delivered. `in_progress` would make a later session resume it.

## Options considered

1. **Keep T-0003 parked as `blocked` and leave this decision in `review` (recommended for now).** No agent picks up a blocked task. Nothing else changes.
2. **Add a human-only cancel action and a `cancelled` status** through the `harness-warden` skill, then cancel T-0003 with it. This is the clean long-term fix, but it changes the harness and needs its own request.
3. **Mark the task `done`.** Rejected: it would record work that was not delivered.

## Recommendation

Option 1 now, and option 2 if aborted tasks are expected again.

## Consequences

- Approving or deprecating this decision returns T-0003 to `in_progress` under the current rules. Leave it in `review` to keep the task stopped.
- An agent that finds T-0003 active again must not resume it: the human aborted it.

## Decision

_Pending human approval._
