---
id: PROMPT-004
type: prompt
title: Task Cadences (Daily vs One-Time), Three-Part Humanized Task Prompts & Plan-Gated /goal Handoff
status: approved
created_at: 2026-12-16T02:17:20+07:00
updated_at: 2026-12-16T02:17:20+07:00
tags:
  - agent-harness
  - cadence
  - planning
  - humanizer
  - skills
links:
  - PROMPT-001
  - PROMPT-002
  - PROMPT-003
summary: Master prompt specifying daily vs one-time task cadences, a three-section humanized task-prompt format (Context, Task, Expected Output), a persisted Plan phase gating /goal handoff, and role-separated shared skills in .agents/skills/.
---

<context>
**Background.** `agent-work-runtime` is a local, agent-agnostic work harness built on Markdown records with Open Knowledge Format (OKF) frontmatter, a deterministic Node.js CLI, shared skills, and a local web control plane. Humans author tasks and approve technical or product decisions, while AI agents boot from compact metadata, follow only approved decisions, and record completion proof through gated CLI commands.

**Current state.** Every task today follows a single one-off lifecycle (`todo`, `in_progress`, `blocked`, `done`) with a multi-section template (`Context`, `Scope`, `Non-goals`, `Acceptance`, `Assumptions`), and the `/goal` execution prompt appears immediately upon task creation. The workspace has no concept of recurring daily tasks, no persisted planning step before execution, and no built-in editorial pass to strip AI writing habits from task prose.

**The real problem.** Two distinct modes of agent work are forced through one rigid pipeline. Recurring daily operations require an agent to pick up due tasks automatically and execute them from existing instructions and approved decisions without asking follow-up questions or creating duplicate task folders every day. One-time engineering tasks need an explicit planning phase recorded inside the task before an execution `/goal` is handed off. In addition, verbose multi-heading task bodies written in default model prose make tasks harder for humans to audit and harder for agents to follow cleanly.

**Why now / what is at stake.** Separating `daily` and `one-time` workflows, distilling task specifications into a three-part prompt reviewed for plain human prose, and gating `/goal` behind a recorded plan turns raw intent into predictable daily automation and auditable one-time execution without sacrificing human decision control or zero-dependency simplicity.

The repository is `agent-work-runtime` in the current workspace. Explore it directly to inspect the existing protocol, OKF schema, CLI, web control plane, shared skills, and test suite.
</context>

<task>
Upgrade `agent-work-runtime` to support `daily` and `one-time` task cadences, a three-section humanized task-prompt specification (`Context`, `Task`, `Expected Output`), a persisted planning phase that gates `/goal` generation for `one-time` tasks, and a complete shared skill suite in `.agents/skills/`.

Requirements:
1. **Task Cadence Model & Recurring Daily Lifecycle (`cadence: daily | one-time`):**
   - Add `cadence` (`one-time` | `daily`, defaulting to `one-time` when omitted on legacy tasks) to OKF task frontmatter, `new-task` (`--cadence`), `boot`, `list`, `show`, `validate`, wiki indexing, and the web control plane (creation form, badges, and filters).
   - For `daily` tasks: treat a task as due when its status is `todo`, every `depends_on` decision is `approved`, and `last_run_at` is missing or falls on an earlier local calendar date (`YYYY-MM-DD`) than today. Provide CLI support to claim and complete a daily run so that finishing today's run records dated proof (under `tasks/<T-ID>/runs/YYYY-MM-DD.md` or a dated entry in `## Evidence`), updates `last_run_at` (ISO-8601), appends a daily completion event to `.harness/events/events.jsonl`, clears the active session lock, and returns the task to `todo` for future days without creating new `T-xxxx` directories. Exclude `daily` tasks that already completed today from today's due daily queue in `boot`.
2. **Three-Section Task Prompt Body (`## Context`, `## Task`, `## Expected Output`):**
   - Structure every newly created task body as a concise three-part prompt containing `## Context`, `## Task`, and `## Expected Output` in that exact order, replacing the older five-section template across CLI defaults, the web UI task creation form, schema docs, and `harness-task`.
   - Enforce append-only section ordering after those three base sections: `## Plan` (allowed only on `one-time` tasks), `## Unplanned Work` (optional), and `## Evidence` (final section). Keep `validate` backwards-compatible with existing legacy tasks created before this format.
3. **One-Time Task Planning Command & Plan-Gated `/goal` Handoff:**
   - Provide a CLI command (such as `plan <T-ID> --plan-file <file> [--session <name>]` / `--plan <text>`) that writes or updates the `## Plan` section (ordered execution steps) on a `one-time` task while verifying that `## Context`, `## Task`, and `## Expected Output` remain unchanged, and records a lifecycle event (`task.planned`). Reject `plan` on `daily` or `done` tasks with exit code `3`.
   - Update immutability hashing (`spec_sha256`) so claiming a planned `one-time` task for execution hashes the base three sections plus `## Plan`; `complete` must exit `3` if either the original specification or `## Plan` was altered during execution, or if a `one-time` task lacks `## Plan` or `## Evidence`.
   - Gate `/goal` generation in `.harness/lib/goal.mjs`, CLI `goal <T-ID>`, and the web UI task detail view: for a `one-time` task without `## Plan`, do not output an execution `/goal` prompt and instead surface a clear `Awaiting plan` state; once `## Plan` is recorded, render the copyable `/goal` prompt instructing the agent to execute `Task <T-ID>` according to its recorded `## Plan` and approved decisions (retaining blocked warnings whenever any `depends_on` decision is unapproved). For `daily` tasks, show daily run status (`Due today` / `Completed today` / `Blocked`) instead of a one-time `/goal` block.
4. **Bundled `humanizer` Skill & Role-Separated Skills in `.agents/skills/`:**
   - Add a self-contained `.agents/skills/humanizer/SKILL.md` (shared via the `.claude` link) defining an editorial pass that removes AI writing patterns (not-X-but-Y contrasts, dramatic one-line closers, staged run-ups, forced triads, em/en dashes in prose, inflated significance, stock AI vocabulary, decorative bold labels, and chatbot residue) without altering facts, commands, file paths, IDs, or YAML metadata.
   - Update `.agents/skills/harness-task/SKILL.md` to ask for or infer `cadence` (`daily` vs `one-time`), draft tasks strictly with `## Context`, `## Task`, and `## Expected Output`, run the `humanizer` editorial pass on all task and decision prose before invoking `new-task` / `propose-decision`, validate, and stop (reporting `Awaiting plan` for unplanned `one-time` tasks rather than printing an execution `/goal`).
   - Provide three focused execution skills under `.agents/skills/`:
     - `harness-daily`: boots a session, selects all due `daily` tasks whose decisions are `approved`, plans internally and executes each end-to-end without asking the user questions in chat (skipping or calling `propose-decision` if blocked by a missing or conflicting decision), and logs each daily run's evidence and completion.
     - `harness-plan`: inspects an unplanned `one-time` task and its approved decisions, escalates blockers via `propose-decision` if needed, authors a concrete step-by-step plan, writes `## Plan` into the task via the CLI, validates, and stops so `/goal` becomes available.
     - `harness-work`: executes a planned `one-time` task (from `/goal` or the ready queue) strictly following `## Plan` and approved decisions, appends `## Unplanned Work` (if needed) and `## Evidence`, validates, and completes the task.
5. **Documentation & Protocol Synchronization:**
   - Update `AGENTS.md`, `PROTOCOL.md`, `README.md`, and `.harness/wiki/SCHEMA.md` so the `daily` vs `one-time` workflows, three-section prompt structure, `plan` command, plan-gated `/goal`, and immutable section rules are documented accurately and vendor-neutrally.
</task>

<constraints>
- **Stack & zero-dependency policy:** Use Node.js 22+ built-in modules and Vanilla HTML/CSS/JS only; add zero external npm packages, databases, or frontend build steps.
- **Protected files & human approval gate:** Never modify, move, or delete existing files in `.harness/master-prompts/**`; never hand-edit `.harness/wiki/index.md`, `.harness/wiki/log.md`, or `.harness/events/events.jsonl`; keep `approve` and `deprecate` strictly human-only in the web control plane (CLI exits `3`).
- **Vendor neutrality:** Keep `.harness/**`, `AGENTS.md`, `PROTOCOL.md`, `README.md`, and `.harness/wiki/SCHEMA.md` free of vendor-specific agent names while preserving the `.claude -> .agents` shared skill directory link.
- **Non-Goals (do NOT do):** Do not add a manual human "Approve Plan" button gate in the web UI (recording `## Plan` with all `depends_on` decisions approved is sufficient to unlock `/goal`); do not duplicate `tasks/<T-ID>/` directories for each daily run; do not fail `validate` on legacy tasks created under earlier section conventions.
- **Failure modes to prevent:** Exposing an execution `/goal` or allowing `complete` on an unplanned `one-time` task; allowing execution sessions to mutate `## Context`, `## Task`, `## Expected Output`, or `## Plan` after `claim`; re-queuing a `daily` task on the same local calendar day after it has already completed today; letting the `humanizer` pass corrupt code snippets, CLI flags, file paths, or task/decision IDs.
</constraints>

<acceptance_criteria>
- [ ] `new-task` and the web UI create tasks with `cadence` (`one-time` default or `daily`) and the three-section body (`## Context`, `## Task`, `## Expected Output`), while existing legacy tasks continue to pass `validate`.
- [ ] Completing a due `daily` task records dated run proof and `last_run_at`, logs a daily completion event, returns the task to `todo`, excludes it from `boot`'s due daily list for the remainder of the same local calendar day, and makes it due again on the next calendar day.
- [ ] For a `one-time` task, CLI `goal <T-ID>` and the web UI withhold the execution `/goal` (`Awaiting plan`) until `plan` writes `## Plan`; once `## Plan` exists, `/goal` displays the assignment referencing `## Plan`, and `complete` exits `3` if `## Plan` or `## Evidence` is missing or if any section prior to `## Unplanned Work` / `## Evidence` changed after `claim`.
- [ ] `.agents/skills/` contains self-contained `humanizer`, `harness-task`, `harness-plan`, `harness-daily`, and `harness-work` skills accessible through `.claude`, with `harness-task` enforcing the three-section template and `humanizer` prose review before saving.
- [ ] `node .harness/bin/harness.mjs validate` and `node --test ".harness/tests/*.test.mjs"` (including new tests for daily cadence, plan-gated `/goal`, section immutability, and legacy compatibility) pass with zero errors.
</acceptance_criteria>
