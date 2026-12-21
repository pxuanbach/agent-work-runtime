// Dashboard metrics. Buckets use the calendar date written in each event's
// timestamp (which carries its local offset), so results do not depend on the
// server's timezone.
import { readEvents } from './events.mjs';
import { loadAll, nowIso, DECISION_STATUSES, LESSON_STATUSES, TASK_STATUSES } from './store.mjs';
import { rootDir } from './paths.mjs';

const ymd = (s) => s.slice(0, 10);

function utcDate(day) { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); }
function fmt(d) { return d.toISOString().slice(0, 10); }

export function isoWeek(day) {
  const d = utcDate(day);
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dow);
  const y = d.getUTCFullYear();
  const wk = Math.ceil(((d - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(wk).padStart(2, '0')}`;
}

export function metrics(root = rootDir(), { today = ymd(nowIso()), days = 14, weeks = 8, months = 6 } = {}) {
  const events = readEvents(root);
  const completedAt = new Map(); // task id -> last completion timestamp
  const dailyRunsAt = new Map(); // `${id}|${ymd}` -> last completion timestamp that day
  for (const e of events) {
    if (e.type === 'task.completed' && e.ts) completedAt.set(e.id, e.ts);
    if (e.type === 'task.daily_completed' && e.ts) dailyRunsAt.set(`${e.id}|${ymd(e.ts)}`, e.ts);
  }

  const bucketSeries = (dates) => {
    const count = (keyFn) => { const m = new Map(); for (const d of dates) m.set(keyFn(d), (m.get(keyFn(d)) || 0) + 1); return m; };
    const byDay = count((d) => d), byWeek = count(isoWeek), byMonth = count((d) => d.slice(0, 7));

    const t = utcDate(today);
    const day = [];
    for (let i = days - 1; i >= 0; i--) { const d = new Date(t); d.setUTCDate(t.getUTCDate() - i); const k = fmt(d); day.push({ key: k, count: byDay.get(k) || 0 }); }
    const week = [];
    for (let i = weeks - 1; i >= 0; i--) { const d = new Date(t); d.setUTCDate(t.getUTCDate() - 7 * i); const k = isoWeek(fmt(d)); week.push({ key: k, count: byWeek.get(k) || 0 }); }
    const month = [];
    for (let i = months - 1; i >= 0; i--) { const d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - i, 1)); const k = fmt(d).slice(0, 7); month.push({ key: k, count: byMonth.get(k) || 0 }); }
    return { total: dates.length, day, week, month };
  };

  const completed = bucketSeries([...completedAt.values()].map(ymd));
  const daily_runs = bucketSeries([...dailyRunsAt.values()].map(ymd));

  const state = loadAll(root);
  const decisionCounts = Object.fromEntries(DECISION_STATUSES.map((s) => [s, 0]));
  for (const d of state.decisions) if (d.status in decisionCounts) decisionCounts[d.status]++;
  const lessonCounts = Object.fromEntries(LESSON_STATUSES.map((s) => [s, 0]));
  for (const l of state.lessons) if (l.status in lessonCounts) lessonCounts[l.status]++;
  const taskCounts = Object.fromEntries(TASK_STATUSES.map((s) => [s, 0]));
  for (const x of state.tasks) if (x.status in taskCounts) taskCounts[x.status]++;

  return {
    today,
    completed,
    daily_runs,
    decisions: decisionCounts,
    lessons: lessonCounts,
    tasks: taskCounts,
    events: events.length,
  };
}
