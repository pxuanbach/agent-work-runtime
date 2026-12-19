---
id: T-0001
type: task
cadence: one-time
title: "Research the google-research/harness2 architecture and compare it with AWR"
status: todo
summary: "Clone google-research/harness2 into the task folder, read its source to analyze the architecture, and propose improvements for agent-work-runtime in report.md."
created_at: 2026-12-18T23:41:58+07:00
updated_at: 2026-12-19T02:44:34+07:00
tags: [research, harness2, architecture]
links: [D-0003]
depends_on: [D-0003]
---

# Research the google-research/harness2 architecture and compare it with AWR

Clone google-research/harness2 into the task folder, read its source to analyze the architecture, and propose improvements for agent-work-runtime in report.md.

## Context

The repo `https://github.com/google-research/harness2` implements a self-adjusting harness mechanism (prompt, tool, guardrail, memory, skill, subagent) through recursive loops at the task level and the system level. The current project (`agent-work-runtime`) also runs on a harness model for agents through `.harness/`, `tasks/` and `decisions/`.

The user asked for direct research of the `harness2` source code, a comparison with the existing `agent-work-runtime` design, and all results saved inside the task folder (`tasks/<T-ID>/`). The scope is limited to analysis and proposals; the current `agent-work-runtime` source code stays unchanged.

## Task

1. Clone the repository `https://github.com/google-research/harness2` into `tasks/<T-ID>/harness2/`. Do not commit the `harness2` source into this repo's git (ignore it via `.gitignore`, or delete the clone folder after the report is done), and clean up the nested `.git` directory if it causes conflicts.
2. Read the documentation and main source modules in `tasks/<T-ID>/harness2/`, focusing on the project structure, the two recursion levels (task-level and harnessing-level), the Propose-Probe-Compose cycle, and the 8 editable harness components.
3. Compare each mechanism analyzed with the current `agent-work-runtime` architecture (`.harness/lib/`, `PROTOCOL.md`, `AGENTS.md`, `.agents/skills/`).
4. Write an English report (keeping technical terms as they are) at `tasks/<T-ID>/report.md`, citing the real file paths and symbols read in both repos, with a list of concrete improvement proposals for `agent-work-runtime`.
5. Record the report path and a summary of the verification results in `## Evidence` through the CLI `append` command.

## Expected Output

- [ ] The `google-research/harness2` source is cloned into `tasks/<T-ID>/harness2/` for study but is not tracked or committed in this repo's git (`git status` is clean for `harness2`), and `node .harness/bin/harness.mjs validate` still passes.
- [ ] The file `tasks/<T-ID>/report.md` clearly presents the `harness2` architecture, the two recursion levels, Propose-Probe-Compose and the 8 harness components, with file path and symbol citations that exist in the source.
- [ ] The report has a section that compares `harness2` and `agent-work-runtime` directly, stating similarities, differences and improvement proposals with their scope of impact.
- [ ] The current operational source code of `agent-work-runtime` is unchanged (only documentation and research data are added under `tasks/<T-ID>/`).
- [ ] `node .harness/bin/harness.mjs validate` exits with code `0` after `## Evidence` is updated.

## Plan

1. Capture the current `git status --short` output as a baseline before making changes. Clone `https://github.com/google-research/harness2` into `tasks/T-0001/harness2/` with `git clone --depth 1 https://github.com/google-research/harness2 tasks/T-0001/harness2`. If that directory already exists, remove it first. Delete `tasks/T-0001/harness2/.git` to avoid nested repository conflicts, and add `tasks/T-0001/harness2/` to `.gitignore` if it is missing. Run `git status --short` to verify `harness2` is untracked and ignored, and run `node .harness/bin/harness.mjs validate` to confirm exit code `0`. If cloning fails because of network or access errors, stop and escalate with `node .harness/bin/harness.mjs propose-decision --task T-0001 ...`; do not guess the repository contents.
2. Read the documentation and core source modules in `tasks/T-0001/harness2/`. Map the repository layout, the two recursion levels (task-level and harnessing-level), the Propose-Probe-Compose cycle, and the 8 editable harness components. Record exact file paths and symbol names as you read them.
3. Read the current `agent-work-runtime` code and docs without modifying operational files: `PROTOCOL.md`, `AGENTS.md`, `DESIGN.md`, `PRODUCT.md`, `.harness/bin/harness.mjs`, `.harness/server.mjs`, `.harness/lib/` (`events.mjs`, `frontmatter.mjs`, `goal.mjs`, `lifecycle.mjs`, `metrics.mjs`, `paths.mjs`, `sections.mjs`, `store.mjs`, `validate.mjs`, `wiki.mjs`), and `.agents/skills/` (`awr-task`, `awr-plan`, `awr-work`, `awr-daily`, `awr-humanizer`). Note exact file paths and symbol names for lifecycle gates, append-only task bodies, event logging, wiki indexing, validation, skill workflows, and human-only decision approval.
4. Write the English report at `tasks/T-0001/report.md`. Cover the `harness2` layout, both recursion levels, the Propose-Probe-Compose cycle, and the 8 editable harness components using exact file paths and symbol names from `tasks/T-0001/harness2/`. Add a direct comparison with `agent-work-runtime` covering similarities, differences, and trade-offs with cited paths and symbols from both repos. Finish with concrete improvement proposals for `agent-work-runtime` specifying the proposed change, expected impact, risks, and affected file scope. Check that every cited path and symbol exists in the files you read.
5. Run `git status --short` and `git diff` against the Step 1 baseline to confirm no operational code in `agent-work-runtime` changed. New changes from this task should be limited to `tasks/T-0001/report.md`, `.gitignore` if updated, `tasks/T-0001/index.md` via CLI `append`, and harness-maintained files under `.harness/wiki/` and `.harness/events/`. Confirm `tasks/T-0001/harness2/` does not appear in `git status --short`.
6. Write an evidence summary to a temporary file outside the repository noting `tasks/T-0001/report.md`, the clone and ignore verification, the `git status` check, and validation output. Run `node .harness/bin/harness.mjs append T-0001 --evidence-file <temp-evidence.md> --session <session>`, then delete the temporary file. Run `node .harness/bin/harness.mjs validate` (must exit `0`), and finish with `node .harness/bin/harness.mjs complete T-0001 --session <session>`.
