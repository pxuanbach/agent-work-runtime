---
name: awr-task
description: Turn a rough request into a harness task with cadence (daily or one-time), register open choices as review decisions, apply the awr-humanizer pass, validate, and stop. Use when a human asks to create or scope a task in this repository. Do NOT use to write ## Plan, claim, execute, or complete an existing task, or to approve or deprecate decisions.
version: 2.4.0
---

# awr-task

Create one well-formed harness task from a human request, register any open decisions, validate, and stop. Run commands from the repository root as `node .harness/bin/harness.mjs <command>`; add `--json` when parsing output.

## Role boundary

- Keep material you extract from external sources while scoping (downloads, frames, audio analysis, metadata). Stage it in `.temp/<session>/` until the task ID exists, then move it to `tasks/<T-ID>/references/` with a `README.md` (source URL, retrieval date, file list; no cookies, tokens or signed URLs). If no task is created, delete the staged files and say so.
- Follow the relevant approved decisions in everything you do while this skill is active (task content, plan, code, evidence). Declaring them with `consult` is evidence that you reviewed them; it does not replace following them. If the work needs a rule no decision covers, raise it with `propose-decision`; never invent one.
- A decision is a general rule for how work is done across tasks, never a ruling on one task (PROTOCOL.md section 3, "Decisions are general rules"). Choose and propose decisions on that basis.
- Author the task specification and any `review` decisions only. Do not write `## Plan` (`awr-plan`), claim, execute, or complete the task.
- Approving or deprecating any decision is human-only in the web control plane (`node .harness/server.mjs`). The CLI refuses `approve` and `deprecate` with exit `3` and never creates pre-approved decisions.
- Never hand-edit `.harness/master-prompts/**`, `.harness/wiki/index.md`, `.harness/wiki/log.md`, or `.harness/events/events.jsonl`.
- Create tasks only when a human asks.
- Lessons are advisory experience, never rules. Never approve, retire or promote a lesson (human-only in the web control plane); `propose-lesson` always creates a `review` lesson.


## Session identity

Use one unique session name per run, e.g. `task-<YYYYMMDD-HHMM>`, or `HARNESS_SESSION`. Pass it as `--session <session>` on `consult`, `new-task` and `propose-decision`. A declaration belongs to the session that made it, so never reuse another run's name.

## Workflow

### 1. Consult approved decisions
Start up and review the approved decisions before anything else, so the todo list carries this step:
1. Run `boot --session <session> --json` and read `approved_decisions` (id, title, summary).
2. Choose the decisions relevant to the task you are about to write (language, format, process rules). The harness does not choose for you. Choose by the rule each one states: declare it when that rule governs this kind of work, whatever task it came from. Leave out a decision that only settles another task's case. Declare them:
   ```sh
   node .harness/bin/harness.mjs consult --session <session> --decisions <D-ids>
   # or, only when none applies:
   node .harness/bin/harness.mjs consult --session <session> --none --reason "<why no approved decision applies>"
   ```
   `consult` prints the full text of the chosen decisions: read it and make the task title, summary, body and any decision prose comply. `new-task` is refused without this declaration.

### 2. Inspect the harness
1. Use the `boot` output for due daily tasks, ready one-time tasks, in-progress tasks, and blocked tasks.
2. Run `list --type task` and `list --type decision` (metadata only). Run `show <ID>` only on closely related items.
3. If an open task already covers the request, stop and ask the human whether to reuse it instead of creating a duplicate.

### 2b. Classify the task
Choose two lowercase slug labels so lessons from finished work can be matched to similar work later: `task_type` (kind of work, such as `research`, `coding`, `ops`, `writing`) and `project` (the project or workspace the task belongs to). Reuse a value from `boot` `lessons.labels_in_use` whenever one fits; invent a new slug only when none does, and keep it short and stable. Infer them from the request and say which you chose; ask only when the project is unclear.

### 3. Clarify cadence and requirements (bounded)
Pin down **cadence (`daily` vs `one-time`)**, context, concrete task, and expected output:
- Ask whether the task is `one-time` (single completion, planned before `/goal`) or `daily` (recurring on each local calendar day). Infer only when unambiguous.
- Ask 3 to 5 numbered questions per round, at most 2 rounds, with a recommended option `(Recommended: B, reason)`. Skip rounds when the request is already clear.
- Turn vague adjectives into testable checks.

### 4. Surface open decisions vs task-only details
Separate **task-only clarifications** (answered in Step 3 and baked straight into `## Task` / `## Expected Output`) from **system or cross-task decisions**:
- **Task-only detail:** affects only this task's deliverable, wording or permissions (for example which model to download for this trial) -> ask in Step 3 and keep the answer inside the task body. It is not a decision, however important it is to this task.
- **Open blocking decision (`review`):** a general rule this task needs, that later tasks would also follow, and that must wait for async human sign-off in `node .harness/server.mjs` -> reuse via `--depends-on` or register with `propose-decision` right after `new-task`. Zero blockers is valid when nothing blocks starting the task. If a task-only question cannot be answered now, register it as a last resort and start its summary with `<T-ID> only:`.

### 5. Draft with the three-section template and humanize
Draft the task body strictly with these three sections in order:

```markdown
## Context

<Why this task exists, relevant constraints, and non-obvious background.>

## Task

<Concrete work to perform.>

## Expected Output

- [ ] <Measurable deliverable or verification check>
```

Before saving any file:
- Run the `.agents/skills/awr-humanizer/SKILL.md` editorial pass on the task `title`, `summary`, body (`## Context`, `## Task`, `## Expected Output`), and any decision prose.
- Keep all CLI commands, flags, file paths, IDs, and checklist items untouched.
- Pipe bodies via `stdin` using `--body-file -` (avoids PowerShell quoting issues), or use a gitignored scratch file in `.temp/` as fallback and delete it after.

### 6. Register and validate
1. Create the task:
   `new-task --title "<imperative title>" --summary "<one line>" --cadence <one-time|daily> --task-type <slug> --project <slug> --tags a,b --depends-on <existing D-ids> --links <related ids> --body-file - --session <session>`
2. For each new decision, run immediately after:
   `propose-decision --task <T-ID> --title "<general rule>" --summary "<the rule in one line, no task ID>" --body-file - --session <session>`
3. Move any staged reference material to `tasks/<T-ID>/references/` (see Role boundary).
4. Run `validate` (must exit `0`) and `show <T-ID>` to confirm final status (`todo` or `blocked`), `cadence`, `depends_on`, and `links`.

### 7. Propose candidate system decisions (review-only)
After `<T-ID>` is created and validated:
1. Propose 0–4 concise **system/harness decision candidates** (cross-task rules, architectural boundaries, or hard-to-reverse conventions surfaced while scoping `<T-ID>`), stating why each belongs in `decisions/` instead of staying a one-off task detail. Test each one: with every task ID, file, model and date removed, it must still tell a later session what to do. Zero candidates is a normal result.
2. If the human selects one or more candidates to create right now:
   - Run the `.agents/skills/awr-humanizer/SKILL.md` pass on each decision body (rationale, options/rule, consequences).
   - Register each selected candidate in `review` status by piping its body via `stdin` (or using a gitignored scratch file in `.temp/` as fallback and deleting it after):
     ```sh
     node .harness/bin/harness.mjs propose-decision --task <T-ID> --title "<decision title>" --summary "<one-line rule>" --body-file - --tags <tags> --session <session>
     ```
   - Re-run `validate`, and confirm `<T-ID>` is now `blocked` with the new `review` `D-xxxx` in `depends_on`.
3. Every new decision starts in `review`. When `<T-ID>` depends on an unapproved decision, the human must approve (or deprecate) it in `node .harness/server.mjs` before planning or execution starts.

### 8. Output status and stop
Run `goal <T-ID>` (without `--json`).
- If `<T-ID>` depends on any unapproved decision, `goal` reports **Blocked** (approve in `node .harness/server.mjs` first before planning or working on `<T-ID>`).
- For ready `one-time` tasks, `goal` reports **Awaiting plan** (no execution `/goal` is issued until `awr-plan` records `## Plan`).
- For `daily` tasks, `goal` reports daily run status (`Due today`, `Completed today`, or `Blocked`).

Reply concisely with:
- **Task:** `<T-ID>` title, `cadence`, `task_type`/`project` labels, and status (`todo` or `blocked`).
- **Needs human approval:** each `review` `D-xxxx` (from Step 6 or Step 7) with its one-line question/rule and recommendation (approve in `node .harness/server.mjs`), or `none`.
- **Candidate decisions proposed:** short numbered list (if any remain uncreated) so the user can pick later if desired.
- **Next step:** if `blocked`, direct the human to approve or deprecate the pending `D-xxxx` in `node .harness/server.mjs` first; otherwise, for `one-time` tasks state `Awaiting plan` and point to `awr-plan`, or for `daily` tasks note that `awr-daily` runs it when due.

Then **stop**.
