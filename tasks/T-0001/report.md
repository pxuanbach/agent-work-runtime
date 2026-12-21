# Research: google-research/harness2 architecture vs agent-work-runtime (AWR)

- Task: T-0001 — Research the google-research/harness2 architecture and compare it with AWR
- Date: 2026-12-20
- Session: `crux-alpha`
- Governing decision: D-0003 (write harness records and outputs in English)
- Scope: analysis and proposals only. No operational source of `agent-work-runtime` (`.harness/lib/`, `.harness/bin/`, `.harness/server.mjs`, `.harness/web/`, `PROTOCOL.md`, `AGENTS.md`, `DESIGN.md`, `PRODUCT.md`, `.agents/skills/`) was modified. The only repository changes are the ignored research clone, one `.gitignore` line explicitly directed by Plan Step 1, this report, and CLI-appended task evidence.

> Path convention. Upstream `harness2` paths below are relative to the clone root `tasks/T-0001/harness2/`. The Python package is the inner directory, so upstream `harness2/core/recursion.py` is at repository path `tasks/T-0001/harness2/harness2/core/recursion.py`. AWR paths are relative to this repository root, e.g. `.harness/lib/lifecycle.mjs`.

---

## 1. Executive summary

`harness2` is an autonomous **recursive agent-harness optimization** framework. While model weights stay fixed, it rewrites the agent's own runtime harness — prompts, guardrails, memory, tool guidance, subagents, skills, scripts, and plugins — and adopts better variants from real rollout evidence. Its two recursion loops are:

1. **Task-level recursion** — a contrastive **Propose–Probe–Compose** (PPC) cycle inside one task, scaled wide (`parallel` / token `agg`) or deep (`sequential` / token `seq`), with blind, score-free selection of the final candidate.
2. **Harnessing-level recursion** — a persistent per-domain **experience library** of adopted harnesses plus model-distilled lessons (`cue` / `lesson` / `evidence` / `confidence`) that is threaded across tasks and retrieved by later refinement sessions.

AWR is a deliberately **human-gated work runtime**. It has no autonomous self-modification loop. Tasks are human-authored and human-planned, agents claim and execute them under a locked, append-only specification, every binding decision is human-approved (`review -> approved | deprecated`), and completion is gated by content hashes, an append-only event log, schema/link validation, and a `## Decisions Applied` record written by the CLI. Its persistent memory is the human-curated `decisions/` set plus per-task `## Evidence`, not an auto-distilled lesson library.

The two systems share the same deep shape — file-based append-only state, explicit transition gates, a clean method/executor/data split, persistent cross-task memory, resume/drift detection, and an external authority that withholds ungrounded self-validation (offline judge / human approver). They differ most in **autonomy**: `harness2` lets a model propose, probe, compose, and blindly select harness edits; AWR reserves every binding adoption and approval to a person. The proposals in Section 5 borrow `harness2`'s *evidence discipline and memory/retrieval ideas* while keeping AWR's human gate intact. They are recommendations only; this task implements none of them in operational code.

---

## 2. Scope, method, and provenance

- Cloned with `git clone --depth 1 https://github.com/google-research/harness2 tasks/T-0001/harness2` (exit code 0). Per Plan Step 1, the nested `tasks/T-0001/harness2/.git` directory was removed so the clone is plain source with no embedded repository, and `tasks/T-0001/harness2/` was added to `.gitignore` (line 6). `git check-ignore -v tasks/T-0001/harness2/` reports `.gitignore:6:tasks/T-0001/harness2/`, and `tasks/T-0001/harness2/` does not appear in `git status --short`.
- The clone is a shallow snapshot with its VCS metadata removed. **No upstream commit hash was captured before `.git` deletion**, so this report cannot pin an exact upstream revision; it cites only the working-tree files and symbols that were actually read (see Section 6). This provenance gap is itself the subject of Proposal P5. No repository contents were guessed; the clone succeeded on the first attempt, so the Plan's network-failure escalation (`propose-decision`) was not needed.
- Read the top-level documentation (`README.md`, `pyproject.toml`) and the core package modules listed in Section 6.1. The benchmark adapters (`harness2/benchmarks/`), the second executor (`harness2/substrate/codex.py`), the offline judge/report CLIs (`harness2/cli/judge.py`, `harness2/cli/report.py`, `harness2/core/judge.py`, `harness2/core/report.py`), and `docs/BENCHMARKS.md` / `docs/SETUP.md` were not opened line-by-line; claims about them are limited to what their protocols, entry points, or callsites in read files establish.

---

## 3. The `harness2` architecture

### 3.1 Repository layout and stack

From the clone root:

- Python 3.12 package (`pyproject.toml:11` `requires-python = ">=3.12,<3.14"`), no runtime dependencies by default (`pyproject.toml:20` `dependencies = []`), optional `render` and `bridge` extras (`pyproject.toml:22-24`).
- Console scripts (`pyproject.toml:26-33`): `harness2` -> `harness2.cli.run_sweep:main`, plus `harness2-judge`, `harness2-report`, `harness2-setup`, `harness2-check`, `harness2-demo`, `harness2-bridge`.
- Top-level package `harness2/`:
  - `harness2/core/` — the method: `spec.py`, `tree.py`, `context.py`, `proposer.py`, `recursion.py`, `schedule.py`, `selection.py`, `library.py`, `ledger.py`, `prompts.py`, `judge.py`, `report.py`, `runmark.py`, `metrics`-free accounting lives in `ledger.py`.
  - `harness2/substrate/` — executor framework adapters: `base.py`, `opencode.py`, `codex.py`.
  - `harness2/benchmarks/` — benchmark adapters and runners: `jobbench.py`, `lab.py`, `workbuddy.py`, `tasks.py`, `jb_opencode_runner.py`, `wb_render.py`.
  - `harness2/cli/` — command-line drivers: `run_sweep.py`, `judge.py`, `report.py`, `setup.py`, `check.py`, `demo.py`, `bridge.py`, `_common.py`.
  - Package-level `config.py`, `demo.py`, `install.py`, `preflight.py`.
- Supporting directories: `docs/` (`BENCHMARKS.md`, `EXPERIMENTS.md`, `SETUP.md`), `scripts/` (benchmark setup and shell runners), `tests/`, `assets/`, `third_party/`, `dependencies/`.

The README states the thesis directly: a **harness** is "the system around a model that enables it to act as an agent: prompts, tools, memory, skills, orchestration, and more"; **harnessing** is "the process of optimizing that system" (`README.md:19-21`). Harness² "connects two levels of recursion while keeping model weights fixed" (`README.md:25`).

### 3.2 Layered seams and core protocols

The architecture is explicitly three-way separated. `harness2/core/spec.py:15-20` states the seam: "method (recursion, prompts, selection, library), substrate (the agent framework a solver rollout runs under) and benchmark (a `BenchSpec` value plus an adapter)" stay separate, with an independent proposer/selector `ChannelSpec`.

Key types in `harness2/core/spec.py`:

- `ChannelSpec` (`spec.py:36-48`) and `CHANNELS = ("claude_cli", "opencode")` (`spec.py:33`): how to reach one model on the improver/selector channel; `resolve_channel_model` (`spec.py:51-86`) is the single channel-to-model mapping and rejects lone kind/model overrides.
- `BenchPrompts` (`spec.py:89-126`): benchmark-shaped prompt text. Its `__post_init__` rejects measurement vocabulary — `"benchmark"`, `"evaluation"`, `"grader"`, `"rubric"`, `"score"` — in fields that must "describe the WORK, not its measurement" (`spec.py:119-126`). This is a prompt-level guard against leaking grading into the improvement loop.
- `BenchSpec` (`spec.py:132-173`): frozen static description of one (benchmark, substrate) cell — `install_mode`, `prompts`, `channels` (`proposer` and `selector`), `leak_globs`, `allow_subagents`, `reserved_scripts`, `proposer_deliverables`, `state_deliverable`, `obs_trunc`. `INSTALL_MODES` (`spec.py:129`) includes `workspace_agents_md`, `home_dir_jinja`, `workspace_config`, `codex_root`.
- `RunView` (`spec.py:176-187`): what the method knows about a finished rollout — `label`, `run_id`, `run_dir`, `ok`, `delivered`, `cost_usd`, `wall_s`, `error`. The class docstring is explicit: **"Never carries a score."**
- `SubstrateLike` (`spec.py:190-197`) and the fuller `harness2/substrate/base.py:Substrate` protocol (`base.py:47-80`): `name`, `surface() -> SurfaceSpec`, `materialise(...)`, `execute(...)`, `read_trajectory(...)`, `preflight()`. `Install` (`base.py:26-32`), `RunRequest` (`base.py:35-42`), and `Launcher` (`base.py:44`) are the staging/execution data types.
- `BenchmarkAdapter` (`spec.py:200-250`): "Implement these and the whole method works. Nothing here is method logic." It supplies `tasks`, `domain_of`, `task_prompt`, `task_files`, `execute`, `delivered`, `trajectory`, `deliverable_files`/`deliverable_text`, `base_harness`, `validate_tree`, and `score`. The scoring contract is deliberately post-selection: `score` "is called only by `core.judge`, only after selection committed" and a judge failure "is not a zero and is never cached as one" (`spec.py:247-250`).

The concrete OpenCode executor is `OpencodeSubstrate` (`harness2/substrate/opencode.py:173`, `name = "oc"` at `opencode.py:176`), with `surface()` (`opencode.py:181-182`), `materialise()` (`opencode.py:184-224`), the reference permission fence and output-token ceiling in `run_env()` (`opencode.py:268-287`), and the JSONL-to-shared-grammar trajectory renderer `render_events()` (`opencode.py:336-397`). A second executor exists at `harness2/substrate/codex.py` (`CodexSubstrate`, `codex_root` install mode referenced by `spec.py:129` and the guard at `opencode.py:188-190`); it was not opened line-by-line.

### 3.3 The eight editable harness components (c1–c8)

The editable surface is a `Tree = dict[str, str]` (relative path -> file content, `harness2/core/tree.py:31`) described by a per-framework `SurfaceSpec` (`tree.py:40-61`): always-on files and their character cap, skill/subagent/plugin/hooks locations, naming rules, autotrigger behavior, and README stubs. The OpenCode surface is `OPENCODE_SURFACE` (`harness2/substrate/opencode.py:42-88`).

The eight components, matching the README list at `README.md:68-73`, are:

| c# | Component | Editable path(s) in the OpenCode surface | Role / citation |
|---|---|---|---|
| c1 | System prompt | `systemprompt.md` (always-on) | First entry of `OPENCODE_SURFACE.always_on`, `opencode.py:44-49`; context construction |
| c2 | Guardrails | `guardrails.md` (always-on; also the `autotrigger_file`, `opencode.py:59`) | Safety/behavior rules; skill trigger lines are auto-inserted here (`tree.py:192-213`) |
| c3 | Memory | `LongTermMEMORY.md` (always-on) | Persistent in-harness memory |
| c4 | Tool guidance | `tool_descriptions/tool_guidance.md` (always-on) | How the agent should use its tools |
| c5 | Subagents | `sub_agents/<name>/AGENT.md` | Explicitly labeled `c5` in the stub comment `opencode.py:71-75`; frontmatter `mode: subagent` + `description:`; validated by `tree.py:_check_subagents` (`tree.py:301-314`) |
| c6 | Skills | `skills/<name>/SKILL.md` | Labeled `c6` at `opencode.py:81-86`; frontmatter `name:` must match directory and `description:` is required; `tree.py:_check_skills` (`tree.py:267-298`) |
| c7 | Scripts | `scripts/<name>.py` | Labeled `c7` at `opencode.py:66-70`; deterministic helpers; reserved names `read_doc.py`, `pack.py`, `unpack.py` (`tree.py:34`); compile-checked (`tree.py:254-264`, `364-370`) |
| c8 | Plugins | `plugin/<name>.ts` | Labeled `c8` at `opencode.py:77-80`; "Acts INSIDE the tool loop — the only lever that can enforce something the model cannot skip"; hooks schema checked by `tree.py:check_hooks` (`tree.py:216-251`) |

The four always-on files correspond, in README order, to c1–c4; the c5–c8 numbering is explicit in the in-tree stub comments. `always_on_max = 24_000` (`opencode.py:50`) caps always-on context, with the reason that "every token here competes with the agent's own output budget" (`opencode.py:51`).

`harness2/core/tree.py` is the generic surface engine, parameterized by `SurfaceSpec`:

- Path safety: `normalize_rel` rejects absolute paths and `..` escapes (`tree.py:82-89`); `is_allowed` is a non-throwing predicate over the editable surface (`tree.py:92-110`).
- IO: `read_tree` (`tree.py:127-148`, collecting off-surface paths into `rejected`), `write_tree` (`tree.py:156-185`, materializing exactly an editable tree while preserving off-surface files), `is_tree` (`tree.py:151-153`).
- Skill triggering: `autotrigger` (`tree.py:192-213`) ensures every skill is named in always-on text, skipping lines that would exceed the cap.
- Validation: `validate` (`tree.py:336-390`) aggregates every problem — over-cap always-on text, empty always-on file, missing/mismatched skill frontmatter, untriggered skills, disallowed/malformed subagents, non-compiling scripts, bad hooks JSON, and missing script references. The error list is "fed back verbatim as retry feedback" (`spec.py:242-245`).
- Comparison: `diff_summary` (`tree.py:393-404`) and `diversity` (`tree.py:407-427`, pairwise line-Jaccard so candidate collapse is visible).

The edit contract is "omitted-is-inherited": a proposal edits a materialized copy of the current tree, off-surface files are rejected rather than applied, and an invalid or failed proposal falls back to the current/base harness instead of corrupting it (`recursion.py:_accept_tree` `recursion.py:114-138`, `_run_stage` `recursion.py:141-262`).

### 3.4 Task-level recursion: the Propose–Probe–Compose cycle

The task-level loop lives in `harness2/core/recursion.py`, whose module docstring states the budget shape: "Each mode schedules 4k rollouts and 3k improvement stages, including shared base executions. Invalid proposals receive one retry before inheriting the current harness" (`recursion.py:15-19`; `STAGE_ATTEMPTS = 2` at `recursion.py:36`).

The three verbs map to concrete stages:

1. **Propose.** `_run_stage` (`recursion.py:141-262`) builds an evidence tree with `context.build(...)` and a mission pointer (`context.mission`), then calls `Proposer.call(...)` (`harness2/core/proposer.py:117-199`) with the `prompts.propose(...)` job. Proposals are made on two dimensions per round — `INV` (invariant/general) and `DOM` (domain-specific); see the `(f"{d.lower()}{i}", d, i)` spec construction in `run_parallel` (`recursion.py:379`) and the `inv{t}` / `dom{t}` stages in `run_sequential` (`recursion.py:494-524`). The improver edits files under `context/harness/`; the edited tree is read back with `harness_tree.read_tree(...)` (`recursion.py:220`), off-surface files trigger a retry (`recursion.py:224-234`), and the tree is accepted only if `_accept_tree` passes (`recursion.py:236-239`): autotrigger repair, a non-empty diff, `tree.validate`, the benchmark-specific `adapter.validate_tree`, and `context.assert_tree_has_no_grader_verdicts`. After `STAGE_ATTEMPTS` failures the stage returns the fallback tree with `fell_back=True` (`recursion.py:252-262`).

   `Proposer` (`proposer.py:80-380`) runs an isolated agent session per call: it copies the evidence tree into a temp workspace (`proposer.py:148-151`), invokes either the Claude CLI (`_claude_cli`, `proposer.py:201-242`) or OpenCode through bun (`_opencode`, `proposer.py:244-304`), harvests the edited `context/harness/` subtree before the workspace is deleted (`_harvest`, `proposer.py:306-318`), writes a full audit trail (`_write_audit`, `proposer.py:355-380`), and serves content-addressed cached replies (`_call_fingerprint`, `proposer.py:500-527`). Concurrency is bounded by a semaphore (`proposer.py:41-42`). Empty replies and transport failures raise `ProposerError` (`proposer.py:51-57`, `195-199`); they are never silently turned into an empty harness.

2. **Probe.** Every candidate tree is materialized with `write_tree` and rolled out through the benchmark adapter by `_roll` (`recursion.py:271-311`) and the concurrent `_roll_many` (`recursion.py:314-351`). A dead rollout is recorded as an unsuccessful `RunView`, never raised (`recursion.py:300-308`). The ledger is written after the thread pool drains in caller order so concurrent runs record the same label sequence as serial ones (`recursion.py:324-350`). Probing produces trajectories and deliverables — behavioral evidence — but no scores (Section 3.5).

3. **Compose.** Candidate harnesses are combined from their execution contrasts. Parallel mode uses `prompts.aggregate(...)` for the `agg1..aggk` composition stages (`recursion.py:419-440`); sequential mode uses `prompts.compose_round(...)` each round (or `aggregate` for the single k=1 composition) to produce `c{t}` (`recursion.py:545-566`). The composer receives the candidate pool, each candidate's harness directory and rollout, and the prior stages' decision notes (`pool=` and `decisions=` arguments throughout `_run_stage`). The prompt functions are defined in `harness2/core/prompts.py`: `propose` (`prompts.py:824`), `aggregate` (`prompts.py:893`), `compose_round` (`prompts.py:964`), `select` (`prompts.py:1040`), and `experience` (`prompts.py:1105`).

Two scaling modes implement width vs depth, dispatched by `run_mode` (`recursion.py:580-589`) and named on disk by `schedule.mode_token` (`harness2/core/schedule.py:48-55`, `MODES = ("agg", "seq")` at `schedule.py:41`):

- **Parallel / `agg` — `run_parallel` (`recursion.py:354-460`):** "2k iid candidates from shared evidence, then k INDEPENDENT compositions" (`recursion.py:368`). It proposes k `INV` and k `DOM` candidates from the same shared base rollouts, probes all 2k, then runs k independent `agg{i}` compositions over the shared evidence pool and probes the k finals. Candidate diversity is recorded via `harness_tree.diversity` (`recursion.py:458`).
- **Sequential / `seq` — `run_sequential` (`recursion.py:463-577`):** "k nested passes over the same shared base evidence" (`recursion.py:477`). Each round proposes `inv{t}`/`dom{t}` against the current harness and accumulated history, probes them, composes `c{t}`, probes that final, and carries `comp.tree` forward as the next round's harness (`recursion.py:541-573`).

The budget identity is enforced by `harness2/core/ledger.py`: `expected_rollouts(k) = 4k` (k shared base + 2k candidates + k finals, `ledger.py:26-28`) and `expected_sessions(k) = 3k` (k INV + k DOM + k compositions, `ledger.py:31-33`). `Ledger.assert_identity` (`ledger.py:89-113`) raises on count mismatch or duplicate labels, because "a repeated label means two stages wrote the same run id and one silently overwrote the other" (`ledger.py:107-112`). Selection and reflection sessions are deliberately outside this recursion ledger (`ledger.py:15-19`).

### 3.5 Blind selection and the no-ground-truth boundary

After recursion, `harness2/core/schedule.py:_run_one_mode` (`schedule.py:523-616`) builds the selection pool and chooses an adopted final:

- `selection_pool` (`harness2/core/selection.py:93-111`) contains exactly the k finals — `agg1..aggk` for parallel, `c1..ck` for sequential — excluding the base executions; "there is no abstention by construction" (`selection.py:99-104`).
- `run_selection` (`selection.py:268-357`) renders each delivered candidate to one complete, untrimmed anonymized file (`_render_pool` `selection.py:114-153`, `_write_candidates` `selection.py:183-219`), assigns stable anonymous ids `A, B, ...` via a seeded shuffle (`assign_ids` `selection.py:71-86`), and runs a selector Proposer with `prompts.select(...)`. The choice is parsed from a fenced `choice` block plus `<why>` (`selection.py:33-36`, `335-345`). A selector failure falls back neutrally to a delivered base or the first final and never raises for a model/selection error (`_fallback` `selection.py:237-252`, `run_selection` except-block `selection.py:346-350`); an adapter bug does raise. At k=1, `trivial_selection` (`selection.py:360-399`) adopts the single final without a selector session.

The crucial safety property is that **the improver, composer, selector, and reflector never see scores or grader output**:

- `RunView` "never carries a score" (`spec.py:178`); `BenchmarkAdapter.score` is called only by the offline judge after selection is committed (`spec.py:247-250`).
- `harness2/core/context.py` serves all model-facing evidence as files under an evidence tree (`context.py:15-27`, `build` `context.py:105-188`) and runs tripwires before anything reaches a model: `assert_no_leak_paths` (`context.py:399-416`) rejects benchmark-declared answer-key globs, `assert_no_grader_verdicts` (`context.py:454-490`) scans file names and contents for grader markers (`GRADER_VERDICT_MARKERS`, `context.py:419-427`), and `assert_tree_has_no_grader_verdicts` (`context.py:493-518`) scans agent-authored harness trees before they are rolled or stored. The module calls these "a tripwire on the adapters' read boundary, not the defence itself" (`context.py:457-461`).
- `BenchPrompts` independently forbids measurement words in task framing (`spec.py:119-126`), and `Library.add` re-checks the adopted tree and experience text before persisting (`library.py:120-123`).

The mission prompt reinforces evidence-grounded, contrastive reasoning: "Cite the specific trajectory moment behind every change; one you cannot trace to a moment is speculation." (`context.py:521-546`, `mission`).

### 3.6 Harnessing-level recursion: the persistent improvement harness

The second loop carries lessons across tasks. After adoption, `selection.reflect_adoption` (`selection.py:402-451`) builds the complete task-local improvement record — chosen harness vs base harness, the candidate pool, decisions, trajectories, and deliverables — copies the base harness and writes `adoption.json`, then calls `_distil` (`selection.py:454-505`). `_distil` uses `prompts.experience(...)` (`prompts.py:1105`) to extract a structured lesson with fields `cue`, `lesson`, `evidence`, `confidence` (and optional `edits`); it requires at least `cue`, `lesson`, and `evidence` (`selection.py:494-503`).

The persistent store is the per-domain experience library in `harness2/core/library.py`. Its on-disk layout is documented at `library.py:15-24`:

```
<root>/<run-tag>/<mode>/<domain>/INDEX.md
<root>/<run-tag>/<mode>/<domain>/harnesses/<task>/harness/<rel>   # full adopted tree
<root>/<run-tag>/<mode>/<domain>/harnesses/<task>/EXPERIENCE.md   # why picked + lesson
```

- `Library` (`library.py:57-212`) is "read before each task, appended after." `context_dir()` (`library.py:79-81`) hands the domain directory to an improver session only when it contains an `EXPERIENCE.md`.
- `Library.add` (`library.py:106-152`) stores the **full adopted component tree** (never a summary) plus `EXPERIENCE.md` (why chosen, what each edit did, the transferable cue/lesson/evidence/confidence), then rebuilds `INDEX.md` (`rebuild_index`, `library.py:154-181`). Entries without a valid experience are not stored (`has_experience`, `library.py:43-47`, `120-121`).
- `retain` / `forget` (`library.py:90-104`) enforce the stream prefix: `harness2/core/schedule.py:run_domain` calls `lib.retain(task_ids[:i-1])` before each task (`schedule.py:768-769`) and `mode_lib.add(...)` after a successful, selected task (`schedule.py:608-616`). Retrieval is "by construction": a domain directory only ever holds same-domain entries, and library roots are scoped per run and mode so each sweep starts empty unless an explicit `tag` shares a library (`library.py:15-24`, `root_for` `library.py:215-222`; `schedule._resolve_libraries` `schedule.py:361-377`).
- The library reaches the proposer as `context/library/INDEX.md` plus full entries via `context.build(library_dir=...)` (`context.py:160-165`), and `_restore_libraries` replays skipped/resumed tasks back into their libraries from the saved chosen harness and experience (`schedule.py:201-236`).

This is the "persistent improvement harness" named in `README.md:31-33`: adopted harnesses and evidence-supported lessons from each task guide refinement on the next task, while the per-domain and per-run scoping prevents cross-domain or cross-mode leakage.

### 3.7 Orchestration, resume, and executors

`harness2/core/schedule.py` is the driver layer:

- `run_sweep` (`schedule.py:848-918`) resolves the ordered task stream and runs domains concurrently with a thread pool, preserving stream order after filters.
- `task_stream` (`schedule.py:804-845`) and `stream_order` (`schedule.py:130-163`) construct the deterministic continual-learning order. With `seed=None` it uses a frozen reference domain order; with an integer seed it shuffles domains and tasks under stable `Random(f"{seed}:...")` seeds from sorted inputs, so results do not depend on dict order or `PYTHONHASHSEED`.
- `run_domain` (`schedule.py:737-801`) threads per-mode `Library` objects through the tasks of one domain; `run_task` (`schedule.py:619-734`) runs k shared base rollouts (`_roll_bases` `schedule.py:473-520`), then each recursion mode via `_run_one_mode`, and writes `summary.json`. If no base rollout succeeds it records `base-failed` and does not fabricate results (`schedule.py:683-693`).
- Resume and drift detection: `_write_summary` (`schedule.py:306-358`) merges per-mode records under an `flock` and atomically replaces `summary.json`; `_resume` (`schedule.py:380-464`) skips a task only when the cached summary is complete, the task input fingerprint matches (`_task_inputs`/`runmark.inputs_fingerprint`, `schedule.py:267-279`, `408-415`), the chosen run directory and deliverable still exist, artifacts are intact, and the adopted harness fingerprint matches (`runmark.fingerprint`, `schedule.py:452-454`, `601`; also `substrate/opencode.py:223`). Changed task inputs force re-derivation rather than reusing stale selections (`schedule.py:320-353`, `409-415`).

The CLI entry `harness2` is `harness2/cli/run_sweep.py:main` per `pyproject.toml:27`; benchmark setup/check/judge/report/demo/bridge live under `harness2/cli/`. The executor network/sandbox posture is documented honestly in the README (`README.md:166-171`): executor network is unrestricted and the Codex sandbox is disabled, so benchmark answer-access must be restricted externally — which is exactly what the in-context leak/grader tripwires in Section 3.5 are defense-in-depth for.

---

## 4. AWR architecture (as found)

AWR is a local, no-external-database work governance runtime. Product intent is stated in `PRODUCT.md:17-23`: it "keeps agent work disciplined across sessions. Humans create tasks; agents claim them and may only act on decisions a human approved; ambiguity is escalated as a `review` decision," and it is "the human gate for agents: nothing an agent does is binding until a person approves the decision behind it." The stack is vanilla Node `.mjs` + Markdown/JSONL, with a local server (`.harness/server.mjs`, default port 4317) and web UI (`.harness/web/`); the CLI `.harness/bin/harness.mjs` is the agent interface and the web control plane is the human interface (`PRODUCT.md:9-11`, `27`). `DESIGN.md` is the control-plane visual/design system ("The Departure Board"; amber reserved for needs-human and changed rows, `DESIGN.md:88-119`), not the runtime architecture.

Verified runtime pieces:

- **Data model and protocol.** `PROTOCOL.md:7-14` defines tasks (`tasks/<T-ID>/index.md`, `T-0000`, `one-time` / `daily` cadence, `todo -> in_progress -> blocked <-> in_progress -> done`) and decisions (`decisions/D-xxxx-*.md`, `review -> approved | deprecated`), each Markdown with OKF frontmatter. Task body section order is fixed: `## Context`, `## Task`, `## Expected Output`, then append-only `## Plan` (one-time only), `## Unplanned Work`, `## Decisions Applied` (CLI-written), and `## Evidence` last (`PROTOCOL.md:14`; enforced by `sections.mjs:validateSectionOrder`, `.harness/lib/sections.mjs:212-242`).
- **State machine and gates.** `.harness/lib/lifecycle.mjs` is "the single place where approval and completion gates are enforced; both the CLI and the local server call into this module" (`lifecycle.mjs:1-2`), with `EXIT = { OK:0, INVALID:1, USAGE:2, GATE:3, NOT_FOUND:4 }` (`lifecycle.mjs:16`). Key transitions: `createTask` (`lifecycle.mjs:41-79`), `planTask` (`lifecycle.mjs:81-107`), `claim` (`lifecycle.mjs:109-130`), `proposeDecision` (`lifecycle.mjs:132-165`), human-only `decide`/`approveDecision`/`deprecateDecision` (`lifecycle.mjs:167-205`), `complete` (`lifecycle.mjs:207-261`), and `appendSection` (`lifecycle.mjs:263-291`). The CLI refuses `approve`/`deprecate` itself (`.harness/bin/harness.mjs:302-303`); only the server calls the human transitions (`lifecycle.mjs:167-205`, `harness.mjs:328-332`).
- **Locked, append-only specification.** `claim` records `spec_sha256: specHash(t._body)` (`lifecycle.mjs:125`). `specHash` hashes everything before `## Unplanned Work` / `## Decisions Applied` / `## Evidence` (so it includes `## Plan`), while `baseSpecHash` hashes only Context/Task/Expected Output (`sections.mjs:55-70`). `planTask` refuses to alter the base sections when writing Plan (`lifecycle.mjs:91-99`), and `complete` refuses if the locked portion changed since claim, directing the agent to `append --unplanned-file` (`lifecycle.mjs:222-224`). `appendToBody` is the ordered writer for Unplanned/Evidence (`sections.mjs:255-267`); `setDecisionsAppliedInBody` is only called by `complete` (`lifecycle.mjs:255`, `sections.mjs:270-283`). Evidence must be substantive and last, and referenced local images must exist (`evidenceCheck` `sections.mjs:135-147`; `substantiveCheck` `sections.mjs:109-125`; `resolveInside` path-escape protection `sections.mjs:97-105`).
- **Decision consult gate.** `.harness/lib/consult.mjs` records which approved decisions a session declares. `evaluate` (`consult.mjs:65-95`) detects missing declaration, omitted attached decisions, removed/unapproved decisions, content edits (`fingerprint`, `consult.mjs:27`), and newly approved decisions. `requireConsult` (`consult.mjs:115-131`) blocks create/plan/claim on missing/incomplete declarations and additionally blocks `complete` on stale/changed/new decisions; `consultStatus` (`consult.mjs:134-142`) is the non-throwing warning path used by boot/append/resumed claim. `consult` (`consult.mjs:147-222`) validates `--none` (real reason, no attached decisions, `consult.mjs:175-184`), refuses non-approved decisions, and appends a `decisions.consulted` event with per-decision hashes and the approved-id set (`consult.mjs:192-205`). Attached decisions are mandatory (`attachedOf` `consult.mjs:32-36`; `PROTOCOL.md:41`).
- **Human-only approval and escalation.** `proposeDecision` always creates `review` and refuses `--approved` / `--human-confirmed` (`lifecycle.mjs:132-135`, `147-152`), links the decision both ways, and blocks the task (`lifecycle.mjs:156-164`). A human approves or deprecates in the control plane; approval unblocks dependent tasks once all are approved, deprecation removes the decision from `depends_on` while keeping it in `links` (`lifecycle.mjs:178-203`; `PROTOCOL.md:63-66`).
- **Validation, events, wiki.** `validate` (`.harness/lib/validate.mjs:9-62`) checks required frontmatter, id/type/folder consistency, status/cadence enums, timestamps, `in_progress` session ownership, section order, and link/depends-on existence. Events are typed, append-only JSONL (`EVENT_TYPES`, `.harness/lib/events.mjs:6-11`; `appendEvent` validates the type and appends one line, `events.mjs:13-18`). The wiki is a deterministic, do-not-hand-edit projection: `renderIndex` (`.harness/lib/wiki.mjs:24-46`), `renderLog` (`wiki.mjs:48-62`), `reindex` (`wiki.mjs:103-109`), with `reconcileEvents` backfilling missing events for hand-added files (`wiki.mjs:72-101`). `reindex` runs after every lifecycle mutation via `finish(root)` (`lifecycle.mjs:39`).
- **Orchestration and skills.** `buildGoal` (`.harness/lib/goal.mjs:82-195`) turns task state into the copyable `/goal` handoff and a single `next_step` (`buildNextStep`, `goal.mjs:11-80`); the emitted prompt is the boot/consult/claim/show/complete workflow (`goal.mjs:170-183`) that started this session. The agent playbooks are `.agents/skills/awr-task`, `awr-plan`, `awr-work`, `awr-daily`, `awr-humanizer` (workflows summarized in `PROTOCOL.md:18-34`; `awr-work/SKILL.md` was loaded and followed for this task). `store.mjs` provides persistence/frontmatter helpers (`loadAll`, `saveItem`, `nextId`, `newItemFile`, `nowIso`, `localYmd`, `taskCadence`, `ID_RE`, `TASK_CADENCES`, as imported at `lifecycle.mjs:5`); `paths.mjs` provides `rootDir`, `safeWrite`, `safeAppend`, `paths` (imported at `events.mjs:3` and `lifecycle.mjs:9`); `frontmatter.mjs` and `metrics.mjs` are present, with the `metrics` CLI reporting completed/day/week/month and decision counts from the event log (`harness.mjs:321-326`; `PRODUCT.md:19`).

---

## 5. Direct comparison

### 5.1 Similarities

| Theme | `harness2` | AWR |
|---|---|---|
| File-based, append-only, auditable state | Run artifacts under `runs/` (`summary.json`, `selection.json`, `adoption.json`, `EXPERIENCE.md`, `harnesses/`, `context/`); content-addressed Proposer audit and cache (`proposer.py:306-380`, `500-527`); `Ledger` entries (`ledger.py:49-132`) | Append-only `events.jsonl` (`events.mjs:6-18`), append-only task sections (`appendToBody`, `sections.mjs:255-267`), decision files, generated wiki log (`wiki.mjs:48-62`); `## Decisions Applied` written only by `complete` (`lifecycle.mjs:255`) |
| Explicit transition gates, no silent repair | `_accept_tree` validation + one retry then inherited fallback (`recursion.py:114-138`, `252-262`); `Ledger.assert_identity` (`ledger.py:89-113`); resume fingerprint checks (`schedule.py:380-464`) | Exit-coded state machine and gates (`lifecycle.mjs:16`, `claim`/`complete`/`appendSection`); `spec_sha256` lock (`lifecycle.mjs:125`, `222-224`); consult gate (`consult.mjs:115-131`); `validate` (`validate.mjs:9-62`) |
| Method / executor / data separation | `core/` method vs `substrate/` (OpenCode/Codex) vs `benchmarks/` adapters; `BenchmarkAdapter` and `Substrate` protocols (`spec.py:190-250`, `base.py:47-80`) | `.harness/lib/` policy/store vs `.harness/bin` + `.harness/server.mjs`/`web/` delivery vs `tasks/`+`decisions/` data vs `.agents/skills/` playbooks; CLI is executor-agnostic over any agent that runs Node |
| Persistent cross-task memory | Per-domain `Library` of full adopted harnesses + `EXPERIENCE.md` lessons, threaded across tasks (`library.py:57-181`, `schedule.py:737-801`) | Human-approved `decisions/` + wiki index/log + per-task Evidence; `boot`/`consult` surface attached and approved decisions (`consult.mjs:32-36`, `147-222`; `goal.mjs:170-183`) |
| Resume / idempotency / drift detection | Idempotent run ids, flock-merged `summary.json`, input + harness fingerprints, artifact-intact checks (`schedule.py:201-236`, `306-464`, `601`) | `claim` resumes an in-progress task under the same session (`lifecycle.mjs:113-117`); `reindex`/`reconcileEvents` backfills hand edits (`wiki.mjs:72-109`); consult fingerprints detect decision edits (`consult.mjs:27`, `84-90`); spec hash detects task edits |
| External authority withholds ungrounded self-validation | Score-free PPC: `RunView` carries no score, grader/leak tripwires, judge runs only after selection (`spec.py:178`, `247-250`; `context.py:399-518`) | Agents cannot approve/deprecate decisions or write Decisions Applied; CLI refuses human transitions; approval is web-only (`lifecycle.mjs:132-135`, `167-205`; `harness.mjs:302-303`; `PRODUCT.md:21-23`) |
| Editable harness surface around a fixed model | c1–c8: prompt, guardrails, memory, tool guidance, subagents, skills, scripts, plugins (`opencode.py:42-88`; `tree.py`) | Agent-facing harness: `AGENTS.md`/`PROTOCOL.md`, `.agents/skills/`, `.harness/` config; conceptually the same instruction/skill/tool surface, but locked during a task (`PROTOCOL.md:87-93`) |

### 5.2 Differences

1. **Autonomous recursion vs human-paced workflow.** `harness2` runs two automated loops that rewrite the runtime harness and adopt the best variant per task (PPC with k parallel/sequential budget, then cross-task library updates). AWR has no in-task self-modification: tasks are human-authored (`awr-task`) and human-planned (`awr-plan`), executed once per claimed session, and the runtime/spec/master-prompts are immutable to the agent (`PROTOCOL.md:87-93`; T-0001 Expected Output requires operational source unchanged). AWR's "loop" is daily cadence plus human review, not propose-probe-compose over itself.

2. **Selection signal.** `harness2` uses a model as blind selector over anonymized, score-free candidate deliverables and model-distilled lessons (`selection.py:268-357`, `454-505`). AWR uses deterministic structural validation (`validate.mjs`) plus a human reviewer reading Evidence and `## Decisions Applied`; there is no model-judged quality ranking and no automatic lesson extraction. The human is the selector and the judge.

3. **Memory curation and retrieval.** `harness2` auto-populates a same-domain experience library with full adopted trees and retrieves it by construction (`library.py`, `schedule.py:768-769`). AWR decisions are human-approved rules; agents can propose them (`propose-decision`) but approval/deprecation is human-only, and retrieval is by explicit `depends_on`/`links` attachment plus `boot` summaries and the agent's own `consult` choice — the harness "never decides relevance" (`consult.mjs:1-3`; `PROTOCOL.md:41`). Completed-task Evidence is not automatically re-served to future tasks.

4. **Breadth and cost.** `harness2` schedules roughly 4k rollouts and 3k improvement sessions per task plus selection/reflection, with parallel executors, caching, and USD accounting (`ledger.py:15-33`, `proposer.py` `Reply.cost_usd`). AWR runs one agent session per claimed task with no candidate rollouts, no parallel probes, and no model-spend ledger; `metrics.mjs` counts items/events, not token cost. AWR is executor-agnostic and carries no benchmark/rollout infrastructure.

5. **Scope and threat model.** `harness2` is a research benchmark optimizer over public rubrics, with explicit answer-leak/grader-verdict defenses and unrestricted-executor warnings (`context.py:399-518`; `README.md:166-171`). AWR is a generic local governance layer with no benchmark scores to leak; its integrity model is cooperative agents plus a human gate, and its content defenses are structural (hashes, section order, no-hand-edit files) rather than adversarial content scanning.

6. **Mutability of the adaptation target.** In `harness2`, the c1–c8 harness is the intended mutable artifact and is optimized per task with validation/fallback. In AWR, `.harness/lib`, `.harness/bin`, `master-prompts/`, `PROTOCOL.md`, and `AGENTS.md` are stable and agent-immutable during work; improving AWR itself is an out-of-band, human-reviewed code change or, as in T-0001, a research report — not an in-task edit.

### 5.3 Trade-offs: what to borrow and what not to copy

Worth borrowing, because they strengthen AWR's existing human-gated model without weakening it:

- Evidence-backed, retrievable lessons that become binding **only** through human-approved decisions (Section 5, P1).
- Richer, machine-checkable evidence manifests and optional audit events for content appends (P2).
- A documented executor/substrate contract and normalized evidence shape (P3).
- The *discipline* of comparing multiple candidates on evidence while keeping the human as the binding selector (P4).
- External-input provenance/fingerprint pinning for clone/research tasks (P5).
- Defense-in-depth read/append boundary checks as warnings, adapted to AWR's non-adversarial threat model (P6).

Deliberately **not** copied, because they conflict with AWR's positioning and would change its governance model:

- Autonomous in-task rewriting of the binding runtime harness and automatic adoption of a model-selected candidate. AWR's product contract is that "nothing an agent does is binding until a person approves the decision behind it" (`PRODUCT.md:23`); `harness2`'s blind selector and auto-adopted trees are research mechanisms for score-free benchmark optimization, not a governance design.
- Model-as-judge selection as the final quality gate. AWR intentionally reserves judgment to the human reviewer; structural `validate` checks well-formedness, not quality.
- The k-parallel rollout/cost machinery and benchmark leak-defense marker list. AWR has no benchmarks, no scoring, and no multi-rollout budget; copying that infrastructure would be over-engineering and the grader-marker tripwires solve a problem AWR does not have. The reusable principle is "keep ungrounded self-validation out of the loop," which AWR already expresses through human-only approval and the consult/complete gates.

---

## 6. Improvement proposals for AWR

Each proposal states the `harness2` inspiration, the verified AWR gap, the change, expected impact, risks, and affected file scope. These are recommendations for human review; **none is implemented by T-0001**, and agents cannot approve them unilaterally — an adopted proposal would itself follow the decision/change process (human-approved decision plus out-of-band implementation).

### P1. Cross-task lessons as human-gated decision candidates, with a read-only lessons index

- **Inspiration.** `harness2`'s harnessing-level loop: `reflect_adoption`/`_distil` extract a cue/lesson/evidence/confidence lesson (`selection.py:402-505`), `Library.add`/`rebuild_index` persist full adopted harnesses and an `INDEX.md` (`library.py:106-181`), and `context.build(library_dir=...)` retrieves same-domain experience (`context.py:160-165`; `schedule.py:768-769`).
- **AWR gap.** Completed-task knowledge lives in per-task `## Evidence` and `## Decisions Applied`; future sessions see only decisions explicitly attached/approved and chosen via `consult`. There is no distilled, retrievable index of "what worked" across `done` tasks, and `propose-decision` is currently used for blockers rather than systematic post-task lessons. The harness also deliberately does not auto-declare relevance (`consult.mjs:1-3`).
- **Proposed change.** After one-time `complete` (or as an explicit `awr-work`/`awr-humanizer` follow-up step), let the agent distill reusable, evidence-backed lessons from `## Evidence` into a **draft** decision through the existing `propose-decision` flow — which already starts in `review` and blocks nothing until a human approves (`lifecycle.mjs:132-165`). Separately, add a CLI-generated, read-only projection (analogous to `wiki/index.md`) such as `tasks/LESSONS.md` or a wiki section listing done-task evidence summaries and approved decisions by tag, and have `boot`/`show` *suggest* related approved decisions/past evidence by tag overlap. Suggestions are advisory; the agent still declares decisions itself and attached decisions remain mandatory.
- **Expected impact.** Closes the harnessing-level memory loop while keeping the human as the approval authority; makes prior evidence reusable and consult more relevant; preserves "the harness never decides relevance."
- **Risks.** Model-distilled lessons can be wrong or duplicated — contained because they are non-binding `review` decisions until human approval. Auto-attaching decisions would violate the consult design; retrieval must remain a suggestion, never an automatic declaration. The index must be CLI-generated to avoid hand-edited derived files.
- **Affected scope.** `.harness/lib/lifecycle.mjs` (optional post-complete lesson draft hook; no gate weakening), `.harness/lib/wiki.mjs` and possibly a new read-only projection helper under `.harness/lib/` (e.g. `lessons.mjs`) plus `store.mjs` reads, `.harness/bin/harness.mjs` (optional flag), and skill docs `.agents/skills/awr-work/SKILL.md`, `awr-humanizer`, `awr-task`, with `PROTOCOL.md`/`AGENTS.md` wording if the step is formalized. Decisions still start `review`; approval stays web-only.

### P2. Structured evidence manifest, deliverable existence checks, and optional append events

- **Inspiration.** `harness2` records exact rollout/session counts and identities (`Ledger.assert_identity`, `ledger.py:89-113`), fingerprints adopted harnesses and inputs, and verifies artifacts on resume (`schedule.py:380-464`, `601`; `runmark` callsites).
- **AWR gap.** `evidenceCheck` verifies that Evidence is substantive text and that referenced images exist (`sections.mjs:109-147`), but it does not check that cited deliverable paths (e.g. `tasks/T-0001/report.md`) exist, record a deliverable fingerprint, or log content appends: `appendSection` (`lifecycle.mjs:263-291`) calls `saveItem` + `reindex` but not `appendEvent`, and `EVENT_TYPES` has no append type (`events.mjs:6-11`).
- **Proposed change.** (a) Define an optional structured evidence manifest — a fenced block or `tasks/<T-ID>/evidence.json` — listing commands run, exit codes, key output excerpts, and produced/changed files. (b) Teach `append --evidence-file` or `validate` to resolve referenced in-task deliverable paths with the same containment helper used for images (`resolveInside`, `sections.mjs:97-105`) and, when present, verify existence; optionally store a sha256 of key deliverables in the `task.completed` event `data`. (c) Optionally add an `evidence.appended` / `unplanned.appended` event type so the event log captures content appends, rendered by the wiki log and listed in `PROTOCOL.md` §7. Roll new checks out as warnings or opt-in first to avoid blocking legacy freeform evidence.
- **Expected impact.** Stronger machine-checkable proof and audit granularity; closer to `harness2`'s "adopted artifacts unchanged" and per-run accounting, without changing the human gate.
- **Risks.** Strict validation could refuse `complete` on older/freeform Evidence — mitigate with warning-first/opt-in rollout. A new event type touches the typed log, wiki rendering, and the documented event list; it must remain append-only and CLI-written. Fingerprints are mainly audit value in AWR because there is no multi-rollout resume that re-validates them.
- **Affected scope.** `.harness/lib/sections.mjs`, `.harness/lib/validate.mjs`, `.harness/lib/lifecycle.mjs` (`appendSection`, `complete` event data), `.harness/lib/events.mjs` (new type), `.harness/lib/wiki.mjs` (rendering), `.harness/bin/harness.mjs`, and `PROTOCOL.md`/`AGENTS.md` event lists. Additive; no lock or approval change.

### P3. Document (or lightly formalize) an executor/substrate contract

- **Inspiration.** `harness2` separates the agent framework behind a `Substrate` protocol with `surface/materialise/execute/read_trajectory/preflight` (`substrate/base.py:47-80`; OpenCode implementation `substrate/opencode.py:173-397`) and normalizes trajectories into a shared grammar.
- **AWR current state.** The CLI is already executor-agnostic: any agent that can run Node and edit Markdown can follow `boot/consult/claim/show/append/validate/complete`, and `goal.mjs` emits that handoff (`goal.mjs:170-183`). What is implicit is the executor/session contract and the freeform nature of evidence.
- **Proposed change.** Prefer documentation first: add a short "Executor contract" subsection to `PROTOCOL.md` (and a pointer in `AGENTS.md`) specifying session identity resolution, the required command sequence, exit-code handling, the evidence-file convention, and the expected working directory. If a second executor is actually adopted later, consider an optional `executor`/`substrate` frontmatter field and a normalized command/observation evidence shape — but do not build the abstraction speculatively.
- **Expected impact.** Easier multi-agent/CLI support and session replay; makes explicit the clean method/executor split AWR already has.
- **Risks.** Over-abstraction for a single working executor; frontmatter/schema additions ripple into `validate.mjs`, `store.mjs`, and the wiki. Documentation-only change carries essentially no gate risk.
- **Affected scope.** Primarily `PROTOCOL.md`, `AGENTS.md` (and optionally `DESIGN.md`/`PRODUCT.md` wording). Optional schema work would touch `.harness/lib/validate.mjs`, `store.mjs`, `sections.mjs`; not recommended until needed.

### P4. Human-gated candidate-comparison format for research and improvement tasks

- **Inspiration.** Parallel candidates composed from shared evidence and blind selection (`run_parallel` `recursion.py:354-460`; `selection_pool`/`assign_ids`/`run_selection` `selection.py:71-111`, `268-357`), with evaluation kept separate from generation.
- **AWR boundary and gap.** AWR must not adopt a model-selected runtime change autonomously; T-0001 itself is a research task whose proposals await human review. There is no standard format for presenting multiple candidate improvements with trade-offs.
- **Proposed change.** For research/improvement tasks, have the agent present 2–N options in `report.md`/Evidence with explicit change, expected impact, risks, affected files, and a non-binding recommendation — borrowing PPC's discipline of contrasting candidates on evidence — then let the human approve/deprecate through the existing decision/control-plane flow. This is a skill/template convention (`awr-plan`/`awr-work`/`awr-task`), not a gate change; it must not imply the recommendation is approved, and runtime edits still require an approved decision plus out-of-band implementation.
- **Expected impact.** Better-structured human decisions and a consistent comparison record; mirrors "compose from behavioral contrasts" while preserving AWR's core positioning.
- **Risks.** Low; main risk is readers mistaking a recommendation for approval — mitigated by the existing `review`/`approved` status language and `## Decisions Applied` record. Do not copy k-rollout parallelism or model-as-judge binding selection.
- **Affected scope.** `.agents/skills/awr-plan/SKILL.md`, `.agents/skills/awr-work/SKILL.md`, `.agents/skills/awr-task/SKILL.md` templates; no `.harness/lib` transition changes.

### P5. Pin external clone inputs and record provenance before removing VCS metadata

- **Inspiration.** `harness2` pins dependency commits (`config.DEPENDENCY_PINS`, `scripts/setup_benchmark.py`, referenced by the preflight message at `substrate/opencode.py:312-317`) and fingerprints inputs/adopted harnesses (`schedule.py:267-279`, `452-454`).
- **AWR/T-0001 observation.** Plan Step 1 directed a shallow clone followed by `.git` deletion, which removed the upstream commit provenance; the retained tree cannot state its exact upstream revision. AWR has no convention for pinning/fingerprinting external cloned inputs.
- **Proposed change.** For tasks that clone external repositories, record the resolved remote URL, commit hash, clone date, and optionally a tree/content fingerprint into Evidence **before** deleting the nested `.git`; alternatively retain an ignored `CLONE_INFO.md`/`SOURCE.md` in the clone folder. Add this as an `awr-plan`/`awr-work` checklist convention. For T-0001 specifically, the hash was not captured and should not be fabricated; this proposal is the forward-looking fix, and the report cites only files/symbols actually read in the working tree.
- **Expected impact.** Reproducible, attributable research outputs; aligns AWR with `harness2`'s pin/fingerprint discipline.
- **Risks.** Very low; documentation/convention only. Re-cloning solely to recover a hash is optional and network-dependent.
- **Affected scope.** `.agents/skills/awr-plan/SKILL.md`, `.agents/skills/awr-work/SKILL.md`, and `PROTOCOL.md` evidence conventions; no runtime code change.

### P6. Optional defense-in-depth boundary checks as warnings

- **Inspiration.** `harness2`'s read-boundary tripwires (`assert_no_leak_paths`, `assert_no_grader_verdicts`, `assert_tree_has_no_grader_verdicts`, `context.py:399-518`) and prompt-level measurement-word guard (`spec.py:119-126`).
- **AWR analog and gap.** AWR's integrity is structural (spec hash, section order, typed events, no-hand-edit generated files) rather than content-scanning. `reindex`/`reconcileEvents` backfill missing events but do not flag tampered event lines or hand-edited generated wiki headers, and there is no scan of agent-authored Evidence for injected frontmatter/status or a forged `## Decisions Applied` block. The marginal value is limited because `complete` overwrites Decisions Applied and the spec hash catches locked-section edits.
- **Proposed change.** Add warning-only `validate`/`reindex` checks (not hard failures) for obvious generated-file tampering or Evidence content that attempts to set status/frontmatter or a Decisions Applied block, tuned to avoid false positives. Explicitly do **not** copy `harness2`'s benchmark grader-marker list or leak globs — those address public-rubric answer leakage that AWR does not have; borrow only the principle of a boundary tripwire adapted to accidental hand-edits.
- **Expected impact.** Early detection of accidental integrity drift; defense in depth around the existing hash/event gates.
- **Risks.** False positives and noise; AWR's threat model is cooperative agents plus a human gate, not adversarial benchmark leakage, so checks should remain advisory. Over-scanning freeform Evidence could frustrate legitimate documentation.
- **Affected scope.** `.harness/lib/validate.mjs`, `.harness/lib/wiki.mjs`, `.harness/lib/events.mjs`; optional and warning-level only.

---

## 7. Verification and sources

### 7.1 `harness2` files read or directly referenced

Read in full (clone root `tasks/T-0001/harness2/`):

- `README.md`, `pyproject.toml`
- `harness2/core/spec.py`, `tree.py`, `context.py`, `proposer.py`, `recursion.py`, `schedule.py`, `selection.py`, `library.py`, `ledger.py`, `prompts.py` (function index via targeted read/grep)
- `harness2/substrate/base.py`, `harness2/substrate/opencode.py`

Present and referenced via verified imports, callsites, entry points, or directory listing (not opened line-by-line):

- `harness2/core/runmark.py` — `fingerprint` / `inputs_fingerprint` callsites: `harness2/core/schedule.py:279,453,601`, `harness2/substrate/opencode.py:223`; imported at `schedule.py:36`, `opencode.py:37`.
- `harness2/core/judge.py`, `harness2/core/report.py` — offline judge/report stages; scoring contract established by `spec.py:247-250`.
- `harness2/substrate/codex.py` — second executor; `codex_root` mode at `spec.py:129`, guard at `opencode.py:188-190`.
- `harness2/benchmarks/{jobbench,lab,workbuddy,tasks,jb_opencode_runner,wb_render}.py`; `harness2/cli/{run_sweep,judge,report,setup,check,demo,bridge,_common}.py`; `harness2/config.py`, `demo.py`, `install.py`, `preflight.py`; `docs/{BENCHMARKS,EXPERIMENTS,SETUP}.md`; `scripts/`, `tests/`. Entry points from `pyproject.toml:26-33`.

### 7.2 AWR files read or directly referenced

Read in full:

- `AGENTS.md`, `PROTOCOL.md`, `DESIGN.md`, `PRODUCT.md`
- `.harness/bin/harness.mjs` (CLI dispatch; append/complete/validate/approve cases)
- `.harness/lib/lifecycle.mjs`, `sections.mjs`, `events.mjs`, `consult.mjs`, `validate.mjs`, `wiki.mjs`, `goal.mjs`
- `.agents/skills/awr-work/SKILL.md` (loaded and followed); sibling skills `awr-task`, `awr-plan`, `awr-daily`, `awr-humanizer` per `PROTOCOL.md:18-34` and the workspace skill manifest
- `tasks/T-0001/index.md` (frontmatter and locked sections; read-only), and decision D-0003 full text via `consult`

Present and referenced via verified imports/callsites/directory listing:

- `.harness/lib/store.mjs` (`loadAll`, `saveItem`, `nextId`, `newItemFile`, `nowIso`, `localYmd`, `taskCadence`, `ID_RE`, `TASK_CADENCES` imported at `lifecycle.mjs:5`), `.harness/lib/paths.mjs` (`rootDir`, `safeWrite`, `safeAppend`, `paths` imported at `events.mjs:3`, `lifecycle.mjs:9`), `.harness/lib/frontmatter.mjs`, `.harness/lib/metrics.mjs` (`metrics` command `harness.mjs:321-326`).
- `.harness/server.mjs` and `.harness/web/` — human control plane; server-only approval per `lifecycle.mjs:167-205`, `harness.mjs:302-303,328-332`, and `PRODUCT.md`.

### 7.3 Citation integrity

Every path above exists in the working tree that was read, and every symbol is either defined in a fully read file or imported/called in one (which proves the export). Line numbers locate the cited definition or callsite in the cloned/checked-out files; because the shallow clone's VCS metadata was removed per Plan Step 1, line numbers correspond to the snapshotted working tree, not a pinned upstream release tag. No operational AWR source file was edited; the only root-level non-task change is the one `.gitignore` ignore line explicitly required by Plan Step 1, and task state changed only through the harness CLI (`claim`, `consult`, `append`, `complete`) and its generated `.harness/events/` / `.harness/wiki/` outputs.
