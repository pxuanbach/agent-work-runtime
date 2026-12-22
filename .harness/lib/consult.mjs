// Decision consult gate. The agent chooses which approved decisions apply; the harness records the
// declaration (an event in events.jsonl), hands back the full text, and checks it at the gates.
// It never decides relevance. Declarations belong to the session that made them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { loadAll, taskCadence } from './store.mjs';
import { appendEvent, readEvents } from './events.mjs';
import { reindex } from './wiki.mjs';
import { rootDir } from './paths.mjs';
import { EXIT, HarnessError } from './lifecycle.mjs';

const CLI = 'node .harness/bin/harness.mjs';
export const CONSULT_EVENT = 'decisions.consulted';

const gate = (m) => new HarnessError(EXIT.GATE, m);
const usage = (m) => new HarnessError(EXIT.USAGE, m);
const notFound = (m) => new HarnessError(EXIT.NOT_FOUND, m);

const toList = (v) => {
  if (Array.isArray(v)) return v.map(String).map((s) => s.trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
};
const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// Content fingerprint. Whitespace-only edits do not change it.
export const fingerprint = (d) => crypto.createHash('sha256').update([d.title, d.summary, d._body].map(squash).join('\n')).digest('hex');

export const approvedOf = (state) => state.decisions.filter((d) => d.status === 'approved');

// Approved decisions a human attached to the task (depends_on or links). Mandatory for the agent.
export function attachedOf(task, state) {
  return [...new Set([...toList(task.depends_on), ...toList(task.links)])]
    .map((id) => state.byId.get(id))
    .filter((d) => d && d.type === 'decision' && d.status === 'approved');
}

// Newest declaration by exactly this session that applies to the task (task-scoped to it, or session-level).
// With no task, only session-level declarations count. An empty session never matches.
export function findDeclaration(events, session, taskId = null) {
  if (!session) return null;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type !== CONSULT_EVENT || e.session !== session) continue;
    const t = e.data?.task || null;
    if (taskId ? (t === null || t === taskId) : t === null) return e;
  }
  return null;
}

const label = (state, id) => {
  const d = state.byId.get(id);
  return d && d.type === 'decision' ? `${id} (${d.title})` : `${id} (missing)`;
};
const labels = (state, ids) => ids.map((id) => label(state, id)).join(', ');

function fixCommand({ session, task, ids }) {
  const base = `${CLI} consult --session ${session || '<session-name>'}${task ? ` --task ${task.id}` : ''}`;
  return ids.length
    ? `${base} --decisions ${ids.join(',')}   (append any other approved decision that applies; \`boot\` lists summaries)`
    : `${base} --decisions <D-ids you chose from boot> | --none --reason "<why no approved decision applies>"`;
}

// Problems with a session's declaration. Pure: no writes.
export function evaluate(state, events, { session, task = null }) {
  const approved = approvedOf(state);
  const decl = findDeclaration(events, session, task?.id || null);
  const attached = task ? attachedOf(task, state).map((d) => d.id) : [];
  const problems = [];
  const active = approved.length > 0 || !!decl;
  if (!active) return { active, decl: null, attached, problems };
  if (!session) {
    problems.push({ kind: 'no_session', ids: [] });
    return { active, decl: null, attached, problems };
  }
  if (!decl) {
    problems.push({ kind: 'missing', ids: attached });
    return { active, decl: null, attached, problems };
  }
  const declared = (decl.data?.decisions || []).map((x) => x.id);
  const omitted = attached.filter((id) => !declared.includes(id));
  if (omitted.length) problems.push({ kind: 'attached_omitted', ids: omitted });
  const removed = [], edited = [];
  for (const x of decl.data?.decisions || []) {
    const cur = state.byId.get(x.id);
    if (!cur || cur.type !== 'decision' || cur.status !== 'approved') removed.push(x.id);
    else if (fingerprint(cur) !== x.hash) edited.push(x.id);
  }
  if (removed.length) problems.push({ kind: 'removed', ids: removed });
  if (edited.length) problems.push({ kind: 'edited', ids: edited });
  const seen = new Set(decl.data?.approved_ids || []);
  const fresh = approved.map((d) => d.id).filter((id) => !seen.has(id));
  if (fresh.length) problems.push({ kind: 'new_approved', ids: fresh });
  return { active, decl, attached, problems };
}

const START_BLOCKS = new Set(['no_session', 'missing', 'attached_omitted']);

function reasonOf(p, { state, session, task, purpose }) {
  const what = { create: 'create a task', plan: `write a plan for ${task?.id}`, claim: `claim ${task?.id}`, complete: `complete ${task?.id}`, work: `continue ${task?.id}` }[purpose] || 'continue';
  switch (p.kind) {
    case 'no_session': return `no session identity: pass --session <name> (or set HARNESS_SESSION) so your declaration of applied decisions can be checked before you ${what}`;
    case 'missing': return `session "${session}" has not declared which approved decisions it applies, so it cannot ${what}`;
    case 'attached_omitted': return `the declaration of session "${session}" omits decision(s) a human attached to ${task?.id}: ${labels(state, p.ids)}`;
    case 'removed': return `decision(s) you declared were removed or are no longer approved: ${labels(state, p.ids)}`;
    case 'edited': return `decision(s) you declared were edited after you declared them: ${labels(state, p.ids)}`;
    case 'new_approved': return `decision(s) were approved after you declared: ${labels(state, p.ids)}`;
    default: return p.kind;
  }
}

// Throws a gate error (exit 3) when the session may not proceed to `purpose`; otherwise returns the declaration
// and the non-blocking problems as warnings. Pre-work gates (create/plan/claim) only block on a missing or incomplete
// declaration; `complete` also blocks on a changed or removed decision and on a newly approved one.
export function requireConsult(state, { session = '', task = null, purpose }, root = rootDir()) {
  const events = readEvents(root);
  const ev = evaluate(state, events, { session, task });
  if (!ev.active) return { decl: null, warnings: [], active: false };
  const blocking = ev.problems.filter((p) => purpose === 'complete' || START_BLOCKS.has(p.kind));
  const warnings = ev.problems.filter((p) => !blocking.includes(p)).map((p) => `warning: ${reasonOf(p, { state, session, task, purpose: 'work' })}. Re-run consult before completing.`);
  if (blocking.length) {
    const reason = blocking.map((p) => reasonOf(p, { state, session, task, purpose })).join('; ');
    const approvedIds = approvedOf(state).map((d) => d.id);
    const relatedIds = [...new Set([...blocking.flatMap((p) => p.ids), ...ev.attached])];
    const related = relatedIds.length ? labels(state, relatedIds) : (approvedIds.length ? `${labels(state, approvedIds)} (approved, pick the ones that apply)` : 'none');
    const keep = (ev.decl?.data?.decisions || []).map((x) => x.id).filter((id) => state.byId.get(id)?.status === 'approved');
    const ids = [...new Set([...keep, ...ev.attached, ...blocking.filter((p) => p.kind === 'new_approved').flatMap((p) => p.ids)])];
    throw gate(`${reason}.\nRelated decisions: ${related}.\nFix: ${fixCommand({ session, task, ids })}`);
  }
  return { decl: ev.decl, warnings, active: true };
}

// Status of one task's declaration for boot / append (never throws).
export function consultStatus(state, { session, task }, root = rootDir()) {
  const ev = evaluate(state, readEvents(root), { session, task });
  if (!ev.active) return { status: 'ok', reasons: [] };
  const reasons = ev.problems.map((p) => reasonOf(p, { state, session, task, purpose: 'work' }));
  const missing = ev.problems.some((p) => p.kind === 'missing' || p.kind === 'no_session');
  const keep = (ev.decl?.data?.decisions || []).map((x) => x.id).filter((id) => state.byId.get(id)?.status === 'approved');
  const ids = [...new Set([...keep, ...ev.attached, ...ev.problems.filter((p) => p.kind === 'new_approved').flatMap((p) => p.ids)])];
  return { status: ev.problems.length ? (missing ? 'missing' : 'stale') : 'ok', reasons, fix: ev.problems.length ? fixCommand({ session, task, ids }) : undefined };
}

const REASON_PLACEHOLDER = /^(none|n\/a|na|nothing|no|-+|\.+|tbd|todo)$/i;

// The `consult` command: validate the choice, store the declaration, hand back the full text.
export function consult({ session = '', task: taskId = '', decisions = [], none = false, reason = '' } = {}, root = rootDir()) {
  const state = loadAll(root);
  const approved = approvedOf(state);
  const approvedList = approved.length ? labels(state, approved.map((d) => d.id)) : 'none';
  if (!session) throw usage(`--session <name> is required: a declaration belongs to the session that makes it, and a session without an identity cannot pass the check.\nRelated decisions: ${approvedList}.\nFix: ${CLI} consult --session <session-name> --decisions <D-ids>  (or set HARNESS_SESSION)`);
  const ids = [...new Set(toList(decisions))];
  const note = String(reason || '').trim();
  if (none && ids.length) throw usage(`give either --decisions or --none, not both.\nRelated decisions: ${labels(state, ids)}.\nFix: ${fixCommand({ session, task: null, ids })}`);
  if (!none && !ids.length) throw usage(`nothing declared: choose the approved decisions that apply, or say why none does.\nRelated decisions: ${approvedList}.\nFix: ${fixCommand({ session, task: null, ids: [] })}`);

  let task = null;
  if (taskId) {
    task = state.byId.get(taskId);
    if (!task) throw notFound(`no item with id ${taskId}`);
    if (task.type !== 'task') throw usage(`${taskId} is a ${task.type}; --task needs a task`);
    if (task.status === 'done' || task.status === 'archived') throw gate(`${taskId} is already ${task.status}; nothing to declare.\nRelated decisions: ${labels(state, attachedOf(task, state).map((d) => d.id)) || 'none'}.\nFix: declare for a task that is todo, blocked or in_progress (\`boot\` lists them), or omit --task for a session-level declaration`);
    if (task.status === 'in_progress' && task.session_id && task.session_id !== session) {
      throw gate(`${taskId} is held by session "${task.session_id}", so session "${session}" cannot declare for it.\nRelated decisions: ${labels(state, attachedOf(task, state).map((d) => d.id)) || 'none'}.\nFix: run consult from session "${task.session_id}", or pick a task that is not held by another session`);
    }
  }
  const attached = task ? attachedOf(task, state).map((d) => d.id) : [];

  for (const id of ids) {
    const d = state.byId.get(id);
    if (!d) throw notFound(`no decision ${id}. Related decisions: ${approved.map((x) => x.id).join(', ') || 'none'}. Fix: choose from the approved list in \`boot\``);
    if (d.type !== 'decision') throw usage(`${id} is a ${d.type}, not a decision`);
    if (d.status !== 'approved') throw gate(`${id} is ${d.status}; only approved decisions bind agents and can be declared.\nRelated decisions: ${label(state, id)}.\nFix: drop ${id} from --decisions, or propose it for approval with propose-decision`);
  }
  if (none) {
    if (attached.length) {
      throw gate(`${taskId} has decision(s) a human attached to it, so "no decision applies" is not allowed.\nRelated decisions: ${labels(state, attached)}.\nFix: ${fixCommand({ session, task, ids: attached })}`);
    }
    if (approved.length) {
      const bare = note.replace(/\s+/g, '');
      if (bare.length < 10 || REASON_PLACEHOLDER.test(note)) {
        throw gate(`a "no decisions" declaration needs a real reason (at least 10 characters saying why no approved decision applies).\nRelated decisions: ${labels(state, approved.map((d) => d.id))}.\nFix: ${CLI} consult --session ${session}${task ? ` --task ${task.id}` : ''} --none --reason "<why none of these applies>"`);
      }
    }
  } else {
    const omitted = attached.filter((id) => !ids.includes(id));
    if (omitted.length) {
      throw gate(`the declaration omits decision(s) a human attached to ${taskId}: ${labels(state, omitted)}.\nRelated decisions: ${labels(state, omitted)}.\nFix: ${fixCommand({ session, task, ids: [...new Set([...ids, ...attached])] })}`);
    }
  }

  const rec = appendEvent({
    type: CONSULT_EVENT,
    id: task ? task.id : 'workspace',
    title: task ? task.title : '',
    actor: 'cli',
    session,
    data: {
      task: task ? task.id : null,
      none: !!none,
      reason: none ? (note || 'No approved decisions exist in the workspace.') : note,
      decisions: ids.map((id) => ({ id, hash: fingerprint(state.byId.get(id)) })),
      approved_ids: approved.map((d) => d.id),
    },
  }, root);
  reindex(root, loadAll(root), { reconcile: false });

  return {
    session,
    task: task ? task.id : null,
    none: !!none,
    reason: rec.data.reason,
    recorded_at: rec.ts,
    attached,
    declared: ids.map((id) => {
      const d = state.byId.get(id);
      return { id, title: d.title, summary: d.summary, content: fs.readFileSync(d._file, 'utf8') };
    }),
    not_chosen: approved.filter((d) => !ids.includes(d.id)).map((d) => ({ id: d.id, title: d.title, summary: d.summary })),
    cadence: task ? taskCadence(task) : null,
  };
}

// "Decisions applied" text for the reviewer, from a stored declaration.
export function appliedList(decl, state) {
  const d = decl.data || {};
  if (d.none) return `None. ${String(d.reason || '').trim()}`;
  return (d.decisions || []).map((x) => `- ${x.id} ${state.byId.get(x.id)?.title || ''}`.trimEnd()).join('\n');
}

export function appliedSection(decl, state) {
  return `Declared by session \`${decl.session}\` at ${decl.ts}.\n\n${appliedList(decl, state)}`;
}

export function appliedData(decl) {
  const d = decl.data || {};
  return { session: decl.session, declared_at: decl.ts, none: !!d.none, reason: d.reason || '', decisions: (d.decisions || []).map((x) => x.id) };
}

// Header written at the top of ## Plan from the planning session's declaration.
export function planHeader(decl, state) {
  const d = decl.data || {};
  if (d.none) return `Decisions applied: none. ${String(d.reason || '').trim()}`;
  return `Decisions applied:\n${appliedList(decl, state)}`;
}

// Drop a previous harness-written header so re-planning from `show` output does not stack headers.
export function stripPlanHeader(text) {
  return String(text).replace(/\r\n?/g, '\n').replace(/^\s*Decisions applied:[^\n]*\n(?:[ \t]*- [^\n]*\n?)*/i, '').replace(/^\n+/, '');
}
