// Load and save OKF task/decision files.
import fs from 'node:fs';
import path from 'node:path';
import { parse, serialize } from './frontmatter.mjs';
import { paths, rootDir, safeWrite } from './paths.mjs';

export const ID_RE = /^(T|D|L)-\d{4}$/;
export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'done', 'archived'];
export const TASK_CADENCES = ['one-time', 'daily'];
export const DECISION_STATUSES = ['review', 'approved', 'deprecated'];
export const LESSON_STATUSES = ['review', 'approved', 'deprecated'];
export const LABEL_RE = /^[a-z0-9][a-z0-9._-]{0,47}$/;

export function nowIso(d = new Date()) {
  const pad = (n) => String(Math.abs(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
}

// Local calendar date (YYYY-MM-DD) for a Date or ISO-8601 timestamp.
export function localYmd(v = new Date()) {
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const taskCadence = (item) => item?.cadence || 'one-time';

export function isDailyCompletedToday(task, today = localYmd()) {
  if (taskCadence(task) !== 'daily' || !task?.last_run_at) return false;
  return localYmd(task.last_run_at) === today;
}

export function isDailyDue(task, today = localYmd()) {
  if (taskCadence(task) !== 'daily' || task?.status !== 'todo') return false;
  if (!task.last_run_at) return true;
  const last = localYmd(task.last_run_at);
  return !last || last < today;
}

export function slugify(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '')
    .trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 48) || 'item';
}

function readDir(dir, kind) {
  const items = [];
  const parseErrors = [];
  if (!fs.existsSync(dir)) return { items, parseErrors };
  const add = (file, name, rel, extra) => {
    const { data, body, error } = parse(fs.readFileSync(file, 'utf8'));
    if (error) { parseErrors.push({ file: rel, message: error }); return; }
    items.push({ ...data, _file: file, _name: name, _rel: rel, _body: body, _kind: kind, ...extra });
  };
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (kind === 'tasks' && ent.isDirectory() && /^T-\d{4}$/.test(ent.name)) {
      const file = path.join(dir, ent.name, 'index.md');
      if (!fs.existsSync(file)) { parseErrors.push({ file: `tasks/${ent.name}`, message: 'task directory is missing index.md' }); continue; }
      add(file, 'index.md', `tasks/${ent.name}/index.md`, { _dir: path.join(dir, ent.name), _dirName: ent.name, _layout: 'dir' });
    } else if (ent.isFile() && ent.name.endsWith('.md')) {
      // Flat files: decisions, and legacy tasks (read-compatible, never created).
      add(path.join(dir, ent.name), ent.name, `${kind}/${ent.name}`, { _dir: dir, _layout: 'flat' });
    }
  }
  return { items, parseErrors };
}

export function loadAll(root = rootDir()) {
  const p = paths(root);
  const t = readDir(p.tasks, 'tasks');
  const d = readDir(p.decisions, 'decisions');
  const l = readDir(p.lessons, 'lessons');
  const byId = new Map();
  for (const it of [...t.items, ...d.items, ...l.items]) if (it.id && !byId.has(it.id)) byId.set(it.id, it);
  return { tasks: t.items, decisions: d.items, lessons: l.items, byId, parseErrors: [...t.parseErrors, ...d.parseErrors, ...l.parseErrors] };
}

export function meta(item) {
  const out = {};
  for (const [k, v] of Object.entries(item)) if (!k.startsWith('_')) out[k] = v;
  return out;
}

export function saveItem(item, root = rootDir()) {
  safeWrite(item._file, serialize(meta(item), item._body || ''), root);
}

export function nextId(prefix, list) {
  let max = 0;
  for (const it of list) {
    const m = String(it.id || '').match(/^[TDL]-(\d{4})$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${String(max + 1).padStart(4, '0')}`;
}

export function newItemFile(kind, id, title, root = rootDir()) {
  const p = paths(root);
  if (kind === 'task') return path.join(p.tasks, id, 'index.md');
  if (kind === 'lesson') return path.join(p.lessons, `${id}-${slugify(title)}.md`);
  return path.join(p.decisions, `${id}-${slugify(title)}.md`);
}
