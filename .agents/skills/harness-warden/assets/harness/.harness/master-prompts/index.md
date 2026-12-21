# Master Prompts Index

Authoritative specifications for `agent-work-runtime`, in implementation order. `[x]` marks a prompt that has been implemented.

| Done | ID | File | Scope |
|---|---|---|---|
| [x] | PROMPT-001 | [PROMPT-001-agent-work-runtime.md](PROMPT-001-agent-work-runtime.md) | Greenfield MVP: `.harness/`, `tasks/`, `decisions/` on OKF and the LLM Wiki pattern, deterministic CLI, vanilla HTML control plane. |
| [x] | PROMPT-002 | [PROMPT-002-harness-task-skill-and-goal-handoff.md](PROMPT-002-harness-task-skill-and-goal-handoff.md) | Shared task-authoring skill in `.agents/skills/` (linked to `.claude`), blocked status on task creation when dependencies are unapproved, copyable `/goal` handoff in the web UI. |
| [x] | PROMPT-003 | [PROMPT-003-directory-per-task-and-evidence-gate.md](PROMPT-003-directory-per-task-and-evidence-gate.md) | Directory-per-task storage with assets, append-only `## Unplanned Work` and `## Evidence`, completion evidence gate, safe image rendering. |
| [x] | PROMPT-004 | [PROMPT-004-task-cadence-planning-and-humanizer.md](PROMPT-004-task-cadence-planning-and-humanizer.md) | `daily` vs `one-time` cadences, three-section humanized task format, persisted `## Plan` gating `/goal`, role-separated `awr-*` skills. |
| [x] | PROMPT-005 | [PROMPT-005-dashboard-next-step-command.md](PROMPT-005-dashboard-next-step-command.md) | Dashboard Next Step card driven by a `next_step` field from `buildGoal`, copyable command per task state. |
| [x] | PROMPT-006 | [PROMPT-006-post-task-approved-decisions-and-slim-goal.md](PROMPT-006-post-task-approved-decisions-and-slim-goal.md) | Propose system-level decisions after task creation (always `review`, human approval on the web only), minimal pointer-style `/goal`. |
| [x] | PROMPT-007 | [PROMPT-007-decision-consult-gate.md](PROMPT-007-decision-consult-gate.md) | Mandatory, verifiable decision selection before any agent work; every `/awr-` skill starts by reviewing approved decisions; applied decisions visible to reviewers. |
| [x] | PROMPT-008 | [PROMPT-008-stdin-file-flags-and-arg-parsing.md](PROMPT-008-stdin-file-flags-and-arg-parsing.md) | `-` reads stdin on every `--*-file` flag, inline values starting with `--` parse as values, docs and `awr-*` skills prefer stdin over temp files. |
| [x] | PROMPT-009 | [PROMPT-009-lessons-experience-library.md](PROMPT-009-lessons-experience-library.md) | Advisory, human-approved cross-task lesson library classified by task type and labelled by project/workspace, promotable to decisions. |
