// Task/decision state machine. The single place where approval and completion
// gates are enforced; both the CLI and the local server call into this module.
import fs from 'node:fs';
import path from 'node:path';
import { loadAll, saveItem, nextId, newItemFile, nowIso, localYmd, taskCadence, ID_RE, LABEL_RE, TASK_CADENCES } from './store.mjs';
import { appendEvent } from './events.mjs';
import { validate } from './validate.mjs';
import { reindex } from './wiki.mjs';
import { rootDir, safeWrite } from './paths.mjs';
import {
  specHash, baseSpecHash, planCheck, evidenceCheck, dailyEvidenceCheck, hasWorkerLine, workerValue, splitWorker, findWorker, evidenceText,
  appendToBody, setPlanInBody, defaultTaskBody, validateBaseThreeSections, validateSectionOrder, setDecisionsAppliedInBody,
} from './sections.mjs';
import { requireConsult, consultStatus, planHeader, stripPlanHeader, appliedSection, appliedData } from './consult.mjs';

export const EXIT = { OK: 0, INVALID: 1, USAGE: 2, GATE: 3, NOT_FOUND: 4 };

export class HarnessError extends Error {
  constructor(code, message, details) { super(message); this.code = code; this.details = details; }
}
const gate = (m, d) => new HarnessError(EXIT.GATE, m, d);
const usage = (m) => new HarnessError(EXIT.USAGE, m);
const notFound = (m) => new HarnessError(EXIT.NOT_FOUND, m);

function getItem(state, id, kind) {
  if (!ID_RE.test(String(id || ''))) throw usage(`invalid id "${id}" (expected T-0000, D-0000 or L-0000)`);
  const it = state.byId.get(id);
  if (!it) throw notFound(`no item with id ${id}`);
  if (kind && it.type !== kind) throw usage(`${id} is a ${it.type}, not a ${kind}`);
  return it;
}

function toList(v) {
  if (Array.isArray(v)) return v.map(String).map((s) => s.trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

// Optional classification labels: lowercase slugs. Returns undefined when not given.
function label(name, v) {
  if (v === undefined || v === null || v === '' || v === true) return undefined;
  const s = String(v).trim();
  if (!LABEL_RE.test(s)) throw usage(`--${name.replace('_', '-')} must be a lowercase slug (letters, digits, ".", "_", "-"; max 48 chars), got "${s}"`);
  return s;
}

function finish(root) { reindex(root, loadAll(root), { reconcile: false }); }

export function createTask({ title, summary, cadence = 'one-time', body = '', tags = [], links = [], depends_on = [], task_type, project, actor = 'cli', session = '' }, root = rootDir()) {
  if (!title || !String(title).trim()) throw usage('title is required');
  if (!summary || !String(summary).trim()) throw usage('summary is required');
  const cad = String(cadence || 'one-time').trim();
  const taskType = label('task_type', task_type);
  const proj = label('project', project);
  if (!TASK_CADENCES.includes(cad)) throw usage(`cadence must be one of: ${TASK_CADENCES.join(', ')}`);
  const rawBody = body ? String(body).trim() : '';
  if (rawBody) {
    const baseChk = validateBaseThreeSections(rawBody);
    if (!baseChk.ok) throw usage(baseChk.reason);
    const ordChk = validateSectionOrder(rawBody, cad);
    if (!ordChk.ok) throw usage(ordChk.errors.join('; '));
  }
  const state = loadAll(root);
  // Agents (CLI) must declare the decisions they apply before creating a task. The web UI is a human path.
  if (actor !== 'web') requireConsult(state, { session, purpose: 'create' }, root);
  const refs = [...toList(links), ...toList(depends_on)];
  for (const r of refs) if (!state.byId.has(r)) throw notFound(`linked id ${r} does not exist`);
  // A deprecated decision can never be approved, so (like `deprecate` does) keep it as history in
  // links only; otherwise the task would wait forever.
  const dropped = toList(depends_on).filter((x) => state.byId.get(x)?.type === 'decision' && state.byId.get(x).status === 'deprecated');
  const deps = toList(depends_on).filter((x) => !dropped.includes(x));
  const linkIds = [...new Set([...toList(links), ...dropped])];
  // Same rule as claim/boot: any non-approved decision in depends_on means the task is not ready.
  const waiting = deps.filter((x) => state.byId.get(x)?.type === 'decision' && state.byId.get(x).status !== 'approved');
  const status = waiting.length ? 'blocked' : 'todo';
  const id = nextId('T', state.tasks);
  const ts = nowIso();
  const item = {
    id, type: 'task', cadence: cad, title: String(title).trim(), status, summary: String(summary).trim(),
    created_at: ts, updated_at: ts, tags: toList(tags), links: linkIds, depends_on: deps,
    ...(taskType ? { task_type: taskType } : {}), ...(proj ? { project: proj } : {}),
    _file: newItemFile('task', id, title, root),
    _body: `# ${String(title).trim()}\n\n${String(summary).trim()}\n\n${rawBody ? rawBody + '\n' : defaultTaskBody()}`,
  };
  saveItem(item, root);
  appendEvent({ type: 'task.created', id, title: item.title, actor, session, data: { cadence: cad } }, root);
  if (waiting.length) appendEvent({ type: 'task.blocked', id, title: item.title, actor, session, data: { decision: waiting[0], decisions: waiting, from: 'todo' } }, root);
  finish(root);
  return { id, status, cadence: cad, file: item._file, waiting_on: waiting, ...(dropped.length ? { dropped_deprecated: dropped } : {}) };
}

export function planTask(id, { text, session = '', actor = 'cli' } = {}, root = rootDir()) {
  if (typeof text !== 'string' || !text.trim()) throw usage('plan text is required');
  const state = loadAll(root);
  const t = getItem(state, id, 'task');
  const cad = taskCadence(t);
  if (cad === 'daily') throw gate(`${id} is a daily task; ## Plan is only allowed on one-time tasks`);
  if (t.status === 'done' || t.status === 'archived') throw gate(`${id} is already ${t.status}`);
  if (t.status === 'in_progress') throw gate(`${id} is already in_progress; ## Plan can only be written or updated before claim`);
  const agentText = stripPlanHeader(text);
  const cg = requireConsult(state, { session, task: t, purpose: 'plan' }, root);
  const beforeBase = baseSpecHash(t._body);
  let nextBody = setPlanInBody(t._body, agentText);
  const chk = planCheck(nextBody);
  if (!chk.ok) throw usage(chk.reason);
  // The plan states the decisions applied, taken from the planning session's own declaration.
  if (cg.decl) nextBody = setPlanInBody(t._body, `${planHeader(cg.decl, state)}\n\n${agentText.trim()}`);
  if (baseSpecHash(nextBody) !== beforeBase) {
    throw gate(`${id} base sections (## Context, ## Task, ## Expected Output) must remain unchanged when setting ## Plan`);
  }
  const ts = nowIso();
  t._body = nextBody;
  t.updated_at = ts;
  saveItem(t, root);
  appendEvent({ type: 'task.planned', id, title: t.title, actor, session, ...(cg.decl ? { data: { decisions_applied: appliedData(cg.decl) } } : {}) }, root);
  finish(root);
  return { id, status: t.status, cadence: cad, planned: true, file: t._rel, ...(cg.decl ? { decisions_applied: appliedData(cg.decl).decisions } : {}) };
}

export function claim(id, { session, actor = 'cli' } = {}, root = rootDir()) {
  if (!session) throw usage('--session <name> is required to claim a task');
  const state = loadAll(root);
  const t = getItem(state, id, 'task');
  if (t.status === 'in_progress') {
    if (t.session_id === session) {
      const st = consultStatus(state, { session, task: t }, root);
      return { id, status: t.status, resumed: true, ...(st.status !== 'ok' ? { warnings: [...st.reasons.map((r) => `warning: ${r}`), `Fix: ${st.fix}`] } : {}) };
    }
    throw gate(`${id} is already in_progress under session "${t.session_id}"`);
  }
  if (t.status !== 'todo') throw gate(`${id} is ${t.status}; only todo tasks can be claimed`);
  const blockers = toList(t.depends_on).map((d) => state.byId.get(d)).filter((d) => d && d.type === 'decision' && d.status !== 'approved');
  if (blockers.length) throw gate(`${id} depends on unapproved decision(s): ${blockers.map((d) => `${d.id} (${d.status})`).join(', ')}`);
  const cg = requireConsult(state, { session, task: t, purpose: 'claim' }, root);
  const ts = nowIso();
  Object.assign(t, { status: 'in_progress', session_id: session, claimed_by: actor, claimed_at: ts, updated_at: ts, spec_sha256: specHash(t._body) });
  saveItem(t, root);
  appendEvent({ type: 'task.claimed', id, title: t.title, actor, session }, root);
  finish(root);
  return { id, status: 'in_progress', session, ...(cg.warnings.length ? { warnings: cg.warnings } : {}) };
}

export function proposeDecision({ task, title, summary, body = '', tags = [], session = '', actor = 'cli', approved = false, humanConfirmed = false }, root = rootDir()) {
  if (approved || humanConfirmed) {
    throw gate('decisions created via CLI always start in review; only a human may approve them in the web control plane (node .harness/server.mjs)');
  }
  if (!task) throw usage('--task <T-id> is required');
  if (!title || !String(title).trim()) throw usage('--title is required');
  if (!summary || !String(summary).trim()) throw usage('--summary is required');
  const state = loadAll(root);
  const t = getItem(state, task, 'task');
  if (t.status === 'done' || t.status === 'archived') throw gate(`${task} is already ${t.status}`);
  if (t.status === 'in_progress' && session && t.session_id && t.session_id !== session) {
    throw gate(`${task} is held by session "${t.session_id}"`);
  }
  const id = nextId('D', state.decisions);
  const ts = nowIso();
  const d = {
    id, type: 'decision', title: String(title).trim(), status: 'review', summary: String(summary).trim(),
    created_at: ts, updated_at: ts, tags: toList(tags), links: [task], depends_on: [],
    _file: newItemFile('decision', id, title, root),
    _body: `# ${String(title).trim()}\n\n${String(summary).trim()}\n\n## Context\n\nRaised while working on ${task}.\n\n${body ? `## Options considered\n\n${String(body).trim()}\n` : '## Options considered\n\n_To be filled in._\n'}\n## Decision\n\n_Pending human approval._\n`,
  };
  saveItem(d, root);
  appendEvent({ type: 'decision.created', id, title: d.title, actor, session, data: { task } }, root);

  t.depends_on = [...new Set([...toList(t.depends_on), id])];
  t.links = [...new Set([...toList(t.links), id])];
  const prev = t.status;
  t.status = 'blocked';
  t.updated_at = ts;
  saveItem(t, root);
  appendEvent({ type: 'task.blocked', id: task, title: t.title, actor, session, data: { decision: id, from: prev } }, root);
  finish(root);
  return { decision: id, task, task_status: 'blocked' };
}

// Human-only transitions. The CLI never calls these; only the local server does.
function decide(id, to, { actor = 'web' } = {}, root = rootDir()) {
  const state = loadAll(root);
  const d = getItem(state, id, 'decision');
  if (d.status !== 'review') throw gate(`${id} is ${d.status}; only review decisions can be ${to}`);
  const ts = nowIso();
  d.status = to;
  d.updated_at = ts;
  saveItem(d, root);
  appendEvent({ type: `decision.${to}`, id, title: d.title, actor }, root);

  // Approve: tasks whose decisions are now all approved resume.
  // Deprecate: the rejected decision is dropped from depends_on (kept in links),
  // so the task resumes and the agent can take a different path.
  const unblocked = [];
  {
    const fresh = loadAll(root);
    for (const t of fresh.tasks) {
      if (!toList(t.depends_on).includes(id)) continue;
      if (to === 'deprecated') {
        t.depends_on = toList(t.depends_on).filter((x) => x !== id);
        t.updated_at = ts;
        if (t.status !== 'blocked') { saveItem(t, root); continue; }
      }
      if (t.status !== 'blocked') continue;
      const pending = toList(t.depends_on).map((x) => fresh.byId.get(x)).filter((x) => x && x.type === 'decision' && x.status !== 'approved');
      if (pending.length) { if (to === 'deprecated') saveItem(t, root); continue; }
      t.status = t.session_id ? 'in_progress' : 'todo';
      t.updated_at = ts;
      saveItem(t, root);
      appendEvent({ type: 'task.unblocked', id: t.id, title: t.title, actor, session: t.session_id || '', data: { decision: id, to: t.status } }, root);
      unblocked.push({ id: t.id, status: t.status });
    }
  }
  finish(root);
  return { id, status: to, unblocked };
}
// Human-only: close a task that will not be finished (failed or abandoned; the reason says which).
// Final: no transition leads out of `archived`, and it never counts as a completion.
export function archiveTask(id, { reason = '', actor = 'web' } = {}, root = rootDir()) {
  const why = typeof reason === 'string' ? reason.replace(/\s+/g, ' ').trim() : '';
  if (!why) throw usage('a reason is required to archive a task: say whether it failed or was abandoned, and why');
  if (why.length > 500) throw usage('the archive reason must be at most 500 characters');
  const state = loadAll(root);
  const t = getItem(state, id, 'task');
  if (t.status === 'done' || t.status === 'archived') throw gate(`${id} is already ${t.status}; only todo, in_progress or blocked tasks can be archived`);
  const from = t.status;
  const ts = nowIso();
  Object.assign(t, { status: 'archived', archived_at: ts, archived_reason: why, updated_at: ts });
  saveItem(t, root);
  appendEvent({ type: 'task.archived', id, title: t.title, actor, session: t.session_id || '', data: { from, reason: why } }, root);
  finish(root);
  return { id, status: 'archived', from, archived_at: ts, reason: why };
}

export const approveDecision = (id, opts, root) => decide(id, 'approved', opts, root);
export const deprecateDecision = (id, opts, root) => decide(id, 'deprecated', opts, root);

// ---- Lessons (PROMPT-009): advisory knowledge, human-approved, never binding ----

// An agent proposes a lesson from a task it worked on. It starts in review, does not touch the task,
// and has no effect until a human approves it in the web control plane.
export function proposeLesson({ task, title, summary, body = '', tags = [], task_type, project, session = '', actor = 'cli', approved = false, humanConfirmed = false }, root = rootDir()) {
  if (approved || humanConfirmed) {
    throw gate('lessons created via CLI always start in review; only a human may approve them in the web control plane (node .harness/server.mjs)');
  }
  if (!task) throw usage('--task <T-id> is required');
  if (!title || !String(title).trim()) throw usage('--title is required');
  if (!summary || !String(summary).trim()) throw usage('--summary is required');
  const state = loadAll(root);
  const t = getItem(state, task, 'task');
  if (t.status === 'todo' || t.status === 'blocked') throw gate(`${task} is ${t.status}; a lesson comes from work that was done: claim the task first, or propose it once the task is in_progress or done`);
  if (t.status === 'archived' && !t.claimed_at) throw gate(`${task} was archived before anyone claimed it; a lesson comes from work that was done`);
  if (t.status === 'in_progress' && session && t.session_id && t.session_id !== session) throw gate(`${task} is held by session "${t.session_id}"`);
  const type = label('task_type', task_type) || t.task_type;
  const proj = label('project', project) || t.project;
  if (!type || !proj) {
    throw usage(`${task} has no ${!type ? 'task_type' : 'project'} label. Fix: pass ${[!type && '--task-type <slug>', !proj && '--project <slug>'].filter(Boolean).join(' and ')} (\`boot\` lists labels already in use)`);
  }
  const id = nextId('L', state.lessons);
  const ts = nowIso();
  const l = {
    id, type: 'lesson', title: String(title).trim(), status: 'review', summary: String(summary).trim(),
    created_at: ts, updated_at: ts, tags: toList(tags), links: [task], task_type: type, project: proj, source_task: task,
    _file: newItemFile('lesson', id, title, root),
    _body: `# ${String(title).trim()}\n\n${String(summary).trim()}\n\n## Context\n\nDistilled from ${task} (${t.title}).\n\n## Lesson\n\n${body ? String(body).trim() : '_To be filled in._'}\n\n## When it applies\n\nTask type \`${type}\`, project \`${proj}\`. Advisory: a lesson never binds an agent; a human can promote it to a decision.\n`,
  };
  saveItem(l, root);
  appendEvent({ type: 'lesson.created', id, title: l.title, actor, session, data: { task, task_type: type, project: proj } }, root);
  finish(root);
  return { lesson: id, task, status: 'review', task_type: type, project: proj };
}

// Human-only transitions. The CLI never calls these; only the local server does.
function decideLesson(id, to, { actor = 'web' } = {}, root = rootDir()) {
  const state = loadAll(root);
  const l = getItem(state, id, 'lesson');
  // Approve only from review. Outdate from review (reject) or from approved (it went stale): an outdated lesson is never current knowledge.
  const from = to === 'deprecated' ? ['review', 'approved'] : ['review'];
  if (!from.includes(l.status)) throw gate(`${id} is ${l.status}; only ${from.join(' or ')} lessons can be ${to}`);
  l.status = to;
  l.updated_at = nowIso();
  saveItem(l, root);
  appendEvent({ type: `lesson.${to}`, id, title: l.title, actor }, root);
  finish(root);
  return { id, status: to };
}
export const approveLesson = (id, opts, root) => decideLesson(id, 'approved', opts, root);
export const deprecateLesson = (id, opts, root) => decideLesson(id, 'deprecated', opts, root);

// Human-only: turn an approved lesson into a binding rule by creating a decision in review.
// The decision links only the lesson (never the source task), so it blocks nothing until a human approves it.
export function promoteLesson(id, { actor = 'web' } = {}, root = rootDir()) {
  const state = loadAll(root);
  const l = getItem(state, id, 'lesson');
  if (l.status !== 'approved') throw gate(`${id} is ${l.status}; only approved lessons can be promoted to a decision`);
  const did = nextId('D', state.decisions);
  const ts = nowIso();
  const lessonText = (l._body.match(/(?:^|\n)## Lesson\n+([\s\S]*?)(?=\n## |\s*$)/) || [])[1]?.trim() || l.summary;
  const d = {
    id: did, type: 'decision', title: l.title, status: 'review', summary: l.summary,
    created_at: ts, updated_at: ts, tags: [...new Set([...toList(l.tags), 'promoted-lesson'])], links: [id], depends_on: [],
    _file: newItemFile('decision', did, l.title, root),
    _body: `# ${l.title}\n\n${l.summary}\n\n## Context\n\nPromoted by a human from lesson ${id} (task type \`${l.task_type}\`, project \`${l.project}\`, source ${l.source_task}). The lesson was advisory; approving this decision makes it binding.\n\n## Options considered\n\n${lessonText}\n\n## Decision\n\n_Pending human approval._\n`,
  };
  saveItem(d, root);
  appendEvent({ type: 'decision.created', id: did, title: d.title, actor, data: { promoted_from: id } }, root);
  l.promoted_to = [...new Set([...toList(l.promoted_to), did])];
  l.updated_at = ts;
  saveItem(l, root);
  finish(root);
  return { lesson: id, decision: did, status: 'review' };
}

export function complete(id, { session = '', actor = 'cli', worker = '' } = {}, root = rootDir()) {
  const state = loadAll(root);
  const t = getItem(state, id, 'task');
  // Refused while any depends_on decision is not approved, or any linked decision is still in review.
  const pending = [...new Set([...toList(t.depends_on), ...toList(t.links)])]
    .map((x) => state.byId.get(x))
    .filter((x) => x && x.type === 'decision' && (x.status === 'review' || (toList(t.depends_on).includes(x.id) && x.status !== 'approved')));
  if (pending.length) throw gate(`${id} cannot be completed: decision(s) not approved: ${pending.map((d) => `${d.id} (${d.status})`).join(', ')}`);
  if (t.status !== 'in_progress') throw gate(`${id} is ${t.status}; only in_progress tasks can be completed`);
  if (session && t.session_id && t.session_id !== session) throw gate(`${id} is held by session "${t.session_id}"`);
  // The agent must have declared the decisions it applied, and none may have changed since (blocks here, only warns while working).
  const cg = requireConsult(state, { session, task: t, purpose: 'complete' }, root);
  const applied = cg.decl ? appliedData(cg.decl) : null;
  const v = validate(root, state);
  if (!v.ok) throw new HarnessError(EXIT.INVALID, 'validate failed; fix errors before completing', v.errors);
  if (t.spec_sha256 && specHash(t._body) !== t.spec_sha256) {
    throw gate(`${id} cannot be completed: the original task content (including ## Plan and everything before "## Unplanned Work" / "## Evidence") was modified since it was claimed. Restore it and record new findings with: append ${id} --unplanned-file <file>`);
  }
  const cadence = taskCadence(t);
  const ts = nowIso();
  // Who did the work: --worker wins, else the last "Worker:" line in the proof. Recorded on the task as worker_model / worker_effort.
  let wk = null;
  if (worker) {
    const w = workerValue(worker);
    if (!w.ok) throw usage(w.reason);
    wk = splitWorker(w.value);
  } else {
    const runFile = path.join(t._dir, 'runs', `${localYmd()}.md`);
    const proof = cadence === 'daily' && fs.existsSync(runFile) ? fs.readFileSync(runFile, 'utf8') : (evidenceText(t._body) || '');
    wk = findWorker(proof);
  }
  const workerFields = wk ? { worker_model: wk.model, worker_effort: wk.effort } : {};
  const workerWarn = wk ? {} : { warnings: ['warning: no worker recorded. Pass complete --worker "<model name> <effort>" (or append evidence with --worker) so the task records worker_model and worker_effort.'] };
  const sess = session || t.session_id || '';
  if (cadence === 'daily') {
    const today = localYmd();
    const ev = dailyEvidenceCheck(t._body, t._dir, today);
    if (!ev.ok) throw gate(`${id} cannot be completed: ${ev.reason}. Record proof with: append ${id} --evidence-file <file> --session <name>`);
    const runDate = localYmd(new Date(ts));
    if (cg.decl) {
      const runFile = path.join(t._dir, 'runs', `${today}.md`);
      const prev = fs.existsSync(runFile) ? fs.readFileSync(runFile, 'utf8').replace(/\s+$/, '') + '\n\n' : `# ${id} daily run (${today})\n\n`;
      safeWrite(runFile, `${prev}## Decisions Applied\n\n${appliedSection(cg.decl, state)}\n`, root);
    }
    t.status = 'todo';
    Object.assign(t, workerFields);
    t.last_run_at = ts;
    t.updated_at = ts;
    delete t.session_id;
    delete t.claimed_by;
    delete t.claimed_at;
    delete t.spec_sha256;
    saveItem(t, root);
    appendEvent({ type: 'task.daily_completed', id, title: t.title, actor, session: sess, data: { run_date: runDate, last_run_at: ts, ...(wk ? { worker: wk } : {}), ...(applied ? { decisions_applied: applied } : {}) } }, root);
    finish(root);
    return { id, status: 'todo', cadence: 'daily', last_run_at: ts, run_date: runDate, ...workerFields, ...workerWarn, ...(applied ? { decisions_applied: applied.decisions } : {}) };
  }

  const pl = planCheck(t._body);
  if (!pl.ok) throw gate(`${id} cannot be completed: ${pl.reason}. Record a plan before claiming with: plan ${id} --plan-file <file>`);
  const ev = evidenceCheck(t._body, t._dir);
  if (!ev.ok) throw gate(`${id} cannot be completed: ${ev.reason}. Record proof with: append ${id} --evidence-file <file> --session <name>`);
  if (cg.decl) t._body = setDecisionsAppliedInBody(t._body, appliedSection(cg.decl, state));
  Object.assign(t, { status: 'done', completed_at: ts, updated_at: ts, ...workerFields });
  saveItem(t, root);
  appendEvent({ type: 'task.completed', id, title: t.title, actor, session: sess, ...(applied || wk ? { data: { ...(wk ? { worker: wk } : {}), ...(applied ? { decisions_applied: applied } : {}) } } : {}) }, root);
  finish(root);
  return { id, status: 'done', cadence, ...workerFields, ...workerWarn, ...(applied ? { decisions_applied: applied.decisions } : {}) };
}

export function appendSection(id, { kind, text, worker = '' }, { session = '' } = {}, root = rootDir()) {
  if (!['unplanned', 'evidence'].includes(kind)) throw usage('give one of --unplanned, --unplanned-file, --evidence, --evidence-file');
  if (!text || !String(text).trim()) throw usage(`${kind} text is empty`);
  if (worker && kind !== 'evidence') throw usage('--worker applies only to --evidence / --evidence-file');
  let workerWarn = [];
  if (kind === 'evidence') {
    if (worker) {
      const w = workerValue(worker);
      if (!w.ok) throw usage(w.reason);
      if (!hasWorkerLine(text)) text = `Worker: ${w.value}\n\n${String(text).trim()}`;
    } else if (!hasWorkerLine(text)) {
      workerWarn = ['warning: evidence has no "Worker: <model name> <effort>" line. Re-run append with --worker "<model name> <effort>" so reviewers know who produced it.'];
    }
  }
  const state = loadAll(root);
  const t = getItem(state, id, 'task');
  if (t.status !== 'in_progress') throw gate(`${id} is ${t.status}; only in_progress tasks can be appended to`);
  if (session && t.session_id && t.session_id !== session) throw gate(`${id} is held by session "${t.session_id}"`);
  const ts = nowIso();
  const st = consultStatus(state, { session: session || t.session_id || '', task: t }, root);
  const warnings = [...(st.status !== 'ok' ? [...st.reasons.map((r) => `warning: ${r}`), `Fix before complete: ${st.fix}`] : []), ...workerWarn];
  const warn = warnings.length ? { warnings } : {};
  if (kind === 'evidence' && taskCadence(t) === 'daily') {
    const today = localYmd();
    const runFile = path.join(t._dir, 'runs', `${today}.md`);
    const relRun = `tasks/${id}/runs/${today}.md`;
    const entry = `## ${ts}${session ? ` (${session})` : ''}\n\n${String(text).trim()}\n`;
    const prev = fs.existsSync(runFile) ? fs.readFileSync(runFile, 'utf8').replace(/\s+$/, '') + '\n\n' : `# ${id} daily run (${today})\n\n`;
    safeWrite(runFile, prev + entry, root);
    t.updated_at = ts;
    saveItem(t, root);
    finish(root);
    return { id, appended: 'Evidence', file: relRun, run_date: today, ...warn };
  }
  t._body = appendToBody(t._body, kind, text);
  t.updated_at = ts;
  saveItem(t, root);
  finish(root);
  return { id, appended: kind === 'unplanned' ? 'Unplanned Work' : 'Evidence', file: t._rel, ...warn };
}

export function readBody(item) {
  return fs.readFileSync(item._file, 'utf8');
}
