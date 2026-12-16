---
name: awr-task
description: Turn a rough request into a harness task with cadence (daily or one-time), register open choices as review decisions, apply the awr-humanizer pass, validate, and stop. Use when a human asks to create or scope a task in this repository. Do NOT use to write ## Plan, claim, execute, or complete an existing task, or to approve or deprecate decisions.
version: 2.0.0
---

# awr-task

Create one well-formed harness task from a human request, register any open decisions, validate, and stop. Run commands from the repository root as `node .harness/bin/harness.mjs <command>`; add `--json` when parsing output.

## Role boundary

- Author the task specification and any `review` decisions only. Do not write `## Plan` (`awr-plan`), claim, execute, or complete the task.
- Approving or deprecating a decision is human-only in the web control plane (`node .harness/server.mjs`). The CLI refuses both with exit `3`.
- Never hand-edit `.harness/master-prompts/**`, `.harness/wiki/index.md`, `.harness/wiki/log.md`, or `.harness/events/events.jsonl`.
- Create tasks only when a human asks.

## Workflow

### 1. Inspect the harness first
1. Run `boot --json` to read approved decisions, due daily tasks, ready one-time tasks, in-progress tasks, and blocked tasks.
2. Run `list --type task` and `list --type decision` (metadata only). Run `show <ID>` only on closely related items.
3. If an open task already covers the request, stop and ask the human whether to reuse it instead of creating a duplicate.

### 2. Clarify cadence and requirements (bounded)
Pin down **cadence (`daily` vs `one-time`)**, context, concrete task, and expected output:
- Ask whether the task is `one-time` (single completion, planned before `/goal`) or `daily` (recurring on each local calendar day). Infer only when unambiguous.
- Ask 3 to 5 numbered questions per round, at most 2 rounds, with a recommended option `(Recommended: B, reason)`. Skip rounds when the request is already clear.
- Turn vague adjectives into testable checks.

### 3. Surface open decisions
Identify technical or product choices that need human sign-off:
- Reuse existing `approved` or `review` decisions via `--depends-on`.
- Mark new open choices to create with `propose-decision` right after `new-task`. Zero new decisions is valid when nothing is ambiguous.

### 4. Draft with the three-section template and humanize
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
- Write bodies to temporary files outside the repository and pass `--body-file` (avoids PowerShell quoting issues), then delete the temporary files.

### 5. Register and validate
1. Create the task:
   `new-task --title "<imperative title>" --summary "<one line>" --cadence <one-time|daily> --tags a,b --depends-on <existing D-ids> --links <related ids> --body-file <task-body.md>`
2. For each new decision, run immediately after:
   `propose-decision --task <T-ID> --title "<question>" --summary "<one line>" --body-file <decision-body.md> --session awr-task`
3. Run `validate` (must exit `0`) and `show <T-ID>` to confirm final status (`todo` or `blocked`), `cadence`, `depends_on`, and `links`.

### 6. Output status and stop
Run `goal <T-ID>` (without `--json`).
- For `one-time` tasks, `goal` reports **Awaiting plan** (no execution `/goal` is issued until `awr-plan` records `## Plan`).
- For `daily` tasks, `goal` reports daily run status (`Due today` or `Blocked`).

Reply concisely with:
- **Task:** `<T-ID>` title, `cadence`, and status (`todo` or `blocked`).
- **Needs human approval:** each `D-xxxx` with its one-line question and recommendation (approve in `node .harness/server.mjs`), or `none`.
- **Next step:** for `one-time` tasks, state `Awaiting plan` and point to `awr-plan`; for `daily` tasks, note that `awr-daily` runs it when due.

Then **stop**.
