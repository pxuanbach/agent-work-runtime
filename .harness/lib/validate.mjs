// OKF schema + cross-link validation for tasks/ and decisions/.
import { loadAll, ID_RE, LABEL_RE, TASK_STATUSES, TASK_CADENCES, DECISION_STATUSES, LESSON_STATUSES, taskCadence } from './store.mjs';
import { rootDir } from './paths.mjs';
import { validateSectionOrder } from './sections.mjs';

export const REQUIRED = ['id', 'type', 'title', 'status', 'summary', 'created_at', 'updated_at', 'tags', 'links', 'depends_on'];
const LISTS = ['tags', 'links', 'depends_on'];
// Lessons are advisory: they never block or bind a task, so they carry no depends_on.
const LESSON_REQUIRED = REQUIRED.filter((k) => k !== 'depends_on').concat(['task_type', 'project', 'source_task']);
const KINDS = { tasks: { type: 'task', prefix: 'T' }, decisions: { type: 'decision', prefix: 'D' }, lessons: { type: 'lesson', prefix: 'L' } };

export function validate(root = rootDir(), state = loadAll(root)) {
  const errors = [];
  const err = (file, message) => errors.push({ file, message });
  for (const pe of state.parseErrors) err(pe.file, pe.message);

  const seen = new Map();
  for (const it of [...state.tasks, ...state.decisions, ...state.lessons]) {
    const file = it._rel;
    const { type: expectType, prefix } = KINDS[it._kind];
    for (const k of (expectType === 'lesson' ? LESSON_REQUIRED : REQUIRED)) if (!(k in it)) err(file, `missing required field "${k}"`);
    for (const k of ['id', 'type', 'title', 'status', 'summary', 'created_at', 'updated_at']) {
      if (k in it && (typeof it[k] !== 'string' || it[k].trim() === '')) err(file, `field "${k}" must be a non-empty string`);
    }
    for (const k of LISTS) if (k in it && !Array.isArray(it[k])) err(file, `field "${k}" must be a list`);

    if (it.type && it.type !== expectType) err(file, `type "${it.type}" does not match folder (expected "${expectType}")`);
    if (it.id) {
      if (!ID_RE.test(it.id)) err(file, `id "${it.id}" must match T-0000, D-0000 or L-0000`);
      else if (it.id[0] !== prefix) err(file, `id prefix of "${it.id}" does not match type "${expectType}"`);
      if (it._layout === 'dir') { if (it._dirName !== it.id) err(file, `task directory must be named "${it.id}" (found "${it._dirName}")`); }
      else if (!it._name.startsWith(`${it.id}`)) err(file, `filename must start with id "${it.id}"`);
      if (seen.has(it.id)) err(file, `duplicate id "${it.id}" (also in ${seen.get(it.id)})`);
      else seen.set(it.id, file);
    }
    const allowed = expectType === 'task' ? TASK_STATUSES : expectType === 'lesson' ? LESSON_STATUSES : DECISION_STATUSES;
    if (it.status && !allowed.includes(it.status)) err(file, `status "${it.status}" not one of ${allowed.join(', ')}`);
    if (expectType === 'task' && 'cadence' in it && !TASK_CADENCES.includes(it.cadence)) {
      err(file, `cadence "${it.cadence}" not one of ${TASK_CADENCES.join(', ')}`);
    }
    if (expectType !== 'task' && 'cadence' in it) {
      err(file, `${expectType}s cannot define "cadence"`);
    }
    if (expectType === 'lesson' && 'depends_on' in it) err(file, 'lessons are advisory and cannot define "depends_on"');
    if (expectType === 'decision') for (const k of ['task_type', 'project', 'source_task', 'promoted_to']) if (k in it) err(file, `decisions cannot define "${k}"`);
    for (const k of ['task_type', 'project']) {
      if (k in it && (typeof it[k] !== 'string' || !LABEL_RE.test(it[k]))) err(file, `field "${k}" must be a lowercase slug (letters, digits, ".", "_", "-"; max 48 chars)`);
    }
    if (expectType === 'lesson' && 'promoted_to' in it && !Array.isArray(it.promoted_to)) err(file, 'field "promoted_to" must be a list');
    for (const k of ['created_at', 'updated_at', 'claimed_at', 'completed_at', 'last_run_at', 'archived_at']) {
      if (it[k] && Number.isNaN(Date.parse(it[k]))) err(file, `field "${k}" is not an ISO-8601 timestamp`);
    }
    for (const k of ['worker_model', 'worker_effort']) {
      if (k in it && expectType !== 'task') err(file, `${expectType}s cannot define "${k}"`);
      if (k in it && (typeof it[k] !== 'string' || !it[k].trim() || /\s/.test(k === 'worker_effort' ? it[k] : ''))) err(file, `field "${k}" must be a non-empty string${k === 'worker_effort' ? ' without spaces' : ''}`);
    }
    for (const k of ['archived_at', 'archived_reason']) {
      if (k in it && expectType !== 'task') err(file, `${expectType}s cannot define "${k}"`);
      if (expectType === 'task' && it.status === 'archived' && (typeof it[k] !== 'string' || !it[k].trim())) err(file, `archived task must record ${k}`);
    }
    if (expectType === 'task' && it.status === 'in_progress' && !it.session_id) err(file, 'in_progress task must record session_id');
    if (expectType === 'task') {
      const ord = validateSectionOrder(it._body, taskCadence(it));
      for (const msg of ord.errors) err(file, msg);
    }
  }

  for (const it of [...state.tasks, ...state.decisions, ...state.lessons]) {
    const file = it._rel;
    if (it.type === 'lesson') {
      const st = state.byId.get(it.source_task);
      if (it.source_task && (!st || st.type !== 'task')) err(file, `source_task points to nonexistent task "${it.source_task}"`);
      for (const ref of Array.isArray(it.promoted_to) ? it.promoted_to : []) {
        if (state.byId.get(ref)?.type !== 'decision') err(file, `promoted_to points to nonexistent decision "${ref}"`);
      }
    }
    for (const k of ['links', 'depends_on']) {
      if (!Array.isArray(it[k])) continue;
      for (const ref of it[k]) {
        if (ref === it.id) err(file, `${k} references itself`);
        else if (!state.byId.has(ref)) err(file, `${k} points to nonexistent id "${ref}"`);
      }
    }
  }
  return { ok: errors.length === 0, errors, counts: { tasks: state.tasks.length, decisions: state.decisions.length, lessons: state.lessons.length } };
}
