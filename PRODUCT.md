# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Existing: vanilla HTML/CSS/JS served by a local Node server (`.harness/server.mjs`, `.harness/web/`). No frontend build step, no external database, no framework (master prompt constraint).

## Users

A human operator who supervises AI agents working in this repository. They open the control plane on their own machine, often alongside an agent session, to approve decisions and to follow progress. Both jobs are used regularly and with equal weight.

## Product Purpose

Workspace Work Runtime keeps agent work disciplined across sessions. Humans create tasks; agents claim them and may only act on decisions a human approved; ambiguity is escalated as a `review` decision. The control plane is the only place a human can approve or deprecate a decision. It also creates tasks, shows the lifecycle of every task and decision, renders Markdown bodies with clickable task-decision links, hands a task to an agent as a copy-ready `/goal` prompt, and shows metrics (tasks completed per day, week, month; decision counts by status) from the event log.

## Positioning

Not a general project tracker. It is the human gate for agents: nothing an agent does is binding until a person approves the decision behind it.

## Operating Context

Local, single-command start (`node .harness/server.mjs`, default port 4317). Data lives in plain Markdown under `tasks/` and `decisions/`, plus `.harness/events/events.jsonl`. The CLI (`.harness/bin/harness.mjs`) is the agent interface; the web UI is the human interface. Agents change state while the page is open, so the page refreshes on window focus.

## Capabilities and Constraints

- Views: tasks filterable by `todo`, `in_progress`, `blocked`, `done`; decisions as Waiting for Approval (`review`), `approved`, `deprecated`; item detail; recent events; metrics.
- Actions: create task, approve or deprecate a `review` decision, reindex, copy `/goal` handoff.
- Terminology to preserve: task, decision, `review` / `approved` / `deprecated`, Waiting for Approval, `/goal` handoff, session, blocked, `depends_on`, `links`.
- API endpoints and behavior stay unchanged. Redesign covers `.harness/web/*` only.
- Empty states must be honest: the harness ships no seed data.

## Brand Commitments

None established. The current cream and green look is not binding.

## Evidence on Hand

Real content comes only from `tasks/`, `decisions/` and the event log. There is no logo, no testimonial and no marketing content. Do not fabricate items to fill the page.

## Product Principles

1. The human's next required action (decisions waiting for approval, blocked tasks) is visible before anything else.
2. Status is unambiguous: a person can tell what an agent may and may not act on at a glance.
3. Relationships between tasks and decisions are navigable, not buried in text.
4. Reading a task or decision in full is comfortable; the list view stays scannable.
5. The page reflects state that agents change in the background without surprising the reader.

## Accessibility & Inclusion

Keyboard operable, visible focus, status never conveyed by color alone, readable contrast. No product-specific standard beyond that was confirmed.
