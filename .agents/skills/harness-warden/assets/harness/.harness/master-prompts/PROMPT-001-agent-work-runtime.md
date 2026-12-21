---
id: PROMPT-001
type: prompt
title: Agent-Agnostic Workspace Work Runtime MVP
status: approved
created_at: 2026-12-13T23:06:25+07:00
updated_at: 2026-12-14T00:00:00+07:00
tags:
  - agent-harness
  - okf
  - llm-wiki
  - mvp
links: []
summary: Master prompt specifying the greenfield build of an agent-agnostic Workspace Work Runtime MVP (.harness/, tasks/, decisions/) using OKF, LLM Wiki, deterministic CLI, and a vanilla HTML control plane.
---

<context>

**Background.** This project builds a standalone Workspace Work Runtime (agent harness) that enables any AI agent to operate with discipline across multiple sessions. The system cleanly separates project knowledge—comprising Tasks (work items to execute) and Decisions (technical or business choices approved by humans)—from the harness runtime infrastructure.

**Current state.** No source code or directory structure exists yet; this is a greenfield system requiring an immediately runnable local MVP. It ships with empty `tasks/` and `decisions/`; the human creates the first task.

**The real problem.** Relying solely on prompts to remind an agent to read files and stay disciplined leads to context loss across sessions, excessive token burn from reading full documents, unverified assumptions when decisions are missing, and corrupted index or log formatting. Moreover, tying the harness to tool-specific keywords or mechanisms prevents reuse across different agents.

**Why now / what is at stake.** A true harness is needed across three layers: a lightweight knowledge environment built on Open Knowledge Format (OKF) and the LLM Wiki pattern, a deterministic body of CLI and web tools for execution and verification, and strict rules of engagement that force the agent to act only on human-approved decisions while surfacing ambiguities to a web UI for human resolution.
</context>

<task>

Build a complete, locally runnable Workspace Work Runtime MVP with a separated root layout: `.harness/` (containing all harness source code, CLI, local server, web HTML, event logs, artifacts, and the authoritative `.harness/master-prompts/` directory) positioned at the same root level as the two data directories `tasks/` and `decisions/`.

The system must satisfy all four requirement groups below:

1. **Knowledge Environment (OKF & LLM Wiki):**
   - Store all tasks in `tasks/` and all decisions in `decisions/` as Markdown files following the Open Knowledge Format (OKF): the top section of each file (YAML frontmatter + a 1–2 line summary) must include `id`, `type` (`task` | `decision`), `status`, `created_at`, `updated_at`, `tags`, and `links`/`depends_on` (cross-references between tasks and decisions) so agents can scan and filter rapidly without loading the full body.
   - Organize an LLM Wiki layer (including `index.md` for fast lookup, `log.md` for change history, and a schema convention document) placed consistently in `.harness/` or root, always kept synchronized automatically by script.

2. **Harness Body (Deterministic CLI in `.harness/`):**
   - Build a unified CLI inside `.harness/` as the standard interface for any agent, supporting both human-readable and machine-readable output (e.g., a `--json` flag) with clear exit codes when rules are violated.
   - Provide the minimum lifecycle commands:
     - `boot`: output a compact summary (list of `approved` decisions, ready `todo` tasks, active `in_progress` tasks, and `blocked` tasks) without printing the full body of every file.
     - `claim` / `start`: transition a task to `in_progress` (recording timestamp/session metadata to prevent collisions).
     - `propose-decision`: create a new decision in `review` status, automatically link it, and move the related task to `blocked`.
     - `complete`: close a task as `done` (succeeds only if validation passes and no linked decision remains in `review`).
     - `validate` & `reindex`: validate OKF schemas and cross-links across `tasks/` and `decisions/`, and deterministically rebuild `index.md` and update `events.jsonl`.

3. **Rules of Engagement (Agent-Agnostic Protocol):**
   - Create a neutral session-boot instruction file at the root (e.g., `AGENTS.md` and a protocol document) applicable to any agent.
   - Define the mandatory per-session workflow: run `boot` -> pick an available task (prioritizing unfinished `in_progress` work or claiming a ready `todo` task) -> read the full body only for the active task and the `approved` decisions directly linked to it.
   - Define compliance and escalation boundaries: the agent **must only follow** `approved` decisions and ignore `review` and `deprecated` decisions; when blocked or uncertain, it must never guess or loop indefinitely, and instead must call `propose-decision` to create a `review` decision, mark the task `blocked`, and move to another available task (or end the session if none remain).

4. **Human Control Plane & Event Metrics (HTML Website in `.harness/`):**
   - Place a lightweight local server (single-command start) and a Vanilla HTML/CSS/JS website inside `.harness/` (e.g., `.harness/web/`), reading and writing directly to `tasks/` and `decisions/` while syncing `index.md`, `log.md`, and `events.jsonl`.
   - The web UI must display: `tasks/` (filterable by `todo`, `in_progress`, `blocked`, `done`), and `decisions/` with a dedicated **Waiting for Approval** (`review`) section alongside `approved` and `deprecated` lists.
   - Support direct actions in the web UI: create a new Task, inspect rendered Markdown with clickable task–decision links, and click **Approve** or **Deprecate** on any `review` decision.
   - Record lifecycle events (task created/claimed/blocked/completed, decision created/approved/deprecated) in a `.jsonl` file inside `.harness/` and display dashboard metrics on the web UI: tasks completed per **day / week / month**, and decision counts by status (`review`, `approved`, `deprecated`).
</task>

<constraints>

- **Mandatory Directory Layout & Master-Prompts Protection:** `tasks/` and `decisions/` must reside at the repository root alongside `.harness/`. All CLI code, local server, web HTML, event logs, artifacts, and `master-prompts/` must live inside `.harness/` (keeping only neutral agent-boot instruction files at the root). The harness, CLI, and agents must treat `.harness/master-prompts/` as authoritative specification files and never overwrite, delete, or corrupt them during runtime operations or reindexing.
- **Strict Agent-Agnosticism:** All documentation, filenames, CLI commands, comments, and schemas must contain zero names or keywords specific to any particular AI agent or platform.
- **Zero External Database & Zero Frontend Build Step:** Use plain files only (`.md`, `.jsonl`, `.json`) and Vanilla HTML/CSS/JS; no external databases or frontend build tooling.
- **Strict Approval & Completion Gates:** The agent must never transition a decision to `approved` (the CLI must reject any attempt). A task must never transition to `done` if `validate` fails or if it still depends on an unapproved decision.
- **Context Economy:** The `boot` command and OKF format must allow an agent to understand the full work state and dependency links via metadata and short summaries without reading the full body of every file.
- **No Seed Data:** The harness must not create or ship any tasks, decisions or lifecycle events on its own. Tasks originate from humans only. Event history must only record transitions that really happened, and the `approved` / `deprecated` events must only come from a real human action in the web UI.
- **Non-Goals:** No authentication or multi-user permissions; no external API integrations (GitHub/Jira); no complex parallel multi-agent orchestration in this MVP; no platform-specific skill formats or MCP server in this MVP.
</constraints>

<acceptance_criteria>

- [ ] The repository root contains `tasks/`, `decisions/`, and `.harness/` side by side; all web HTML, server, CLI, event logs, artifacts, and `master-prompts/` reside inside `.harness/`, and `.harness/master-prompts/` remains intact and respected across `boot`, `validate`, and `reindex`.
- [ ] Starting the local server via a single documented command (in `README.md`) serves the management website cleanly in a browser with zero console errors.
- [ ] Running the harness CLI `boot` command returns a compact summary (`approved` decisions, ready tasks, in-progress tasks, blocked tasks) with machine-readable output support, without dumping the full body of all files.
- [ ] End-to-end CLI + Web lifecycle passes: `claim` a task -> `propose-decision` creates a `review` decision (task automatically becomes `blocked`) -> CLI rejects `complete` while the decision is `review` and rejects any CLI-side approve attempt -> click **Approve** in the web UI -> decision updates to `approved` and the task can be `complete`d after passing `validate`.
- [ ] The repository ships with no seed data: `tasks/` and `decisions/` are empty, and `events.jsonl` is empty. Every task is created by a human (via the web UI or `new-task`); every decision is created through `propose-decision` and approved by a human.
- [ ] Running `validate` exits with code 0 on an empty workspace and on any valid workspace, and exits non-zero with clear error messages when required OKF fields are missing or cross-links point to nonexistent IDs. `boot`, `reindex` and `metrics` also work on an empty workspace.
- [ ] The web dashboard accurately displays tasks completed per day/week/month and decision counts by status from the live event log, and shows clear empty states when there is no data.
- [ ] Scanning the entire repository confirms zero keywords or references specific to any single AI agent or vendor.
</acceptance_criteria>
