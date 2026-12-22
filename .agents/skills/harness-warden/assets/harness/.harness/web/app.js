import { renderMarkdown, esc } from './md.js';

const $ = (s) => document.querySelector(s);
const VIEWS = ['board', 'tasks', 'decisions', 'lessons', 'events', 'metrics'];
const ACK_KEY = 'wr.ack.v1';
const WIDE_KEY = 'wr.wide.v1';
const ui = {
  view: 'board', sel: null, creating: false,
  boardFilter: 'all', taskFilter: 'all', cadenceFilter: 'all', decFilter: 'all', lessonFilter: 'all', lessonType: 'all', lessonProject: 'all', period: 'day',
  state: null, metrics: null, events: [], items: [], byId: new Map(),
};

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function toast(msg, kind = 'ok') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast ${kind}`;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 3500);
}

/* ---------- acknowledged state: what the operator has already seen ---------- */
let wide = false;
try { wide = localStorage.getItem(WIDE_KEY) === '1'; } catch { wide = false; }
const applyWide = () => {
  $('.layout').classList.toggle('wide', wide);
  for (const b of document.querySelectorAll('[data-wide]')) { b.textContent = wide ? 'Collapse' : 'Expand'; b.setAttribute('aria-pressed', String(wide)); }
};
let paneClosed = false;
const applyPane = () => { $('.layout').classList.toggle('nopass', paneClosed); };
let ack = null;
try { ack = JSON.parse(localStorage.getItem(ACK_KEY)); } catch { ack = null; }
const saveAck = () => { try { localStorage.setItem(ACK_KEY, JSON.stringify(ack)); } catch { /* storage unavailable: lit rows last for this page load */ } };
function baseline() {
  if (ack) return;
  ack = {};
  for (const it of ui.items) ack[it.id] = it.updated_at;
  saveAck();
}
const isChanged = (it) => !!ack && ack[it.id] !== it.updated_at;
function acknowledge(ids) {
  if (!ack) return;
  for (const id of ids) { const it = ui.byId.get(id); if (it) ack[id] = it.updated_at; }
  saveAck();
}

/* ---------- clocks ---------- */
const ts = (s) => { const n = Date.parse(s); return Number.isNaN(n) ? null : n; };
function sinceOf(it) {
  if (it.type === 'decision' || it.type === 'lesson') return it.status === 'review' ? ts(it.created_at) : null;
  if (it.status === 'in_progress') return ts(it.claimed_at || it.updated_at);
  if (it.status === 'blocked') return ts(it.updated_at);
  if (it.status === 'todo') return ts(it.created_at);
  return null;
}
function fmt(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${String(m % 60).padStart(2, '0')}m`;
  return `${Math.floor(h / 24)}d ${String(h % 24).padStart(2, '0')}h`;
}
const stamp = (s) => String(s || '').replace('T', ' ').slice(0, 16);
const clockHtml =(it) => { const t = sinceOf(it); return t == null ? '<span class="dim">—</span>' : `<span data-since="${t}">${esc(fmt(Date.now() - t))}</span>`; };
function tick() { for (const el of document.querySelectorAll('[data-since]')) el.textContent = fmt(Date.now() - Number(el.dataset.since)); }

/* ---------- vocabulary ---------- */
const LABEL = { review: 'REVIEW', approved: 'APPROVED', deprecated: 'DEPRECATED', todo: 'READY', in_progress: 'RUNNING', blocked: 'BLOCKED', done: 'DONE', archived: 'ARCHIVED' };
const isClosed = (it) => it.status === 'done' || it.status === 'archived';
const pad2 = (n) => String(n).padStart(2, '0');
const localYmd = (v = new Date()) => {
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};
const cadenceOf = (it) => it?.cadence || 'one-time';
const isDailyDoneToday = (it) => cadenceOf(it) === 'daily' && !!it?.last_run_at && localYmd(it.last_run_at) === localYmd();
const chip = (s, text) => `<span class="chip ${esc(s)}">${esc(text || LABEL[s] || s)}</span>`;
// Worker avatar: monogram of the model that completed the task, hue derived from the model name; effort goes in the tooltip.
function workerBadge(it) {
  if (it.type !== 'task' || !it.worker_model) return '';
  const model = String(it.worker_model);
  const effort = it.worker_effort ? String(it.worker_effort) : '';
  const mono = (model.match(/[a-z0-9]/gi) || ['?']).slice(0, 2).join('').toUpperCase();
  let h = 0; for (const ch of model.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const label = `Worker: ${model}${effort ? ` (${effort} effort)` : ''}`;
  return `<span class="wk" style="--h:${h}" title="${esc(label)}" aria-label="${esc(label)}" role="img">${esc(mono)}</span>`;
}
const taskChips = (it) => {
  const cad = cadenceOf(it) === 'daily' ? '<span class="chip cadence">DAILY</span>' : '';
  if (cadenceOf(it) === 'daily' && it.status === 'todo') {
    return cad + chip(isDailyDoneToday(it) ? 'done' : 'todo', isDailyDoneToday(it) ? 'DONE TODAY' : 'DUE TODAY');
  }
  return cad + chip(it.status);
};
// A lesson is advisory knowledge: its retired state reads OUTDATED and it always carries an ADVISORY tag.
const statusChip = (it) => (it.type === 'lesson'
  ? chip(it.status, it.status === 'deprecated' ? 'OUTDATED' : undefined) + '<span class="chip advisory">ADVISORY</span>'
  : chip(it.status));
const decisionPath = (id) => (id.startsWith('L-') ? `/api/lessons/${id}` : `/api/decisions/${id}`);
function actButtons(it) {
  const id = esc(it.id);
  if (it.type === 'decision' && it.status === 'review') return `<button type="button" class="go" data-act="approve" data-id="${id}">Approve</button><button type="button" data-act="deprecate" data-id="${id}">Deprecate</button>`;
  if (it.type === 'lesson' && it.status === 'review') return `<button type="button" class="go" data-act="approve" data-id="${id}">Approve</button><button type="button" data-act="deprecate" data-id="${id}">Mark outdated</button>`;
  if (it.type === 'lesson' && it.status === 'approved') return `<button type="button" data-act="promote" data-id="${id}" title="Create a decision in review from this lesson">Promote to decision</button><button type="button" data-act="deprecate" data-id="${id}">Mark outdated</button>`;
  return '';
}
const idLink = (id) => `<a class="idlink" href="#/item/${esc(id)}">${esc(id)}</a>`;

function holdsOf(it) {
  if (it.type === 'decision') return ui.items.filter((x) => x.type === 'task' && !isClosed(x) && (x.depends_on || []).includes(it.id)).map((x) => x.id);
  if (it.type === 'task' && isClosed(it)) return [];
  return (it.depends_on || []).filter((id) => { const d = ui.byId.get(id); return d && d.type === 'decision' && d.status !== 'approved'; });
}

/* ---------- table ---------- */
const COLS = { clk: 'Wait', id: 'Item', what: 'What it is', holds: 'Holds up', st: 'Status', act: '' };
function thead() { return `<thead><tr>${Object.entries(COLS).map(([k, v]) => `<th class="${k}" scope="col">${esc(v)}</th>`).join('')}</tr></thead>`; }

function row(it) {
  const holds = holdsOf(it);
  const holdsCell = it.type === 'lesson' ? `<span class="dim">${esc(it.task_type || '-')} / ${esc(it.project || '-')}</span>` : holds.length ? holds.map(idLink).join(' ') : (it.session_id && !isClosed(it) ? `<span class="dim">${esc(it.session_id)}</span>` : '<span class="dim">—</span>');
  const acts = actButtons(it);
  const cls = [isChanged(it) ? 'chg' : '', ui.sel === it.id ? 'sel' : ''].filter(Boolean).join(' ');
  return `<tr data-id="${esc(it.id)}" class="${cls}">
    <td class="clk">${clockHtml(it)}</td>
    <td class="id"><a href="#/item/${esc(it.id)}">${esc(it.id)}</a></td>
    <td class="what"><span class="t">${esc(it.title)}</span><span class="s">${esc(it.summary || '')}</span></td>
    <td class="holds">${holdsCell}</td>
    <td class="st">${workerBadge(it)}${isChanged(it) ? '<span class="chip chg">CHANGED</span>' : ''}${it.type === 'task' ? taskChips(it) : statusChip(it)}</td>
    <td class="act">${acts}</td></tr>`;
}

function table(list, emptyTitle, emptyText) {
  const body = list.length ? list.map(row).join('') : `<tr><td colspan="6"><div class="empty"><strong>${esc(emptyTitle)}</strong>${esc(emptyText)}</div></td></tr>`;
  return `<table class="tbl">${thead()}<tbody>${body}</tbody></table>`;
}

function seg(attr, options, current) {
  return `<div class="seg" role="group">${options.map(([v, label, n]) => `<button type="button" data-${attr}="${esc(v)}" aria-pressed="${v === current}">${esc(label)}${n === undefined ? '' : `<span class="c${v === 'review' && n > 0 ? ' alert' : ''}">${n}</span>`}</button>`).join('')}</div>`;
}

function ackButton() {
  const n = ui.items.filter(isChanged).length;
  return n ? `<button type="button" data-ack-all>Acknowledge ${n} change${n === 1 ? '' : 's'}</button>` : '<span></span>';
}

const byWait = (a, b) => (sinceOf(a) ?? Infinity) - (sinceOf(b) ?? Infinity) || a.id.localeCompare(b.id);

function viewBoard() {
  const rank = (it) => {
    if (it.type === 'decision' || it.type === 'lesson') return it.status === 'review' ? 0 : null;
    if (it.status === 'todo' && isDailyDoneToday(it)) return null;
    return ({ blocked: 1, in_progress: 2, todo: 3 }[it.status] ?? null);
  };
  const open = ui.items.map((it) => [it, rank(it)]).filter(([, r]) => r !== null);
  const count = (r) => open.filter(([, x]) => x === r).length;
  const want = { review: 0, blocked: 1, in_progress: 2, todo: 3 }[ui.boardFilter];
  const shown = open.filter(([, r]) => want === undefined || r === want).sort((a, b) => a[1] - b[1] || byWait(a[0], b[0])).map(([it]) => it);
  const empty = ui.boardFilter === 'all'
    ? ['Nothing is open.', 'Create a task to start. Decisions agents raise will appear here, ranked by how long they have waited.']
    : ['Nothing in this group.', 'Switch to All open to see the rest of the board.'];
  return `<div class="tools">${seg('bf', [
    ['all', 'All open', open.length], ['review', 'Waiting for Approval', count(0)], ['blocked', 'Blocked', count(1)], ['in_progress', 'Running', count(2)], ['todo', 'Ready', count(3)],
  ], ui.boardFilter)}${ackButton()}</div>${table(shown, ...empty)}`;
}

function viewTasks() {
  const tasks = ui.state.tasks;
  const order = { in_progress: 0, blocked: 1, todo: 2, done: 3, archived: 4 };
  const byCad = ui.cadenceFilter === 'all' ? tasks : tasks.filter((t) => cadenceOf(t) === ui.cadenceFilter);
  const shown = (ui.taskFilter === 'all' ? byCad : byCad.filter((t) => t.status === ui.taskFilter)).slice().sort((a, b) => order[a.status] - order[b.status] || byWait(a, b));
  const n = (s) => byCad.filter((t) => t.status === s).length;
  const nc = (c) => tasks.filter((t) => cadenceOf(t) === c).length;
  return `<div class="tools">${seg('tf', [['all', 'All', byCad.length], ['todo', 'Ready', n('todo')], ['in_progress', 'Running', n('in_progress')], ['blocked', 'Blocked', n('blocked')], ['done', 'Done', n('done')], ['archived', 'Archived', n('archived')]], ui.taskFilter)}${seg('cf', [['all', 'All cadences', tasks.length], ['one-time', 'One-time', nc('one-time')], ['daily', 'Daily', nc('daily')]], ui.cadenceFilter)}${ackButton()}</div>
    ${table(shown, tasks.length ? 'No tasks match these filters.' : 'No tasks yet.', tasks.length ? 'Pick another status or cadence above.' : 'Use New task to create the first one. Agents only work on tasks a human created.')}`;
}

function viewDecisions() {
  const decs = ui.state.decisions;
  const n = (s) => decs.filter((d) => d.status === s).length;
  const shown = (ui.decFilter === 'all' ? decs : decs.filter((d) => d.status === ui.decFilter)).slice().sort((a, b) => (a.status === 'review' ? 0 : 1) - (b.status === 'review' ? 0 : 1) || byWait(a, b));
  const msg = { review: ['Nothing is waiting for approval.', 'When an agent escalates a choice it lands here with a running clock.'], approved: ['No approved decisions.', 'Approved decisions are the only ones agents follow.'], deprecated: ['No deprecated decisions.', 'Deprecated decisions stay as history.'], all: ['No decisions yet.', 'Agents raise decisions with propose-decision when they are blocked.'] }[ui.decFilter];
  return `<div class="tools">${seg('df', [['all', 'All', decs.length], ['review', 'Waiting for Approval', n('review')], ['approved', 'Approved', n('approved')], ['deprecated', 'Deprecated', n('deprecated')]], ui.decFilter)}${ackButton()}</div>${table(shown, ...msg)}`;
}

function viewLessons() {
  const all = ui.state.lessons;
  const types = [...new Set(all.map((l) => l.task_type).filter(Boolean))].sort();
  const projects = [...new Set(all.map((l) => l.project).filter(Boolean))].sort();
  const n = (s) => all.filter((l) => l.status === s).length;
  const scoped = all.filter((l) => (ui.lessonType === 'all' || l.task_type === ui.lessonType) && (ui.lessonProject === 'all' || l.project === ui.lessonProject));
  const shown = (ui.lessonFilter === 'all' ? scoped : scoped.filter((l) => l.status === ui.lessonFilter)).slice().sort((a, b) => (a.status === 'review' ? 0 : 1) - (b.status === 'review' ? 0 : 1) || byWait(a, b));
  const opts = (list, cur, label) => `<option value="all">${esc(label)}</option>${list.map((v) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(v)}</option>`).join('')}`;
  const msg = { all: ['No lessons yet.', 'Agents propose lessons with propose-lesson after finishing work. A lesson is advisory and has no effect until you approve it.'], review: ['No lesson is waiting for approval.', 'Proposed lessons land here until you approve or retire them.'], approved: ['No approved lessons.', 'Approved lessons are shown to agents as advisory knowledge, never as rules.'], deprecated: ['No outdated lessons.', 'Outdated lessons stay as history and are never shown as current knowledge.'] }[ui.lessonFilter];
  return `<div class="tools">${seg('lf', [['all', 'All', all.length], ['review', 'Waiting for Approval', n('review')], ['approved', 'Approved', n('approved')], ['deprecated', 'Outdated', n('deprecated')]], ui.lessonFilter)}
    <select data-lt aria-label="Filter by task type">${opts(types, ui.lessonType, 'All task types')}</select>
    <select data-lp aria-label="Filter by project">${opts(projects, ui.lessonProject, 'All projects')}</select>${ackButton()}</div>${table(shown, ...msg)}`;
}

function viewEvents() {
  const rows = ui.events.slice(0, 40).map((e) => `<tr><td class="clk dim">${esc(e.ts.replace('T', ' ').slice(0, 16))}</td><td class="id">${esc(e.type)}</td><td class="what"><span class="t">${esc(e.title || '')}</span></td><td class="holds">${idLink(e.id)}</td><td class="st dim">${esc(e.actor || '')}</td></tr>`).join('');
  return `<table class="tbl"><thead><tr><th class="clk" scope="col">Time</th><th class="id" scope="col">Event</th><th class="what" scope="col">Item</th><th class="holds" scope="col">Id</th><th class="st" scope="col">Actor</th></tr></thead><tbody>${rows || '<tr><td colspan="5"><div class="empty"><strong>No events yet.</strong>Every task and decision transition is recorded here.</div></td></tr>'}</tbody></table>`;
}

function viewMetrics() {
  const m = ui.metrics;
  const series = m.completed[ui.period];
  const max = Math.max(1, ...series.map((x) => x.count));
  const total = Math.max(1, m.decisions.review + m.decisions.approved + m.decisions.deprecated);
  const label = (k) => (ui.period === 'month' ? k : k.slice(5));
  return `<div class="metrics">
    <div><h2>Work now</h2><div class="facts"><span><b>${m.tasks.in_progress}</b>running</span><span><b>${m.tasks.blocked}</b>blocked</span><span><b>${m.decisions.review}</b>awaiting approval</span><span><b>${m.lessons.review}</b>lessons to review</span><span><b>${m.completed.total}</b>completed, all time</span></div></div>
    <div><div class="tools"><h2>Tasks completed</h2>${seg('pd', [['day', 'Day'], ['week', 'Week'], ['month', 'Month']], ui.period)}</div>
      <div class="chart" role="img" aria-label="Tasks completed per ${esc(ui.period)}: ${series.map((x) => `${x.key} ${x.count}`).join(', ')}">${series.map((x) => `<div class="bar-col" title="${esc(x.key)}: ${x.count}"><span class="bar-top"><span class="bv">${x.count || ''}</span><span class="bf" style="height:${(x.count / max) * 100}%"></span></span><span class="bk">${esc(label(x.key))}</span></div>`).join('')}</div>
      ${m.completed.total ? '' : '<p class="empty">No tasks completed yet.</p>'}</div>
    <div><h2>Decisions by status</h2><div class="dec">${['review', 'approved', 'deprecated'].map((s) => `<div class="dec-row">${chip(s)}<b>${m.decisions[s]}</b><div class="meter"><span class="m-${s}" style="width:${(m.decisions[s] / total) * 100}%"></span></div></div>`).join('')}</div></div></div>`;
}

/* ---------- chrome ---------- */
function renderChrome() {
  const v = $('#validity');
  const val = ui.state.validation;
  v.textContent = val.ok ? 'validate: OK' : `validate: ${val.errors.length} error(s)`;
  v.className = `pill ${val.ok ? 'ok' : 'bad'}`;
  v.title = val.ok ? '' : val.errors.map((e) => `${e.file}: ${e.message}`).join('\n');
  const waiting = ui.state.decisions.filter((d) => d.status === 'review').length;
  const needs = $('#needs');
  $('#needs-n').textContent = waiting;
  needs.classList.toggle('idle', !waiting);
  const nb = $('#tab-badge');
  nb.textContent = waiting;
  nb.hidden = !waiting;
  const lw = ui.state.lessons.filter((l) => l.status === 'review').length;
  const lb = $('#tab-badge-l');
  lb.textContent = lw;
  lb.hidden = !lw;
  for (const a of document.querySelectorAll('#tabs a')) {
    const on = !ui.creating && a.dataset.v === ui.view;
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

function renderView() {
  const el = $('#view');
  const before = new Map([...el.querySelectorAll('tr[data-id]')].map((r) => [r.dataset.id, r.getBoundingClientRect().top]));
  el.innerHTML = { board: viewBoard, tasks: viewTasks, decisions: viewDecisions, lessons: viewLessons, events: viewEvents, metrics: viewMetrics }[ui.view]();
  if (!before.size || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const r of el.querySelectorAll('tr[data-id]')) {
    const was = before.get(r.dataset.id);
    if (was === undefined) continue;
    const dy = was - r.getBoundingClientRect().top;
    if (Math.abs(dy) < 2) continue;
    r.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
  }
}

/* ---------- the pass ---------- */
function stripLead(body, it) {
  let b = String(body || '').replace(/\r\n?/g, '\n').replace(/^\s+/, '');
  const h = b.match(/^#\s+(.*)\n+/);
  if (h && h[1].trim() === String(it.title).trim()) b = b.slice(h[0].length);
  const p = b.match(/^([^\n]+)\n(\n|$)/);
  if (p && p[1].trim() === String(it.summary).trim()) b = b.slice(p[0].length);
  return b;
}

function fallbackNextStep(it, g) {
  if (it.status === 'archived') return { kind: 'archived', label: 'Archived', command: null, prompt: null, copyable: false, cue: 'Archived by a human. Nothing to run.' };
  if (g.blocked) return { kind: 'blocked', label: 'Blocked', command: null, prompt: null, copyable: false, cue: 'Waiting on human approval of a pending decision.' };
  if (g.done) return { kind: 'done', label: 'Done', command: null, prompt: null, copyable: false, cue: 'Already done. Nothing to run.' };
  if (g.cadence === 'daily') {
    if (g.daily_status === 'completed_today') return { kind: 'completed_today', label: 'Completed today', command: null, prompt: null, copyable: false, cue: 'Completed for today. Due again on the next local calendar day.' };
    return { kind: 'daily', label: 'Due today', command: '/awr-daily', prompt: '/awr-daily', copyable: true, cue: 'Due today. Paste this into a new agent session to run due daily tasks autonomously.' };
  }
  if (g.awaiting_plan) return { kind: 'plan', label: 'Awaiting plan', command: `/awr-plan ${it.id}`, prompt: `/awr-plan ${it.id}`, copyable: true, cue: 'Record ## Plan to unlock /goal.' };
  return { kind: 'goal', label: 'Ready', command: '/goal', prompt: g.prompt, copyable: true, cue: 'Ready to hand off. Paste this into a new agent session.' };
}

function goalCard(it) {
  const g = it.goal;
  if (!g) return '';
  const ns = g.next_step || fallbackNextStep(it, g);
  const cmdTag = ns.kind === 'plan' ? '/awr-plan' : ns.kind === 'daily' ? '/awr-daily' : ns.kind === 'goal' ? '/goal' : '';
  const heading = cmdTag ? `Next Step · <code>${esc(cmdTag)}</code>` : `Next Step · ${esc(ns.label || 'Status')}`;
  const chipHtml = ns.kind === 'plan' ? '<span class="chip">AWAITING PLAN</span>'
    : ns.kind === 'daily' ? '<span class="chip">DUE TODAY</span>' : '';
  const clsMap = { plan: 'awaiting', goal: 'ready', daily: 'daily', blocked: 'blocked', done: 'done', archived: 'done', completed_today: 'daily completed_today' };
  const cls = clsMap[ns.kind] || (g.blocked ? 'blocked' : g.done ? 'done' : 'ready');
  const aria = g.cadence === 'daily' ? 'Daily task next step' : 'Next step';

  let cueHtml;
  if (ns.kind === 'blocked') {
    cueHtml = `<strong>Blocked.</strong> Waiting on human approval of ${g.pending?.length ? g.pending.map((p) => `${idLink(p.id)} (${esc(p.status)})`).join(' ') : 'a pending decision'}. Approve or deprecate before proceeding.`;
  } else if (ns.kind === 'completed_today') {
    cueHtml = `Completed for today${g.last_run_at ? ` at ${esc(stamp(g.last_run_at))}` : ''}. Due again on the next local calendar day.`;
  } else if (ns.kind === 'goal' && (g.completion_waiting_on || []).length) {
    cueHtml = `<strong>Claimable, but completion waits</strong> on ${g.completion_waiting_on.map((p) => `${idLink(p.id)} (${esc(p.status)})`).join(' ')}. Approve or deprecate before the agent finishes.`;
  } else if (ns.kind === 'plan') {
    cueHtml = `Record <code>## Plan</code> to unlock <code>/goal</code>. Paste this command into an agent session, or run <code>node .harness/bin/harness.mjs plan ${esc(it.id)} --plan-file &lt;file&gt;</code>.`;
  } else {
    cueHtml = esc(ns.cue || '');
  }

  const copyPayload = ns.copyable ? (ns.prompt ?? ns.command ?? g.prompt ?? '') : '';
  const copyLabel = ns.kind === 'plan' ? 'Copied /awr-plan command'
    : ns.kind === 'daily' ? 'Copied /awr-daily command'
    : 'Copied /goal prompt';
  const copyBtn = ns.copyable ? `<button type="button" class="solid" data-copy="goal" data-copy-label="${esc(copyLabel)}">Copy</button>` : '';
  const preCls = ns.kind === 'plan' || ns.kind === 'daily' ? ' class="goal-cmd"' : '';
  const bodyHtml = ns.copyable ? `<pre id="goal-text"${preCls} tabindex="0">${esc(copyPayload)}</pre>` : '';

  return `<section class="goal ${cls}" aria-label="${aria}">
      <div class="goal-head"><div class="goal-title"><h3>${heading}</h3>${chipHtml}</div>${copyBtn}</div>
      <p class="goal-cue">${cueHtml}</p>
      ${bodyHtml}
    </section>`;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

// Human-only close for a task that will not be finished. The reason is required and kept in the task.
function archiveForm(it) {
  if (it.type !== 'task' || isClosed(it)) return '';
  return `<details class="archive"><summary>Archive this task</summary>
    <form class="form" id="archive-form" data-id="${esc(it.id)}" autocomplete="off">
      <p class="dim">Closes the task for good, as failed or abandoned. Its files stay, and it does not count as completed. This cannot be undone.</p>
      <label>Reason <input name="reason" required maxlength="500" placeholder="Failed or abandoned, and why"></label>
      <p class="form-error" id="archive-error" hidden></p>
      <div class="row-acts"><button type="submit">Archive ${esc(it.id)}</button></div>
    </form></details>`;
}

const EMPTY_PASS = '<div class="empty-pass"><strong>Select a row to read it.</strong>Rows that agents changed since you last looked stay lit until you open them or acknowledge them.</div>';

function newForm() {
  return `<form class="form" id="new-form" autocomplete="off">
    <h2>New task</h2>
    <label>Title <input name="title" required maxlength="120"></label>
    <label>Summary <input name="summary" required maxlength="240" placeholder="One line an agent can act on"></label>
    <label>Cadence
      <select name="cadence">
        <option value="one-time" selected>one-time (planned, single completion)</option>
        <option value="daily">daily (recurring every calendar day)</option>
      </select>
    </label>
    <label>Task type <input name="task_type" maxlength="48" placeholder="lowercase slug, e.g. research (optional)"></label>
    <label>Project <input name="project" maxlength="48" placeholder="lowercase slug, e.g. my-app (optional)"></label>
    <label>Tags <input name="tags" placeholder="comma,separated"></label>
    <label>Links <input name="links" placeholder="T-0001, D-0002"></label>
    <label>Depends on <input name="depends_on" placeholder="D-0001"></label>
    <label>Body (Markdown) <textarea name="body" rows="8" placeholder="## Context&#10;&#10;...&#10;&#10;## Task&#10;&#10;...&#10;&#10;## Expected Output&#10;&#10;- [ ] ..."></textarea></label>
    <p class="form-error" id="new-error" hidden></p>
    <div class="row-acts"><button type="submit" class="go">Create task</button><a class="btn" href="#/">Cancel</a></div>
  </form>`;
}

let passKey = '';
let passToken = 0;
async function renderPass() {
  const el = $('#pass-body');
  if (ui.creating) { if (passKey !== 'new') { passKey = 'new'; el.innerHTML = newForm(); $('#new-form [name=title]')?.focus(); } return; }
  if (!ui.sel) { if (passKey !== 'none') { passKey = 'none'; el.innerHTML = EMPTY_PASS; } return; }
  const cur = ui.byId.get(ui.sel);
  const key = `${ui.sel}|${cur?.updated_at}|${ui.items.length}`;
  if (key === passKey) return;
  const token = ++passToken;
  try {
    const it = await api(`/api/item/${ui.sel}`);
    if (token !== passToken) return;
    passKey = key;
    const refs = (k) => ((it[k] || []).length ? it[k].map(idLink).join(' ') : '<span class="dim">none</span>');
    const backlinks = ui.items.filter((x) => x.id !== it.id && ((x.links || []).includes(it.id) || (x.depends_on || []).includes(it.id))).map((x) => x.id);
    const holds = holdsOf(it);
    const actBtns = actButtons(it);
    const acts = actBtns ? `<div class="row-acts">${actBtns}</div>` : '';
    const lessonCells = it.type === 'lesson'
      ? `<div><small>Task type</small><span class="m">${esc(it.task_type || '-')}</span></div><div><small>Project</small><span class="m">${esc(it.project || '-')}</span></div><div><small>Source task</small><span class="m">${it.source_task ? idLink(it.source_task) : '<span class="dim">none</span>'}</span></div><div><small>Promoted to</small><span class="m">${refs('promoted_to')}</span></div>`
      : '';
    const taskLabelCells = it.type === 'task' && (it.task_type || it.project)
      ? `<div><small>Task type</small><span class="m">${esc(it.task_type || '-')}</span></div><div><small>Project</small><span class="m">${esc(it.project || '-')}</span></div>` : '';
    const runsHtml = (it.runs || []).length
      ? `<section class="runs" aria-label="Recent daily runs"><h3>Recent runs</h3>${it.runs.map((r) => `<details class="run-entry"><summary>${esc(r.date)} · <code>${esc(r.file)}</code></summary><article class="md">${renderMarkdown(r.content, { assetBase: `/api/tasks/${it.id}/files/` })}</article></details>`).join('')}</section>`
      : '';
    el.innerHTML = `<div>
        <div class="pass-id"><span>${esc(it.id)}</span>${it.type === 'task' ? taskChips(it) : statusChip(it)}<span class="dim">${esc(it.type)}</span><button type="button" class="wide-btn" data-wide aria-pressed="${wide}" title="Make the detail pane wider">${wide ? 'Collapse' : 'Expand'}</button></div>
        <h2>${esc(it.title)}</h2>
        <p class="lead">${esc(it.summary)}</p>
      </div>
      <div class="cells">
        <div><small>Waiting</small><span class="m">${clockHtml(it)}</span></div>
        <div><small>${it.type === 'decision' ? 'Holds up' : 'Waiting on'}</small><span class="m">${holds.length ? holds.map(idLink).join(' ') : '<span class="dim">none</span>'}</span></div>
        ${it.type === 'task' ? `<div><small>Cadence</small><span class="m">${esc(cadenceOf(it))}</span></div><div><small>Last run</small><span class="m">${it.last_run_at ? esc(stamp(it.last_run_at)) : '<span class="dim">never</span>'}</span></div>` : ''}
        ${lessonCells}${taskLabelCells}
        ${it.type === 'lesson' ? '' : `<div><small>Depends on</small><span class="m">${refs('depends_on')}</span></div>`}
        <div><small>Links</small><span class="m">${refs('links')}</span></div>
        <div><small>Referenced by</small><span class="m">${backlinks.length ? backlinks.map(idLink).join(' ') : '<span class="dim">none</span>'}</span></div>
        ${it.type === 'task' && it.worker_model ? `<div><small>Worker</small><span class="m">${workerBadge(it)} ${esc(it.worker_model)}${it.worker_effort ? ` · ${esc(it.worker_effort)}` : ''}</span></div>` : ''}
        <div><small>Session</small><span class="m">${it.session_id ? esc(it.session_id) : '<span class="dim">none</span>'}</span></div>
        <div><small>Created</small><span class="m">${esc(stamp(it.created_at))}</span></div>
        <div><small>Updated</small><span class="m">${esc(stamp(it.updated_at))}</span></div>
        ${it.completed_at ? `<div class="wide"><small>Completed</small><span class="m">${esc(stamp(it.completed_at))}</span></div>` : ''}
        ${it.archived_at ? `<div class="wide"><small>Archived</small><span class="m">${esc(stamp(it.archived_at))} · ${esc(it.archived_reason || '')}</span></div>` : ''}
        <div class="wide"><small>File</small><span class="m">${esc(it.file)}</span></div>
      </div>
      ${acts}
      ${goalCard(it)}
      ${(it.tags || []).length ? `<div class="tags">${it.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
      <article class="md">${renderMarkdown(stripLead(it.body, it), it.type === 'task' ? { assetBase: `/api/tasks/${it.id}/files/` } : {})}</article>
      ${runsHtml}
      ${archiveForm(it)}`;
  } catch (e) {
    if (token === passToken) { passKey = ''; el.innerHTML = `<div class="empty-pass"><strong>Could not open ${esc(ui.sel)}.</strong>${esc(e.message)}</div>`; }
  }
}

/* ---------- state ---------- */
function renderAll() { applyWide(); applyPane(); renderChrome(); renderView(); renderPass().then(applyWide); }

async function refresh({ ackIds = [] } = {}) {
  const [state, metrics, ev] = await Promise.all([api('/api/state'), api('/api/metrics'), api('/api/events')]);
  ui.state = state; ui.metrics = metrics; ui.events = ev.events || [];
  ui.items = [...state.tasks, ...state.decisions, ...state.lessons];
  ui.byId = new Map(ui.items.map((x) => [x.id, x]));
  baseline();
  if (ui.sel) acknowledge([ui.sel]);
  if (ackIds.length) acknowledge(ackIds);
  renderAll();
}

function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const m = h.match(/^item\/([TDL]-\d{4})$/);
  if (m) { ui.sel = m[1]; ui.creating = false; paneClosed = false; }
  else if (h === 'new') { ui.creating = true; ui.sel = null; paneClosed = false; }
  else { ui.view = VIEWS.includes(h) ? h : 'board'; ui.creating = false; ui.sel = null; }
  if (!ui.state) return;
  if (ui.sel) { acknowledge([ui.sel]); if (matchMedia('(max-width: 1099px)').matches) setTimeout(() => $('#pass').scrollIntoView({ block: 'start' }), 0); }
  renderAll();
}

/* ---------- events ---------- */
document.addEventListener('click', async (ev) => {
  const t = ev.target;
  const copyBtn = t.closest('button[data-copy="goal"]');
  if (copyBtn) {
    ev.preventDefault();
    const ok = await copyText($('#goal-text')?.textContent || '');
    const msg = copyBtn.dataset.copyLabel || 'Copied next step';
    toast(ok ? msg : 'Copy failed: select the text and copy it manually', ok ? 'ok' : 'err');
    return;
  }
  const btn = t.closest('button[data-act]');
  if (btn) {
    ev.preventDefault();
    const { act, id } = btn.dataset;
    btn.disabled = true;
    try {
      const r = await api(`${decisionPath(id)}/${act}`, { method: 'POST', body: '{}' });
      const extra = r.unblocked?.length ? ` · resumed ${r.unblocked.map((u) => `${u.id} → ${u.status}`).join(', ')}` : '';
      toast(act === 'promote' ? `${id} promoted: ${r.decision} created in review` : `${id} ${r.status}${extra}`);
      passKey = '';
      await refresh({ ackIds: [id, ...(r.decision ? [r.decision] : []), ...(r.unblocked || []).map((u) => u.id)] });
    } catch (e) { toast(e.message, 'err'); btn.disabled = false; }
    return;
  }
  if (t.closest('#pass-x')) { paneClosed = true; applyPane(); if (ui.sel || ui.creating) location.hash = '#/' + (ui.view === 'board' ? '' : ui.view); return; }
  if (t.closest('[data-wide]')) { wide = !wide; try { localStorage.setItem(WIDE_KEY, wide ? '1' : '0'); } catch { /* not persisted */ } applyWide(); return; }
  if (t.closest('[data-ack-all]')) { acknowledge(ui.items.map((x) => x.id)); renderView(); return; }
  if (t.closest('#needs')) { ui.decFilter = 'review'; return; }
  const set = (attr, key) => { const b = t.closest(`button[data-${attr}]`); if (!b) return false; ui[key] = b.dataset[attr]; renderView(); return true; };
  if (set('bf', 'boardFilter') || set('tf', 'taskFilter') || set('cf', 'cadenceFilter') || set('df', 'decFilter') || set('lf', 'lessonFilter') || set('pd', 'period')) return;
  const tr = t.closest('tr[data-id]');
  if (tr && !t.closest('a, button')) location.hash = `#/item/${tr.dataset.id}`;
});

document.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.matches('select[data-lt]')) { ui.lessonType = t.value; renderView(); }
  if (t.matches('select[data-lp]')) { ui.lessonProject = t.value; renderView(); }
});

document.addEventListener('submit', async (ev) => {
  if (ev.target.id === 'archive-form') {
    ev.preventDefault();
    const { id } = ev.target.dataset;
    const btn = ev.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await api(`/api/tasks/${id}/archive`, { method: 'POST', body: JSON.stringify({ reason: ev.target.elements.reason.value }) });
      toast(`${id} archived`);
      passKey = '';
      await refresh({ ackIds: [id] });
    } catch (e) {
      btn.disabled = false;
      const err = $('#archive-error');
      if (err) { err.textContent = e.message; err.hidden = false; } else toast(e.message, 'err');
    }
    return;
  }
  if (ev.target.id !== 'new-form') return;
  ev.preventDefault();
  const body = Object.fromEntries(new FormData(ev.target).entries());
  try {
    const r = await api('/api/tasks', { method: 'POST', body: JSON.stringify(body) });
    toast(`Created ${r.id}${r.status === 'blocked' ? ' (blocked: waiting on ' + r.waiting_on.join(', ') + ')' : ''}`);
    passKey = '';
    await refresh({ ackIds: [r.id] });
    location.hash = `#/item/${r.id}`;
  } catch (e) {
    const err = $('#new-error'); err.textContent = e.message; err.hidden = false;
  }
});

$('#btn-reindex').addEventListener('click', async () => {
  try {
    const r = await api('/api/reindex', { method: 'POST', body: '{}' });
    toast(`Reindexed${r.validation.ok ? '' : ` · ${r.validation.errors.length} validation error(s)`}`, r.validation.ok ? 'ok' : 'err');
    await refresh();
  } catch (e) { toast(e.message, 'err'); }
});

window.addEventListener('hashchange', route);
window.addEventListener('focus', () => refresh().catch(() => {}));
setInterval(() => { if (!document.hidden && !ui.creating) refresh().catch(() => {}); }, 15000);
setInterval(tick, 30000);

refresh().then(route).catch((e) => toast(`Could not load state: ${e.message}`, 'err'));
