---
id: PROMPT-003
type: prompt
title: Directory-Per-Task Storage, Append-Only Completion Evidence & Asset Rendering
status: approved
created_at: 2026-12-15T09:25:41+07:00
updated_at: 2026-12-15T09:25:41+07:00
tags:
  - agent-harness
  - okf
  - evidence
  - web-ui
links:
  - PROMPT-001
  - PROMPT-002
summary: Master prompt specifying directory-per-task storage (tasks/<T-ID>/index.md + assets), append-only task bodies with Unplanned Work and Evidence sections, a completion evidence gate, and safe image rendering in the web control plane.
---

<context>
**Background.** `agent-work-runtime` is a local, agent-agnostic work harness built around OKF Markdown records, a deterministic CLI, and a lightweight web control plane. Humans define tasks and approve decisions, while AI agents claim tasks, follow only approved decisions, and transition work through gated CLI commands.

**Current state.** Today each task is stored as a single flat Markdown file, the completion gate checks only task ownership, schema validity, and decision approval status, and the web Markdown renderer ignores image syntax and lacks a safe static route for task-scoped attachments.

**The real problem.** Without a dedicated home for task artifacts or an evidence check at completion time, agents can close tasks without verifiable proof of work, overwrite original task specifications when adding notes, or leave visual artifacts unreadable in the control plane.

**Why now / what is at stake.** Moving each task into its own self-contained folder and requiring append-only, evidence-based completion ensures every closed task preserves its original acceptance contract intact while providing auditable proof—including optional screenshots—inside the existing zero-dependency runtime.

The repository is `agent-work-runtime`. Explore it directly to understand the current storage layout, lifecycle gates, schema rules, web server, and test suite.
</context>

<task>
Upgrade `agent-work-runtime` so every task is stored as a self-contained directory and cannot be completed without preserving prior task content and recording verifiable completion evidence.

Requirements:
1. **Directory-per-task storage layout:** Store each task under `tasks/<T-ID>/` containing `index.md` (with OKF YAML frontmatter and Markdown body) alongside any task-related assets such as evidence images (e.g., inside `tasks/<T-ID>/` or `tasks/<T-ID>/assets/`). Update storage loading, ID/filename validation, wiki indexing, `/goal` handoff references, and schema documentation to use this layout consistently.
2. **Append-only body preservation & emergent work:** Treat existing task body content (title, summary, context, scope, non-goals, acceptance criteria, assumptions) as immutable once created, except for frontmatter metadata updates managed by CLI lifecycle commands. Support recording unexpected findings or scope additions discovered during execution in a dedicated `## Unplanned Work` section appended after prior task content, and provide safe CLI-managed appending or immutability verification (e.g., `--evidence-file` / `--unplanned-file` or verifying prior sections remain unchanged on `complete`) so agents do not overwrite earlier task details.
3. **Evidence-based completion gate:** Require a non-empty `## Evidence` section at the end of the task body before `complete` transitions a task to `done`. Refuse `complete` with exit code `3` when `## Evidence` is missing or contains no substantive proof (commands run, observed test/check outputs, changed artifacts, or optional image references). Image attachments must remain optional whenever text/command evidence suffices, and existing legacy `done` tasks must continue to pass `validate`.
4. **Control plane asset serving, file metadata & image rendering:** Update item detail responses so the displayed `File` path resolves accurately to `tasks/<T-ID>/index.md`. Expose a read-only static asset route in the local control plane server scoped strictly to files inside `tasks/<T-ID>/` (rejecting any path traversal outside the task directory and restricting responses to safe web asset/image MIME types). Update the Markdown renderer to render Markdown image syntax (`![alt](src)`) as `<img>` elements resolving relative paths against that task's directory.
5. **Protocol & skill alignment:** Update agent protocol documentation, OKF schema conventions, and shared task-execution skills to document the `tasks/<T-ID>/index.md` layout, the append-only `## Unplanned Work` and `## Evidence` sections, and the optional asset convention.
</task>

<constraints>
- **Stack & zero-dependency policy:** Use Node.js 22+ built-ins and Vanilla HTML/CSS/JS only; add no external packages, external databases, or frontend build steps.
- **Strict agent-agnosticism & human approval gate:** Keep all runtime code, CLI flags, schemas, and English section names (`## Unplanned Work`, `## Evidence`) vendor-neutral, and preserve the rule that only humans can approve or deprecate decisions in the web control plane.
- **Protected & generated files:** Never modify `.harness/master-prompts/**` or permit runtime tooling to write into it; keep `.harness/wiki/index.md`, `.harness/wiki/log.md`, and `.harness/events/events.jsonl` exclusively maintained by CLI/server operations.
- **Security:** Prevent directory traversal and arbitrary filesystem reads when serving task assets; do not execute inline HTML/JS inside rendered Markdown or image attributes.
- **Non-Goals (do NOT do):** Do not add binary file upload forms or endpoints to the web UI, do not require images when command/test evidence is sufficient, do not retroactively fail validation on existing `done` tasks created before this rule, and do not add external URL proxying.
</constraints>

<acceptance_criteria>
- [ ] Creating a new task writes `tasks/<T-ID>/index.md` with valid OKF frontmatter, and `boot`, `show`, `list`, `goal`, `claim`, `propose-decision`, `complete`, `validate`, and `reindex` operate cleanly on the directory-per-task structure.
- [ ] `complete` exits with code `3` and a clear error message if the task has no `## Evidence` section or if its `## Evidence` section is empty, and exits `0` when valid evidence is recorded (both with and without attached images).
- [ ] Recording `## Unplanned Work` (when needed) and `## Evidence` leaves all preceding task sections intact and updates only allowed frontmatter metadata (`status`, `completed_at`, `updated_at`) plus the appended sections.
- [ ] Viewing a task in the web control plane displays `tasks/<T-ID>/index.md` as the item's `File` path and renders Markdown images (`![alt](src)`) inside `## Evidence` via safe task-scoped asset URLs, while requests attempting `..` traversal or access outside `tasks/<T-ID>/` are rejected with `403` or `404`.
- [ ] Existing legacy `done` tasks without `## Evidence` remain valid under `validate`, and `node .harness/bin/harness.mjs validate` plus `node --test .harness/tests/harness.test.mjs` pass with zero errors.
</acceptance_criteria>
