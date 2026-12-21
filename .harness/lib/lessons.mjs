// Lessons: advisory knowledge distilled from finished work (PROMPT-009). A lesson never binds an agent
// and never gates a task. Only a human approves one (web control plane); retrieval returns approved
// lessons only, narrowly scoped by task type and project. Reading/applying is the agent's own declaration.
import { loadAll, taskCadence } from './store.mjs';
import { appendEvent } from './events.mjs';
import { reindex } from './wiki.mjs';
import { rootDir } from './paths.mjs';
import { fingerprint } from './consult.mjs';
import { EXIT, HarnessError } from './lifecycle.mjs';

const CLI = 'node .harness/bin/harness.mjs';
const gate = (m) => new HarnessError(EXIT.GATE, m);
const usage = (m) => new HarnessError(EXIT.USAGE, m);
const notFound = (m) => new HarnessError(EXIT.NOT_FOUND, m);

export const DEFAULT_LIMIT = 5;

const toList = (v) => {
  if (Array.isArray(v)) return v.map(String).map((s) => s.trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
};

export const approvedLessons = (state) => state.lessons.filter((l) => l.status === 'approved');

// Distinct labels already in use (tasks and lessons), so agents reuse them instead of inventing variants.
export function vocabulary(state) {
  const uniq = (key) => [...new Set([...state.tasks, ...state.lessons].map((x) => x[key]).filter((v) => typeof v === 'string' && v))].sort();
  return { task_types: uniq('task_type'), projects: uniq('project') };
}

// Approved lessons relevant to a task type and/or project, best match first:
// both labels match, then project only, then task type only. Never returns review or deprecated lessons.
export function findLessons(state, { task = null, taskType = '', project = '', limit = DEFAULT_LIMIT } = {}) {
  const type = taskType || task?.task_type || '';
  const proj = project || task?.project || '';
  const scored = [];
  for (const l of approvedLessons(state)) {
    const t = !!type && l.task_type === type;
    const p = !!proj && l.project === proj;
    const score = t && p ? 3 : p ? 2 : t ? 1 : 0;
    if (score) scored.push({ l, score });
  }
  scored.sort((a, b) => b.score - a.score || String(a.l.id).localeCompare(String(b.l.id)));
  const cap = Number.isInteger(limit) && limit > 0 ? limit : DEFAULT_LIMIT;
  return {
    task_type: type || null,
    project: proj || null,
    total_matches: scored.length,
    lessons: scored.slice(0, cap).map(({ l, score }) => ({
      id: l.id, title: l.title, summary: l.summary, task_type: l.task_type, project: l.project,
      match: score === 3 ? 'task_type+project' : score === 2 ? 'project' : 'task_type',
      source_task: l.source_task || null,
    })),
  };
}

export const relevantIds = (state, task, limit = DEFAULT_LIMIT) => findLessons(state, { task, limit }).lessons.map((x) => x.id);

// The agent declares which lessons it read and applies (or none). Advisory: nothing gates on it,
// but only approved lessons can be declared, so a review or outdated lesson is never recorded as knowledge.
export function useLessons(taskId, { lessons = [], none = false, session = '' } = {}, root = rootDir()) {
  const state = loadAll(root);
  const t = state.byId.get(taskId);
  if (!t) throw notFound(`no item with id ${taskId}`);
  if (t.type !== 'task') throw usage(`${taskId} is a ${t.type}; use-lessons needs a task`);
  if (!session) throw usage('--session <name> is required (or set HARNESS_SESSION)');
  if (t.status === 'in_progress' && t.session_id && t.session_id !== session) throw gate(`${taskId} is held by session "${t.session_id}"`);
  const ids = [...new Set(toList(lessons))];
  if (none && ids.length) throw usage('give either --lessons or --none, not both');
  if (!none && !ids.length) throw usage('nothing declared: pass --lessons L-0001,... or --none');
  for (const id of ids) {
    const l = state.byId.get(id);
    if (!l) throw notFound(`no lesson ${id}. Fix: choose from \`${CLI} lessons --task ${taskId}\``);
    if (l.type !== 'lesson') throw usage(`${id} is a ${l.type}, not a lesson`);
    if (l.status !== 'approved') {
      throw gate(`${id} is ${l.status}; only approved lessons count as knowledge and can be declared.\nFix: drop ${id} from --lessons (\`${CLI} lessons --task ${taskId}\` lists the approved ones)`);
    }
  }
  const rec = appendEvent({
    type: 'lessons.consulted', id: taskId, title: t.title, actor: 'cli', session,
    data: { task: taskId, none: !!none, lessons: ids.map((id) => ({ id, hash: fingerprint(state.byId.get(id)) })) },
  }, root);
  reindex(root, loadAll(root), { reconcile: false });
  return { task: taskId, session, none: !!none, lessons: ids, recorded_at: rec.ts, cadence: taskCadence(t) };
}
