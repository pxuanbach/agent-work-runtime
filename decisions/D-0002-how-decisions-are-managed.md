---
id: D-0002
type: decision
title: How decisions are managed
status: approved
summary: "Decisions are raised through propose-decision, start in review, and only a human can approve or deprecate them in the web control plane. Agents act only on approved ones."
created_at: 2026-12-15T09:00:00+07:00
updated_at: 2026-12-15T02:00:35+07:00
tags: [protocol, decisions]
links: [D-0001]
depends_on: []
---

# How decisions are managed

Decisions are raised through propose-decision, start in review, and only a human can approve or deprecate them in the web control plane. Agents act only on approved ones.

## Context

A decision is a technical or business choice that binds the work. If an agent resolves such a choice itself, the result is an unverified assumption. Decisions therefore need an owner (the human), a status that says whether an agent may follow them, and a trail of who changed them and when. D-0001 covers tasks. This decision covers decisions and how they connect to tasks.

## Decision

### 1. Who creates decisions

- An agent raises a decision with `propose-decision --task <T-ID> --title ... --summary ... --body ... --session <name>` when information is missing, an approved decision conflicts with the task, or a choice is needed.
- A human may also register decisions up front when scoping a task, so the task starts `blocked` until they are approved.
- A new decision always starts as `review`. Nobody can create one as `approved`.
- The `summary` is the question or choice in one or two lines. `boot` shows only this, so it must stand alone. The body lists the options considered and a recommendation, never a silent pick.

### 2. Lifecycle

| From | To | Who | How |
|---|---|---|---|
| (new) | `review` | agent or human | `propose-decision` |
| `review` | `approved` | **human only** | **Approve** in the web control plane |
| `review` | `deprecated` | **human only** | **Deprecate** in the web control plane |

- `approved` and `deprecated` are final. A change of mind means a new decision that links to the old one.
- The CLI rejects `approve` and `deprecate` with exit code 3. No agent path exists for either.
- Only `review` decisions can be approved or deprecated.

### 3. How agents treat each status

| Status | Meaning | Agent behaviour |
|---|---|---|
| `approved` | binding | Follow it. Read the body only when the active task links to or depends on it. |
| `review` | unresolved question | Not an instruction. Do not act on it. List it by ID only. |
| `deprecated` | history | Never follow it. |

`boot` lists `approved` decisions with `id`, `title`, `summary` and `links`, and lists `review` decisions by ID under "awaiting human review".

### 4. Link to tasks

- `propose-decision` links the decision and the task both ways, adds the decision to the task's `depends_on`, and moves the task to `blocked`.
- **Approve:** when every `depends_on` decision of a blocked task is `approved`, the task returns to `in_progress` for its original session, or to `todo` if it was never claimed.
- **Deprecate:** the decision is removed from the task's `depends_on` and stays in `links` as history. The task resumes and the agent picks a different approach or escalates again.
- A task cannot be claimed while a `depends_on` decision is not `approved`, and cannot be completed while any linked decision is `review`.

### 5. Traceability

- Each change appends an event to `.harness/events/events.jsonl` (`decision.created`, `decision.approved`, `decision.deprecated`). `approved` and `deprecated` events come only from a real human action in the web UI.
- The dashboard counts decisions by status (`review`, `approved`, `deprecated`) from the same data, and shows `review` decisions in a **Waiting for Approval** section.
- The harness ships with no decisions. Every decision comes from `propose-decision` or a human, and none exists as `approved` until a human approves it.

## Consequences

- Agents act on human-approved choices only, and never on a guess.
- An open question stops one task, not the whole session, because the agent moves to another task.
- Decision authors must write a clear `summary`, since that is all `boot` shows.
- A wrong approval is corrected by deprecating it and raising a new decision, not by editing history.
