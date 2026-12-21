---
id: PROMPT-007
type: prompt
title: Decision Consult Gate
status: approved
created_at: 2026-12-20T01:04:23+07:00
updated_at: 2026-12-20T01:04:23+07:00
tags:
  - agent-harness
  - decisions
  - consult
  - skills
  - gate
links:
  - PROMPT-004
  - PROMPT-006
summary: Master prompt specifying a mandatory, verifiable decision-selection step before any agent work, with every /awr- skill starting by reviewing approved decisions and applied decisions visible to reviewers.
---
<context>
**Background.** This repo is a harness that coordinates AI agents: humans and agents work together through tasks and decisions stored as Markdown with metadata, operated through a CLI and a web control plane. Agents work through the `/awr-` skills, each tied to a stage or a kind of work such as creating tasks, planning, executing one-time tasks, and running daily tasks. Humans are the only ones who approve decisions. Explore the codebase, the protocol documents, and the skills yourself to learn how the harness currently works.

**Current state.** Approved decisions are the set of rules that humans set for the whole workspace. Everything an agent does here, including writing tasks, must follow the relevant decisions. At startup, the agent only receives a short summary of the decisions. It has to open the full content on its own, and the skills currently only remind it to read the decisions attached directly to the task. The step of reviewing decisions is mixed in with other steps, so the todo list the agent builds does not include it. The harness does not check whether the agent has reviewed the decisions, and it does not notice when a decision is added or changed while a task is running.

**The real problem.** Following decisions depends entirely on the agent's discipline. An approved rule, for example "task content is always written in English", can be missed without leaving any trace. Humans also have no place to see which decisions the agent followed.

**Why now / what is at stake.** The harness is designed so that agents act only on decisions that humans have approved. If choosing decisions is not enforced, not tied to the right worker, and not visible to the reviewer, that principle is only theory.
</context>

<task>
Make selecting and reading the relevant decisions a mandatory, verifiable step before any work an agent does in the workspace. The harness does not decide for the agent which decisions are relevant: the agent chooses from the summaries, and the harness ensures the choice is deliberate and is revisited when decisions change.

Requirements:

0. **Following decisions is mandatory.** The agent must follow the relevant approved decisions whenever it does anything with a task (create, plan, execute, run daily) and whenever any `/awr-` skill is triggered. Declaring decisions is only evidence that the agent reviewed them; it does not replace following them. What the agent produces (task content, plan, code, evidence) must comply with the declared decisions. Every `/awr-` skill states this principle in its role-boundary section.
1. **The agent chooses, the harness records.** Before creating a task, writing a plan, or claiming a task to work on, the agent must explicitly declare the decisions it applies. If no decision is relevant, the agent declares that with a reason. The harness gives the agent the full content of the chosen decisions and stores the declaration.
2. **Decisions attached to the task are mandatory.** The agent may not skip a decision that a human attached to the task. It may only choose additional ones beyond that list.
3. **Block before the work, not after.** The agent cannot claim a task without a declaration. The same applies to writing a plan and creating a task.
4. **A declaration belongs to whoever made it.** A declaration made in one session cannot be used by another. For example, if the planning session declared, the execution session must still declare on its own. A session without an identity cannot pass the check.
5. **Detect changes without unnecessary friction.** If a chosen decision is edited or removed, or a new decision is approved after the declaration, the agent must review again before completing the task. While work is in progress, the harness only warns and does not block.
6. **The reviewer can see it.** When a task is completed, the list of decisions the agent applied (or the reason no decision applied) must be where humans read when reviewing the result. The plan also states the decisions applied.
7. **Skills reflect the right order.** Whenever any `/awr-` skill is triggered, the skill's first step is to start up and review the list of approved decisions to choose the ones to follow in the session. This does not depend on whether the skill works with a task. This step must be separate and clearly named so the agent's todo list includes it. The protocol documents are updated to this order as well.
8. **Missing rule, propose one.** When the work needs a rule that no decision covers, the agent uses the existing decision-proposal mechanism and does not make up its own rule.
</task>

<constraints>
- **Non-goals:**
  - Do not let the harness infer which decisions are relevant.
  - Do not add a scope concept to decisions, because every approved decision applies to the whole workspace.
  - Do not automatically check the content of results (for example the language of a task). Humans check whether results comply with decisions, using the list of decisions applied.
  - Do not change the web UI. Do not change humans' authority to approve decisions.
  - Do not change the existing decision-creation paths, including the path that creates already-approved decisions after a task is created, which is being implemented in parallel. Check the current state of that path and do not overwrite it.
- Respect every repo rule about files only the CLI writes, master specifications that must not be edited, task content that is immutable after claim, and the exit code conventions.
- Go through the existing state and event recording mechanisms; do not create a parallel mechanism. Do not add external dependencies.
- A workspace with no decisions must work as before. Tasks in progress at rollout time must be guided to declare, not fail.
- Failure modes to avoid:
  - Blocking by mistake when there are no decisions to choose.
  - Treating a decision as changed when only whitespace differs.
  - One new decision halting every running task.
  - Block messages that do not say how to fix the problem.
  - Skills describing an order different from what the harness actually checks.
</constraints>

<acceptance_criteria>
- [ ] Every `/awr-` skill states in its role-boundary section that all work done while the skill is triggered must follow the relevant approved decisions, and that declaring does not replace following.
- [ ] The agent cannot create a task, write a plan, or claim a task when its session has not declared the decisions it applies.
- [ ] A declaration that omits a decision attached to the task is refused. A "no decisions" declaration requires a reason.
- [ ] A declaration from one session does not let another session pass the check.
- [ ] A chosen decision being edited or removed, or a new decision approved after the declaration, blocks task completion until the agent declares again. During work there is only a warning.
- [ ] After a task is completed, the reviewer sees the list of decisions applied where they read the result. The plan also states the decisions applied.
- [ ] Every `/awr-` skill has a first step that starts up and reviews the approved decisions, separate and clearly named. The protocol documents match that order.
- [ ] Every block message states the reason, the related decisions, and how to fix it.
- [ ] There are tests for each behavior above. The full test suite and the workspace validity check both pass.
</acceptance_criteria>
