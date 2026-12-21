---
id: PROMPT-009
type: prompt
title: Lessons - Advisory Cross-Task Experience Library
status: draft
created_at: 2026-12-21T00:00:00+07:00
updated_at: 2026-12-21T00:00:00+07:00
tags:
  - agent-harness
  - lessons
  - experience-library
  - decisions
  - multi-project
links:
  - PROMPT-006
  - PROMPT-007
summary: Master prompt specifying an advisory, human-approved lesson layer distilled from completed tasks, classified by task type and labelled by project/workspace, promotable to a binding decision, adapted from the harness2 per-domain experience library without its self-modifying or model-judged mechanisms.
---
<context>
**Background.** This repository is the Agent Work Runtime (AWR): a work-orchestration system for AI agents in which a human is the only approval gate. No agent action takes effect until a human approves the decision behind it. Binding rules and knowledge currently live in "decisions", which a human approves. Each task keeps its own execution evidence.

**Current state.** When a task completes, what was learned (what worked, what failed, caveats per kind of work or per project) exists only scattered across that task's evidence. Later sessions have no systematic way to reuse it. An earlier research task (T-0001, which compared AWR with Google Research's harness2; a copy of harness2 is in the repo) proposed distilling lessons from completed tasks and judged the direction feasible. harness2 has a "persistent per-domain experience library".

**The real problem.** AWR will become the central place for tasks and decisions across many other projects and workspaces. If every return to a kind of work or to a project starts from zero, the agent repeats old mistakes and is slower than necessary. What is needed is a cross-task knowledge layer, filterable by task type and by project/workspace, so an agent returning to a corresponding task has more understanding to work from. Top priority is stopping the agent from repeating mistakes; second is letting the human reviewer see the knowledge accumulated.

**Why now.** The knowledge foundation must be right before AWR expands to many projects. If lessons can take effect on their own, or wrong data accumulates, it breaks AWR's own governance commitment.
</context>

<task>
Design and implement a cross-task knowledge layer ("lesson") for AWR, based on the idea of harness2's per-domain experience library but adapted to the human-gated governance model. Any change to the harness itself must go through the `harness-warden` skill's process (review against the architecture and invariants before editing, then implement and verify). Explore the codebase yourself first.

Required behaviour:
1. **Nature of a lesson.** A lesson is distilled from a completed task and is advisory only; it does not bind the agent. To make a lesson a binding rule, the human reviewer must promote it to a decision. You decide whether a lesson is a new entity or a variant of decision, provided the two statements above hold, lessons differ from decisions in binding force, and the system clearly distinguishes them.
2. **Effective only after human approval.** An agent may propose a lesson, but it is treated as trustworthy knowledge only after a human approves it through the human web interface. Agents never approve, and never edit an approved lesson.
3. **Classification and labelling.** The AI classifies a task by type of work and labels the project/workspace it belongs to. Lessons carry these labels so retrieval is scoped to the right context.
4. **Use during work.** When an agent starts or picks up a task, it can see the relevant lessons by task type and project/workspace. Reading and applying them is declared by the agent itself; they are not imposed automatically the way decisions are.
5. **Lifecycle.** A reviewer can mark a lesson outdated or reject it, and an outdated lesson is never presented as current knowledge.
6. **Explanation for users.** Document in the harness docs how a lesson differs from a decision, how the library is used during work, and why this design differs from harness2.
</task>

<constraints>
**Non-goals / failure modes to avoid:**
- A lesson (or any library data) taking effect without human approval.
- Wrong or outdated lessons still being used as trusted knowledge.
- Mechanically copying harness2: no self-modification of harness operating code, no model acting as judge or self-scoring selector, no infrastructure for parallel rollouts.
- Weakening any existing AWR gate or invariant (approval only by humans, status changes only via the CLI, auto-generated files never hand-edited, task spec locked after claim).

**Soft constraint:** keep retrieval narrow (an agent reads only the relevant part, not the whole library each session) so context does not bloat.

Where details are not specified here, choose what fits the existing codebase and its conventions.
</constraints>

<acceptance_criteria>
- [ ] An agent can propose a lesson from a completed task, and it has no effect until a human approves it through the human web interface; the CLI offers no path for an agent to approve or reject a lesson.
- [ ] Tasks are classified by type of work and labelled by project/workspace; lessons carry the matching labels, and retrieval by task type or by project returns exactly the relevant lessons.
- [ ] When an agent starts or picks up a task, it can see relevant approved lessons; unapproved or outdated lessons do not appear as current knowledge.
- [ ] The system makes clear that a lesson (advisory) differs from a decision (binding), and the reviewer has a path to promote a lesson to a decision.
- [ ] Harness docs are updated, including an explanation of lessons, how the library is used, and why it differs from harness2.
- [ ] All existing project checks and the existing test suite still pass; new tests cover the behaviours above, including refusal of agent self-approval.
- [ ] The work follows the `harness-warden` process, and the install bundle is refreshed as that skill requires.
</acceptance_criteria>
