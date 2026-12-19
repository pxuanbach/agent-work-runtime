---
id: D-0003
type: decision
title: Write harness records and outputs in English
status: approved
summary: "Write all harness records (tasks, plans, decisions, evidence, daily run logs) and task outputs in English by default, even when the human chats in another language."
created_at: 2026-12-19T02:44:34+07:00
updated_at: 2026-12-19T02:44:34+07:00
tags: [protocol, language, conventions]
links: [T-0001]
depends_on: []
---

# Write harness records and outputs in English

Write all harness records (tasks, plans, decisions, evidence, daily run logs) and task outputs in English by default, even when the human chats in another language.

## Context

Requested and confirmed by the human during scoping for T-0001.

## Decision

All persisted text produced inside this repository must be written in English by default, regardless of the language used in chat with the human.

### Scope

- Task files (`tasks/<T-ID>/index.md`): `title`, `summary`, `## Context`, `## Task`, `## Expected Output`, `## Plan`, `## Unplanned Work`, and `## Evidence`.
- Decision files (`decisions/D-xxxx-*.md`): `title`, `summary`, `## Context`, `## Options considered`, `## Decision`, and `## Consequences`.
- Daily run logs (`tasks/<T-ID>/runs/YYYY-MM-DD.md`).
- Generated task outputs and reports stored in the repository.

### Rules

1. Translate non-English human requests into clear English when authoring tasks, plans, decisions, evidence, and outputs.
2. Keep proper nouns, code identifiers, file paths, CLI commands, and exact quoted source strings unchanged.
3. Chat replies to the human may still match the human's chat language.

### Exceptions

Use another language for a specific deliverable only when the human explicitly requests that language for that deliverable (for example, a localized report). Keep the surrounding harness metadata, task spec, plan, and evidence in English.

## Consequences

- Task specs, plans, decisions, and evidence stay consistent in one language across sessions and agents.
- Future sessions do not mix languages between `## Task`, `## Plan`, and `## Evidence`.
- If an existing task already specifies another language for a deliverable (such as `tasks/T-0001/report.md`), agents follow that explicit deliverable requirement without raising a conflict.
