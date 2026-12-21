---
id: PROMPT-008
type: prompt
title: Stdin for --*-file Flags & Inline Argument Parsing
status: approved
created_at: 2026-12-21T13:46:09+07:00
updated_at: 2026-12-21T13:46:09+07:00
tags:
  - agent-harness
  - cli
  - stdin
  - skills
  - docs
links:
  - PROMPT-003
  - PROMPT-004
  - PROMPT-007
summary: Master prompt specifying stdin reads when any --*-file flag receives a lone dash, correct parsing of inline values starting with --, and docs and awr-* skills that prefer stdin over temp files.
---
<context>
**Background.** This repository runs a work-management runtime for agents through an internal CLI. It comes with protocol documentation and a set of workflow skills (creating tasks, planning, executing one-time work, and daily work). Every state change and every content record goes through the CLI, so that precondition checks and data integrity are enforced.

**Current state.** To pass long multi-line text into the CLI (completion evidence, plans, decision bodies, out-of-plan findings), a user or agent has two options. They can pass the string directly as a command-line argument. Or they can write a temp file and pass its path to the file-accepting flags.

**Core problem.** Passing strings directly on Windows is prone to quoting errors. The argument parser also misreads the value as a new flag when the content starts with two dashes (for example, a markdown horizontal rule). Meanwhile, the docs and skills currently force a workflow of creating a temp file outside the repo, passing its path, then deleting it. This adds repetitive mechanical work at the step where data enters the CLI.

**Why this needs fixing.** Fixing this input bottleneck removes the create-and-delete temp-file loop from every run. It also fixes the inline argument-parsing bug for good, without weakening any of the system's validation mechanisms or storage structure. This is a direct change request from the repo maintainer and does not need a new task in the work-management flow.
</context>

<task>
Upgrade the runtime's CLI to support reading content from `stdin`, fix the parsing bug for inline arguments that start with two dashes, and update the protocol docs and workflow skills to match. Explore the codebase yourself first to understand the source structure, the docs, and the existing test suite before making changes.

Functional requirements:
1. **`stdin` support for every file-accepting flag:** When any content-file flag (plan, evidence, decision body, unplanned findings) receives the value `-`, the CLI must read the full UTF-8 content from `stdin` instead of looking for a file on disk. Empty-input checks, state/session checks, and the write mechanism that runs after reading stay exactly as they are today.
2. **Fix inline argument parsing:** The command-line parser must correctly receive string values for text-accepting flags even when the value starts with `--` (for example `---`). It must not turn that value into a new flag, and must not drop the value of the preceding flag.
3. **Update the protocol docs and workflow skills:** Update the protocol docs and the related workflow skills (including daily, planning, task creation, and execution). They should prefer passing content through `stdin` (`-`), or using a temp file in a scratch/gitignored directory as a fallback, instead of requiring a temp file outside the repo. If the repo holds copies or mirrors of the skills, update them in sync.
4. **Add tests:** Add automated tests for both the `stdin` (`-`) read path and the case where an inline value starts with `--`.
</task>

<constraints>
- Make the code, doc, and test changes directly in the repo, acting as the system maintainer. Do not create a new task through the harness flow for this request.
- Keep the current evidence storage mechanism exactly as it is (do not split one-time task evidence into a separate file). Do not change the state/session/decision gates.
- Do not edit, overwrite, move, or delete the original spec files in the repo's master prompts area.
- Do not build out-of-scope features such as an evidence manifest or any new deliverable post-check mechanism.
- Keep the ability to read from ordinary file paths in the file-accepting flags, so backward compatibility is preserved.
- For details not specified here (such as input edge cases or test structure), choose whatever best fits the codebase and its existing conventions.
</constraints>

<acceptance_criteria>
- The CLI commands that accept content files (plan, evidence, decision body, unplanned findings) read and process multi-line content successfully when `-` is passed via `stdin`. This holds even when the content has special characters or starts with `--`.
- The CLI commands that accept direct text handle string values starting with `--` correctly. They report no missing-value error and do not misread the value as a flag.
- The protocol docs and workflow skills (and their mirror copies, if any) no longer require creating a temp file outside the repo, and they describe `stdin` (`-`) usage accurately.
- The original master prompts area and the existing data storage format are unchanged.
- The project's whole existing test suite and the newly added tests all pass.
</acceptance_criteria>
