// OKF schema + cross-link validation for tasks/ and decisions/.
import { loadAll, ID_RE, TASK_STATUSES, TASK_CADENCES, DECISION_STATUSES, taskCadence } from './store.mjs';
import { rootDir } from './paths.mjs';
import { validateSectionOrder } from './sections.mjs';

export const REQUIRED = ['id', 'type', 'title', 'status', 'summary', 'created_at', 'updated_at', 'tags', 'links', 'depends_on'];
const LISTS = ['tags', 'links', 'depends_on'];

export function validate(root = rootDir(), state = loadAll(root)) {
  const errors = [];
  const err = (file, message) => errors.push({ file, message });
  for (const pe of state.parseErrors) err(pe.file, pe.message);

  const seen = new Map();
  for (const it of [...state.tasks, ...state.decisions]) {
    const file = it._rel;
    for (const k of REQUIRED) if (!(k in it)) err(file, `missing required field "${k}"`);
    for (const k of ['id', 'type', 'title', 'status', 'summary', 'created_at', 'updated_at']) {
      if (k in it && (typeof it[k] !== 'string' || it[k].trim() === '')) err(file, `field "${k}" must be a non-empty string`);
    }
    for (const k of LISTS) if (k in it && !Array.isArray(it[k])) err(file, `field "${k}" must be a list`);

    const expectType = it._kind === 'tasks' ? 'task' : 'decision';
    if (it.type && it.type !== expectType) err(file, `type "${it.type}" does not match folder (expected "${expectType}")`);
    if (it.id) {
      if (!ID_RE.test(it.id)) err(file, `id "${it.id}" must match T-0000 or D-0000`);
      else if ((it.id[0] === 'T') !== (expectType === 'task')) err(file, `id prefix of "${it.id}" does not match type "${expectType}"`);
      if (it._layout === 'dir') { if (it._dirName !== it.id) err(file, `task directory must be named "${it.id}" (found "${it._dirName}")`); }
      else if (!it._name.startsWith(`${it.id}`)) err(file, `filename must start with id "${it.id}"`);
      if (seen.has(it.id)) err(file, `duplicate id "${it.id}" (also in ${seen.get(it.id)})`);
      else seen.set(it.id, file);
    }
    const allowed = expectType === 'task' ? TASK_STATUSES : DECISION_STATUSES;
    if (it.status && !allowed.includes(it.status)) err(file, `status "${it.status}" not one of ${allowed.join(', ')}`);
    if (expectType === 'task' && 'cadence' in it && !TASK_CADENCES.includes(it.cadence)) {
      err(file, `cadence "${it.cadence}" not one of ${TASK_CADENCES.join(', ')}`);
    }
    if (expectType === 'decision' && 'cadence' in it) {
      err(file, 'decisions cannot define "cadence"');
    }
    for (const k of ['created_at', 'updated_at', 'claimed_at', 'completed_at', 'last_run_at']) {
      if (it[k] && Number.isNaN(Date.parse(it[k]))) err(file, `field "${k}" is not an ISO-8601 timestamp`);
    }
    if (expectType === 'task' && it.status === 'in_progress' && !it.session_id) err(file, 'in_progress task must record session_id');
    if (expectType === 'task') {
      const ord = validateSectionOrder(it._body, taskCadence(it));
      for (const msg of ord.errors) err(file, msg);
    }
  }

  for (const it of [...state.tasks, ...state.decisions]) {
    const file = it._rel;
    for (const k of ['links', 'depends_on']) {
      if (!Array.isArray(it[k])) continue;
      for (const ref of it[k]) {
        if (ref === it.id) err(file, `${k} references itself`);
        else if (!state.byId.has(ref)) err(file, `${k} points to nonexistent id "${ref}"`);
      }
    }
  }
  return { ok: errors.length === 0, errors, counts: { tasks: state.tasks.length, decisions: state.decisions.length } };
}
