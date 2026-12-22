// Run: node --test .harness/tests/
// Every test works on a temporary copy of the workspace (HARNESS_ROOT), never the real data.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse, serialize } from '../lib/frontmatter.mjs';
import http from 'node:http';
import { renderMarkdown } from '../web/md.js';
import { createServer } from '../server.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(REPO, '.harness', 'bin', 'harness.mjs');

const temps = [];
after(() => { for (const d of temps) fs.rmSync(d, { recursive: true, force: true }); });

// An empty workspace: same layout as the shipped repository (no tasks, no decisions, no events).
function emptyWorkspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-test-'));
  temps.push(dir);
  for (const d of ['tasks', 'decisions']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const mp = path.join(REPO, '.harness', 'master-prompts');
  fs.cpSync(mp, path.join(dir, '.harness', 'master-prompts'), { recursive: true });
  return dir;
}

const TS = '2026-12-01T09:00:00+07:00';
function put(root, kind, id, slug, fields, body = '', opts = {}) {
  const data = { id, type: kind, title: slug.replace(/-/g, ' '), status: 'todo', summary: `Summary of ${id}`, created_at: TS, updated_at: TS, tags: [], links: [], depends_on: [], ...fields };
  const text = serialize(data, `# ${data.title}\n\n${data.summary}\n\n${body}`);
  if (kind === 'task' && !opts.flat) {
    fs.mkdirSync(path.join(root, 'tasks', id), { recursive: true });
    fs.writeFileSync(path.join(root, 'tasks', id, 'index.md'), text);
  } else fs.writeFileSync(path.join(root, kind === 'task' ? 'tasks' : 'decisions', `${id}-${slug}.md`), text);
}

// A fixture built by the tests, never read from the real tasks/ and decisions/.
//   D-0001 approved, D-0002 review (blocks T-0006), D-0003 deprecated
//   T-0001..T-0003 done, T-0004 and T-0005 todo, T-0006 blocked on D-0002
function workspace() {
  const root = emptyWorkspace();
  put(root, 'decision', 'D-0001', 'approved-choice', { status: 'approved', links: ['T-0001'] });
  put(root, 'decision', 'D-0002', 'open-question', { status: 'review', links: ['T-0006'] });
  put(root, 'decision', 'D-0003', 'rejected-choice', { status: 'deprecated' });
  put(root, 'task', 'T-0001', 'done-a', { status: 'done', completed_at: '2026-12-12T20:15:00+07:00', links: ['D-0001'], depends_on: ['D-0001'] });
  put(root, 'task', 'T-0002', 'done-b', { status: 'done', completed_at: '2026-12-10T18:05:00+07:00' });
  put(root, 'task', 'T-0003', 'done-c', { status: 'done', completed_at: '2026-10-20T17:10:00+07:00' }, '', { flat: true }); // legacy flat file, no Evidence
  put(root, 'task', 'T-0004', 'ready-a', {}, '## Acceptance\n\n- [ ] Do it\n');
  put(root, 'task', 'T-0005', 'ready-b', {});
  put(root, 'task', 'T-0006', 'waiting', { status: 'blocked', claimed_by: 'cli', session_id: 'fx', claimed_at: TS, links: ['D-0002'], depends_on: ['D-0002'] });
  assert.equal(cli(root, 'reindex').code, 0);
  return root;
}

// Raw CLI call: no help from the harness tests. Gate tests use this.
function cliRaw(root, ...args) {
  const r = spawnSync(process.execPath, [CLI, ...args, '--json'], { env: { ...process.env, HARNESS_ROOT: root, HARNESS_SESSION: '' }, encoding: 'utf8' });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* not json */ }
  return { code: r.status, json, stdout: r.stdout, stderr: r.stderr };
}

// Commands the consult gate guards. `cli()` declares every approved decision first (as a diligent agent would),
// so the older lifecycle tests keep exercising their own behavior. Use `cliRaw` to test the gate itself.
const GATED = new Set(['new-task', 'plan', 'claim', 'start', 'complete']);
function cli(root, ...args) {
  const cmd = args[0];
  if (GATED.has(cmd)) {
    const i = args.indexOf('--session');
    let session = i >= 0 ? args[i + 1] : '';
    if (!session && (cmd === 'new-task' || cmd === 'plan')) { session = 'auto-session'; args = [...args, '--session', session]; }
    const approved = (cliRaw(root, 'boot').json?.approved_decisions || []).map((d) => d.id);
    if (session && approved.length) {
      const task = cmd === 'new-task' ? [] : ['--task', args[1]];
      cliRaw(root, 'consult', '--session', session, ...task, '--decisions', approved.join(','));
    }
  }
  return cliRaw(root, ...args);
}

function hashDir(dir) {
  const h = crypto.createHash('sha256');
  if (!fs.existsSync(dir)) return 'missing';
  for (const name of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, name);
    h.update(name);
    h.update(fs.statSync(p).isDirectory() ? hashDir(p) : fs.readFileSync(p));
  }
  return h.digest('hex');
}

const fileOf = (root, id) => {
  if (id.startsWith('T')) { const d = path.join(root, 'tasks', id, 'index.md'); if (fs.existsSync(d)) return d; }
  const dir = path.join(root, id.startsWith('T') ? 'tasks' : id.startsWith('L') ? 'lessons' : 'decisions');
  return path.join(dir, fs.readdirSync(dir).find((n) => n.startsWith(id)));
};

test('frontmatter round-trips and tolerates CRLF', () => {
  const data = { id: 'T-0042', type: 'task', title: 'Colon: test', status: 'todo', summary: 'a "quoted" line', created_at: '2026-12-13T10:00:00+07:00', updated_at: '2026-12-13T10:00:00+07:00', tags: ['a', 'b c'], links: [], depends_on: ['D-0001'] };
  const text = serialize(data, '# Body\n');
  const back = parse(text.replace(/\n/g, '\r\n'));
  assert.equal(back.error, null);
  assert.deepEqual(back.data, data);
  assert.equal(serialize(back.data, back.body), text);
  const block = parse('---\nid: T-0001\ntags:\n  - x\n  - y\n---\nbody');
  assert.deepEqual(block.data.tags, ['x', 'y']);
});

test('validate exits 0 on a valid fixture', () => {
  const r = cli(workspace(), 'validate');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.counts.tasks, 6);
});

test('an empty workspace is valid and every read command works', () => {
  const root = emptyWorkspace();
  const v = cli(root, 'validate');
  assert.equal(v.code, 0, v.stdout + v.stderr);
  assert.deepEqual(v.json.counts, { tasks: 0, decisions: 0, lessons: 0 });
  const b = cli(root, 'boot', '--session', 's');
  assert.equal(b.code, 0);
  assert.deepEqual([b.json.approved_decisions, b.json.ready_tasks, b.json.in_progress, b.json.blocked_tasks], [[], [], [], []]);
  assert.equal(b.json.next.action, 'end_session');
  assert.equal(cli(root, 'reindex').code, 0);
  const m = cli(root, 'metrics');
  assert.equal(m.code, 0);
  assert.equal(m.json.completed.total, 0);
  assert.deepEqual(m.json.decisions, { review: 0, approved: 0, deprecated: 0 });
  assert.equal(cli(root, 'list').code, 0);
});

test('validate fails with clear errors on missing field and dangling link', () => {
  const root = workspace();
  const f = fileOf(root, 'T-0005');
  const { data, body } = parse(fs.readFileSync(f, 'utf8'));
  delete data.summary;
  data.depends_on = ['D-9999'];
  fs.writeFileSync(f, serialize(data, body));
  const r = cli(root, 'validate');
  assert.equal(r.code, 1);
  const msgs = r.json.errors.map((e) => e.message).join('\n');
  assert.match(msgs, /missing required field "summary"/);
  assert.match(msgs, /nonexistent id "D-9999"/);
  // Human-readable form goes to stderr with non-zero exit.
  const plain = spawnSync(process.execPath, [CLI, 'validate'], { env: { ...process.env, HARNESS_ROOT: root }, encoding: 'utf8' });
  assert.equal(plain.status, 1);
  assert.match(plain.stderr, /T-0005.*missing required field "summary"/);
});

test('boot is compact and machine-readable', () => {
  const r = cli(workspace(), 'boot', '--session', 's1');
  assert.equal(r.code, 0);
  for (const k of ['approved_decisions', 'ready_tasks', 'in_progress', 'blocked_tasks']) assert.ok(Array.isArray(r.json[k]), k);
  assert.ok(r.json.approved_decisions.every((d) => !('body' in d) && !('_body' in d)));
  assert.ok(!r.stdout.includes('## Acceptance'), 'boot must not dump bodies');
  assert.ok(r.json.approved_decisions.every((d) => d.status === undefined || d.status === 'approved'));
});

test('end-to-end lifecycle with CLI gates and web approval', async () => {
  const root = workspace();
  const before = hashDir(path.join(root, '.harness', 'master-prompts'));

  // plan then claim
  let r = cli(root, 'plan', 'T-0004', '--plan', '1. Implement CSV export.\n2. Run tests.', '--session', 'e2e');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  r = cli(root, 'claim', 'T-0004', '--session', 'e2e');
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.status, 'in_progress');
  // a second session cannot take it
  r = cli(root, 'claim', 'T-0004', '--session', 'other');
  assert.equal(r.code, 3);

  // propose-decision -> task blocked
  r = cli(root, 'propose-decision', '--task', 'T-0004', '--title', 'CSV column format', '--summary', 'Which columns should the CSV contain?', '--session', 'e2e');
  assert.equal(r.code, 0, r.stdout);
  const dec = r.json.decision;
  assert.match(dec, /^D-\d{4}$/);
  r = cli(root, 'show', 'T-0004');
  assert.equal(r.json.status, 'blocked');
  assert.ok(r.json.depends_on.includes(dec));
  assert.equal(cli(root, 'show', dec).json.status, 'review');

  // complete rejected while decision is in review
  r = cli(root, 'complete', 'T-0004', '--session', 'e2e');
  assert.equal(r.code, 3);
  assert.match(r.json.error, new RegExp(`${dec} \\(review\\)`));
  // CLI approve always rejected
  r = cli(root, 'approve', dec);
  assert.equal(r.code, 3);
  assert.equal(cli(root, 'show', dec).json.status, 'review');

  // human approves via the web server
  process.env.HARNESS_ROOT = root;
  const { start } = await import('../server.mjs');
  const server = await start({ port: 0, root, quiet: true });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Waiting for Approval/);
    const trav = await fetch(`${base}/..%2f..%2ftasks`);
    assert.notEqual(trav.status, 200);
    const noJson = await fetch(`${base}/api/decisions/${dec}/approve`, { method: 'POST' });
    assert.equal(noJson.status, 415);
    const res = await fetch(`${base}/api/decisions/${dec}/approve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'approved');
    assert.deepEqual(body.unblocked, [{ id: 'T-0004', status: 'in_progress' }]);
    const again = await fetch(`${base}/api/decisions/${dec}/approve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(again.status, 409);
  } finally {
    server.close();
  }

  // now complete succeeds
  r = cli(root, 'validate');
  assert.equal(r.code, 0);
  r = cli(root, 'complete', 'T-0004', '--session', 'e2e');
  assert.equal(r.code, 3, 'no Evidence yet');
  assert.equal(cli(root, 'append', 'T-0004', '--evidence', 'Ran `node --test`: 12 passed, 0 failed.', '--session', 'e2e').code, 0);
  r = cli(root, 'complete', 'T-0004', '--session', 'e2e');
  assert.equal(r.code, 0, r.stdout);
  assert.equal(cli(root, 'show', 'T-0004').json.status, 'done');

  // events recorded, wiki updated
  const events = fs.readFileSync(path.join(root, '.harness', 'events', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const types = events.filter((e) => e.id === 'T-0004' || e.id === dec).map((e) => e.type);
  for (const t of ['task.planned', 'task.claimed', 'decision.created', 'task.blocked', 'decision.approved', 'task.completed']) assert.ok(types.includes(t), t);
  assert.match(fs.readFileSync(path.join(root, '.harness', 'wiki', 'index.md'), 'utf8'), new RegExp(dec));
  assert.equal(hashDir(path.join(root, '.harness', 'master-prompts')), before);
});

test('complete is rejected when validate fails', () => {
  const root = workspace();
  assert.equal(cli(root, 'claim', 'T-0005', '--session', 'v').code, 0);
  const f = fileOf(root, 'T-0001');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/^summary:.*$/m, ''));
  const r = cli(root, 'complete', 'T-0005', '--session', 'v');
  assert.equal(r.code, 1);
  assert.equal(cli(root, 'show', 'T-0005').json.status, 'in_progress');
});

test('complete is refused while a linked decision is in review', () => {
  const root = workspace();
  let r = cli(root, 'new-task', '--title', 'Linked to review', '--summary', 'Links D-0002', '--links', 'D-0002');
  assert.equal(r.code, 0, r.stdout);
  const id = r.json.id;
  assert.equal(cli(root, 'claim', id, '--session', 'l').code, 0);
  r = cli(root, 'complete', id, '--session', 'l');
  assert.equal(r.code, 3);
  assert.match(r.json.error, /D-0002 \(review\)/);
});

test('deprecating a decision resumes the blocked task without the dependency', async () => {
  const root = workspace();
  const { deprecateDecision } = await import('../lib/lifecycle.mjs');
  const r = deprecateDecision('D-0002', { actor: 'web' }, root);
  assert.deepEqual(r.unblocked, [{ id: 'T-0006', status: 'in_progress' }]);
  const t = cli(root, 'show', 'T-0006').json;
  assert.deepEqual(t.depends_on, []);
  assert.ok(t.links.includes('D-0002'));
});

test('reindex is idempotent and never touches master-prompts', () => {
  const root = workspace();
  const mp = path.join(root, '.harness', 'master-prompts');
  const before = hashDir(mp);
  cli(root, 'reindex');
  const idx1 = fs.readFileSync(path.join(root, '.harness', 'wiki', 'index.md'), 'utf8');
  const ev1 = fs.readFileSync(path.join(root, '.harness', 'events', 'events.jsonl'), 'utf8');
  const r = cli(root, 'reindex');
  assert.equal(r.code, 0);
  assert.equal(r.json.indexChanged, false);
  assert.equal(r.json.eventsAdded, 0);
  assert.equal(fs.readFileSync(path.join(root, '.harness', 'wiki', 'index.md'), 'utf8'), idx1);
  assert.equal(fs.readFileSync(path.join(root, '.harness', 'events', 'events.jsonl'), 'utf8'), ev1);
  cli(root, 'boot'); cli(root, 'validate');
  assert.equal(hashDir(mp), before);
});

test('master-prompts allows creating new files but refuses modifying or deleting existing ones', async () => {
  const root = workspace();
  const { safeWrite, safeAppend, safeUnlink, ProtectedPathError } = await import('../lib/paths.mjs');
  const existing = path.join(root, '.harness', 'master-prompts', 'PROMPT-001-agent-work-runtime.md');
  const created = path.join(root, '.harness', 'master-prompts', 'PROMPT-999-test.md');
  assert.throws(() => safeWrite(existing, 'overwrite', root), ProtectedPathError);
  assert.throws(() => safeAppend(existing, 'append', root), ProtectedPathError);
  assert.throws(() => safeUnlink(existing, root), ProtectedPathError);
  safeWrite(created, 'new prompt', root);
  assert.equal(fs.readFileSync(created, 'utf8'), 'new prompt');
  assert.throws(() => safeWrite(created, 'overwrite new', root), ProtectedPathError);
  assert.throws(() => safeAppend(created, 'append new', root), ProtectedPathError);
  assert.throws(() => safeUnlink(created, root), ProtectedPathError);
});

test('metrics bucket completions by day, ISO week and month', async () => {
  const root = workspace();
  const { metrics, isoWeek } = await import('../lib/metrics.mjs');
  assert.equal(isoWeek('2026-12-13'), '2026-W50');
  assert.equal(isoWeek('2027-01-01'), '2026-W53');
  const m = metrics(root, { today: '2026-12-13' });
  const get = (s, k) => s.find((x) => x.key === k)?.count;
  assert.equal(get(m.completed.day, '2026-12-12'), 1);
  assert.equal(get(m.completed.week, '2026-W50'), 2);
  assert.equal(get(m.completed.month, '2026-12'), 2);
  assert.equal(get(m.completed.month, '2026-10'), 1);
  assert.deepEqual(m.decisions, { review: 1, approved: 1, deprecated: 1 });
});

test('a proposed decision body is a decision record, not a proposal', () => {
  const root = workspace();
  const r = cli(root, 'propose-decision', '--task', 'T-0004', '--title', 'Pick a format', '--summary', 'Which format?', '--body', 'A or B', '--session', 'p');
  assert.equal(r.code, 0, r.stdout);
  const text = fs.readFileSync(fileOf(root, r.json.decision), 'utf8');
  assert.doesNotMatch(text, /proposal/i);
  assert.match(text, /## Options considered\n\nA or B/);
  assert.match(text, /## Decision\n\n_Pending human approval._/);
});

// ---- PROMPT-002: blocked-on-create, /goal handoff, shared skill ----

test('new-task depending on a review decision starts blocked and cannot be claimed', () => {
  const root = workspace();
  const r = cli(root, 'new-task', '--title', 'Needs D2', '--summary', 'Waits on review', '--depends-on', 'D-0002');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.json.status, 'blocked');
  assert.deepEqual(r.json.waiting_on, ['D-0002']);
  const id = r.json.id;
  assert.equal(cli(root, 'show', id).json.status, 'blocked');
  const b = cli(root, 'boot', '--session', 's');
  assert.ok(!b.json.ready_tasks.some((t) => t.id === id), 'blocked task must not be ready');
  assert.deepEqual(b.json.blocked_tasks.find((t) => t.id === id).waiting_on, ['D-0002']);
  assert.equal(cli(root, 'claim', id, '--session', 's').code, 3);
  assert.equal(cli(root, 'validate').code, 0);
  const events = fs.readFileSync(path.join(root, '.harness', 'events', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(events.filter((e) => e.id === id && e.type !== 'decisions.consulted').map((e) => e.type), ['task.created', 'task.blocked']);
  // reindex must not invent or duplicate events for it
  assert.equal(cli(root, 'reindex').json.eventsAdded, 0);
  // plain-text output names the blocker
  assert.equal(cliRaw(root, 'consult', '--session', 'plain', '--decisions', 'D-0001').code, 0);
  const plain = spawnSync(process.execPath, [CLI, 'new-task', '--title', 'Plain', '--summary', 'x', '--depends-on', 'D-0002', '--session', 'plain'], { env: { ...process.env, HARNESS_ROOT: root }, encoding: 'utf8' });
  assert.match(plain.stdout, /blocked: waiting on D-0002/);
});

test('new-task depending only on approved decisions (or none) stays todo and ready', () => {
  const root = workspace();
  const a = cli(root, 'new-task', '--title', 'Ready one', '--summary', 'ok', '--depends-on', 'D-0001');
  assert.equal(a.json.status, 'todo');
  assert.deepEqual(a.json.waiting_on, []);
  const b = cli(root, 'new-task', '--title', 'No deps', '--summary', 'ok');
  assert.equal(b.json.status, 'todo');
  const boot = cli(root, 'boot', '--session', 's').json;
  for (const id of [a.json.id, b.json.id]) assert.ok(boot.ready_tasks.some((t) => t.id === id), id);
  // links to a review decision do not block (complete is what refuses those)
  assert.equal(cli(root, 'new-task', '--title', 'Linked', '--summary', 'ok', '--links', 'D-0002').json.status, 'todo');
});

test('a task created blocked becomes claimable once a human approves its decision', async () => {
  const root = workspace();
  const id = cli(root, 'new-task', '--title', 'Gate me', '--summary', 'ok', '--depends-on', 'D-0002').json.id;
  const { approveDecision } = await import('../lib/lifecycle.mjs');
  const r = approveDecision('D-0002', { actor: 'web' }, root);
  assert.ok(r.unblocked.some((u) => u.id === id && u.status === 'todo'), JSON.stringify(r.unblocked));
  assert.ok(cli(root, 'boot', '--session', 's').json.ready_tasks.some((t) => t.id === id));
  assert.equal(cli(root, 'claim', id, '--session', 's').code, 0);
});

test('a deprecated decision in depends_on is kept as a link, not a blocker', () => {
  const root = workspace();
  const r = cli(root, 'new-task', '--title', 'Old dep', '--summary', 'ok', '--depends-on', 'D-0003');
  assert.equal(r.json.status, 'todo');
  assert.deepEqual(r.json.dropped_deprecated, ['D-0003']);
  const t = cli(root, 'show', r.json.id).json;
  assert.deepEqual(t.depends_on, []);
  assert.deepEqual(t.links, ['D-0003']);
});

test('--body-file feeds new-task and propose-decision bodies', () => {
  const root = workspace();
  const f1 = path.join(root, 'task-body.md'), f2 = path.join(root, 'dec-body.md');
  fs.writeFileSync(f1, '## Context\n\nBackground.\n\n## Task\n\nHandle quotes.\n\n## Expected Output\n\n- [ ] Handles "quotes" and `ticks`\n');
  fs.writeFileSync(f2, 'Option A: "x"\nOption B: `y`\n');
  const t = cli(root, 'new-task', '--title', 'From file', '--summary', 'ok', '--body-file', f1);
  assert.equal(t.code, 0, t.stdout + t.stderr);
  assert.match(fs.readFileSync(fileOf(root, t.json.id), 'utf8'), /Handles "quotes" and `ticks`/);
  const d = cli(root, 'propose-decision', '--task', t.json.id, '--title', 'Pick', '--summary', 'Which?', '--body-file', f2, '--session', 'x');
  assert.equal(d.code, 0, d.stdout + d.stderr);
  assert.match(fs.readFileSync(fileOf(root, d.json.decision), 'utf8'), /Option B: `y`/);
  assert.equal(cli(root, 'show', t.json.id).json.status, 'blocked');
  assert.equal(cli(root, 'new-task', '--title', 'Bad', '--summary', 'x', '--body-file', path.join(root, 'nope.md')).code, 2);
});

test('buildGoal gates /goal behind ## Plan and composes a copy-ready prompt once planned', async () => {
  const root = workspace();
  const { buildGoal } = await import('../lib/goal.mjs');
  const { loadAll } = await import('../lib/store.mjs');
  let state = loadAll(root);
  const unplanned = buildGoal(state.byId.get('T-0004'), state);
  assert.equal(unplanned.awaiting_plan, true);
  assert.doesNotMatch(unplanned.prompt, /^\/goal /);
  assert.match(unplanned.prompt, /Awaiting plan for T-0004/);

  assert.equal(cli(root, 'plan', 'T-0004', '--plan', '1. Implement step.\n2. Verify output.').code, 0);
  assert.equal(cli(root, 'plan', 'T-0006', '--plan', '1. Wait for D-0002, then run.').code, 0);
  // T-0001 is done so plan is rejected with 3; test done with an inline ## Plan copy.
  assert.equal(cli(root, 'plan', 'T-0001', '--plan', '1. Already completed.').code, 3);
  state = loadAll(root);
  const ready = buildGoal(state.byId.get('T-0004'), state);
  assert.equal(ready.awaiting_plan, false);
  assert.equal(ready.blocked, false);
  assert.match(ready.prompt, /^\/goal Complete harness task T-0004: ready a\n/);
  assert.match(ready.prompt, /Summary: Summary of T-0004/);
  assert.match(ready.prompt, /boot --session <session> --json/);
  assert.match(ready.prompt, /claim T-0004 --session <session>/);
  assert.match(ready.prompt, /show T-0004/);
  assert.match(ready.prompt, /awr-work/);
  assert.doesNotMatch(ready.prompt, /Harness rules:/);
  assert.doesNotMatch(ready.prompt, /- \[ \] Do it/);
  assert.doesNotMatch(ready.prompt, /1\. Implement step\./);
  assert.equal((ready.prompt.match(/# ready a/g) || []).length, 0, 'title heading must not repeat in the body');
  const blocked = buildGoal(state.byId.get('T-0006'), state);
  assert.equal(blocked.blocked, true);
  assert.deepEqual(blocked.pending.map((p) => p.id), ['D-0002']);
  assert.match(blocked.prompt, /STATUS: BLOCKED.*D-0002 \(review\)/);
  // A linked (not depended-on) review decision does not block claim but must warn about complete.
  const linked = buildGoal({ ...state.byId.get('T-0004'), links: ['D-0002'] }, state);
  assert.equal(linked.blocked, false);
  assert.deepEqual(linked.completion_waiting_on.map((d) => d.id), ['D-0002']);
  assert.match(linked.prompt, /`complete` will be refused/);
  const done = buildGoal({ ...state.byId.get('T-0001'), _body: `${state.byId.get('T-0001')._body}\n\n## Plan\n\n1. Already completed the work.\n` }, state);
  assert.equal(done.done, true);
  assert.deepEqual(done.approved.map((d) => d.id), ['D-0001']);
  assert.match(done.prompt, /STATUS: This task is already done/);
  assert.match(done.prompt, /D-0001/);
  const long = { ...state.byId.get('T-0004'), _body: `# ready a\n\nSummary of T-0004\n\n## Plan\n\n1. Step one.\n\n${'x'.repeat(9000)}` };
  const trunc = buildGoal(long, state);
  assert.doesNotMatch(trunc.prompt, /xxxxxxxx/);
  assert.ok(trunc.prompt.length < 600, `slim /goal should stay compact, got ${trunc.prompt.length} chars`);
});

test('GET /api/item returns a goal for tasks only, gates on ## Plan, and ships the handoff UI', async () => {
  const root = workspace();
  const { start } = await import('../server.mjs');
  const server = await start({ port: 0, root, quiet: true });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const get = async (id) => (await fetch(`${base}/api/item/${id}`)).json();
    const unplanned = await get('T-0004');
    assert.equal(unplanned.goal.awaiting_plan, true);
    assert.doesNotMatch(unplanned.goal.prompt, /^\/goal /);

    assert.equal(cli(root, 'plan', 'T-0004', '--plan', '1. Execute T-0004.').code, 0);
    assert.equal(cli(root, 'plan', 'T-0006', '--plan', '1. Execute T-0006.').code, 0);
    const ready = await get('T-0004');
    assert.equal(ready.goal.awaiting_plan, false);
    assert.equal(ready.goal.blocked, false);
    assert.match(ready.goal.prompt, /^\/goal /);
    assert.match(ready.title, /ready a/);
    const blocked = await get('T-0006');
    assert.equal(blocked.goal.blocked, true);
    assert.deepEqual(blocked.goal.pending.map((p) => p.id), ['D-0002']);
    const dec = await get('D-0002');
    assert.equal('goal' in dec, false);
    assert.equal(dec.status, 'review');
    // existing shape is preserved
    for (const k of ['id', 'type', 'title', 'status', 'summary', 'depends_on', 'links', 'body', 'file']) assert.ok(k in ready, k);
    const js = await (await fetch(`${base}/app.js`)).text();
    assert.match(js, /data-copy="goal"/);
    assert.match(js, /navigator\.clipboard/);
    assert.match(js, /AWAITING PLAN/);
    // approving through the web API flips the handoff from blocked to ready
    const ap = await fetch(`${base}/api/decisions/D-0002/approve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(ap.status, 200);
    assert.equal((await get('T-0006')).goal.blocked, false);
  } finally {
    server.close();
  }
});

test('all shared skills live in .agents/skills and .claude resolves to .agents', (t) => {
  const requiredSkills = ['awr-humanizer', 'awr-task', 'awr-plan', 'awr-daily', 'awr-work', 'harness-warden'];
  for (const name of requiredSkills) {
    const skill = path.join(REPO, '.agents', 'skills', name, 'SKILL.md');
    assert.ok(fs.existsSync(skill), `missing .agents/skills/${name}/SKILL.md`);
    const text = fs.readFileSync(skill, 'utf8');
    assert.match(text, new RegExp(`^---\\nname: ${name}\\ndescription: .+\\nversion: \\d+\\.\\d+\\.\\d+(?:\\n[a-z_]+: .+)?\\n---\\n`), name);
    assert.match(text, /Do NOT use/, `${name} description needs an anti-trigger clause`);
    assert.doesNotMatch(text, /^Harness rules:/m, `${name} must not duplicate /goal template`);
    const viaClaude = path.join(REPO, '.claude', 'skills', name, 'SKILL.md');
    if (!fs.existsSync(viaClaude)) { t.diagnostic('.claude link not present in this checkout (symlinks unsupported?)'); assert.fail('.claude must resolve to .agents'); }
    assert.equal(fs.realpathSync(viaClaude), fs.realpathSync(skill));
  }
  const ht = fs.readFileSync(path.join(REPO, '.agents', 'skills', 'awr-task', 'SKILL.md'), 'utf8');
  assert.match(ht, /## Context/);
  assert.match(ht, /## Task/);
  assert.match(ht, /## Expected Output/);
  assert.match(ht, /awr-humanizer/);
  assert.match(ht, /Awaiting plan/);
  const hp = fs.readFileSync(path.join(REPO, '.agents', 'skills', 'awr-plan', 'SKILL.md'), 'utf8');
  assert.match(hp, /`goal <T-ID>`/);
});

test('goal command prints the same prompt the control plane serves', async () => {
  const root = workspace();
  const awaitRes = cli(root, 'goal', 'T-0006');
  assert.equal(awaitRes.code, 0);
  assert.equal(awaitRes.json.awaiting_plan, true);
  assert.match(awaitRes.json.prompt, /Awaiting plan for T-0006/);

  assert.equal(cli(root, 'plan', 'T-0006', '--plan', '1. Resolve after D-0002.').code, 0);
  const r = spawnSync(process.execPath, [CLI, 'goal', 'T-0006'], { env: { ...process.env, HARNESS_ROOT: root, HARNESS_SESSION: '' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^\/goal Complete harness task T-0006: /);
  assert.match(r.stdout, /STATUS: BLOCKED/);
  const j = cli(root, 'goal', 'T-0006');
  assert.equal(j.json.blocked, true);
  assert.equal(j.json.prompt.trimEnd(), r.stdout.trimEnd());
  const { buildGoal } = await import('../lib/goal.mjs');
  const { loadAll } = await import('../lib/store.mjs');
  const state = loadAll(root);
  assert.equal(buildGoal(state.byId.get('T-0006'), state).prompt, j.json.prompt);
  assert.equal(cli(root, 'goal').code, 2);
  assert.equal(cli(root, 'goal', 'D-0001').code, 2);
  assert.equal(cli(root, 'goal', 'T-9999').code, 4);
});

// ---- PROMPT-003: directory-per-task, append-only body, evidence gate, assets ----
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const THREE_BODY = '## Context\n\nNeeds verification.\n\n## Task\n\nRun checks.\n\n## Expected Output\n\n- [ ] works';
const newClaimed = (root, session = 's') => {
  const id = cli(root, 'new-task', '--title', 'Evidence task', '--summary', 'Needs proof', '--body', THREE_BODY).json.id;
  assert.equal(cli(root, 'plan', id, '--plan', '1. Execute checks and collect proof.').code, 0);
  assert.equal(cli(root, 'claim', id, '--session', session).code, 0);
  return id;
};

test('new-task writes tasks/<T-ID>/index.md and indexes it', () => {
  const root = workspace();
  const id = cli(root, 'new-task', '--title', 'Dir task', '--summary', 'x').json.id;
  assert.ok(fs.existsSync(path.join(root, 'tasks', id, 'index.md')));
  assert.match(fs.readFileSync(path.join(root, '.harness', 'wiki', 'index.md'), 'utf8'), new RegExp(`tasks/${id}/index.md`));
  assert.equal(cli(root, 'validate').code, 0);
  assert.equal(cli(root, 'show', id).json.id, id);
});

test('complete needs substantive ## Evidence (exit 3), then passes with text or image-only evidence', () => {
  const root = workspace();
  const id = newClaimed(root);
  assert.equal(cli(root, 'complete', id, '--session', 's').code, 3);
  assert.equal(cli(root, 'append', id, '--evidence', 'TBD', '--session', 's').code, 0);
  let r = cli(root, 'complete', id, '--session', 's');
  assert.equal(r.code, 3); assert.match(r.json.error, /Evidence/);
  // image-only evidence, missing file → 3
  fs.writeFileSync(fileOf(root, id), fs.readFileSync(fileOf(root, id), 'utf8').replace(/## Evidence[\s\S]*$/, '## Evidence\n\n![ok](assets/a.png)\n'));
  assert.equal(cli(root, 'complete', id, '--session', 's').code, 3);
  fs.mkdirSync(path.join(root, 'tasks', id, 'assets'));
  fs.writeFileSync(path.join(root, 'tasks', id, 'assets', 'a.png'), PNG);
  r = cli(root, 'complete', id, '--session', 's');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const id2 = newClaimed(root, 's2');
  assert.equal(cli(root, 'append', id2, '--evidence', 'Ran `npm test`; 4 passed.', '--session', 's2').code, 0);
  assert.equal(cli(root, 'complete', id2, '--session', 's2').code, 0);
});

test('append keeps the spec intact; complete refuses a modified spec', () => {
  const root = workspace();
  const id = newClaimed(root);
  const before = parse(fs.readFileSync(fileOf(root, id), 'utf8'));
  assert.equal(cli(root, 'append', id, '--evidence', 'first proof line here ok', '--session', 's').code, 0);
  assert.equal(cli(root, 'append', id, '--unplanned', 'Found an edge case.', '--session', 's').code, 0);
  assert.equal(cli(root, 'append', id, '--evidence', 'more: `node --test` passed', '--session', 's').code, 0);
  assert.equal(cli(root, 'append', id, '--evidence', 'x', '--session', 'other').code, 3);
  const after = parse(fs.readFileSync(fileOf(root, id), 'utf8'));
  assert.ok(after.body.startsWith(before.body.trimEnd()));
  assert.ok(after.body.indexOf('## Unplanned Work') < after.body.indexOf('## Evidence'));
  // tamper with the original acceptance criteria
  fs.writeFileSync(fileOf(root, id), fs.readFileSync(fileOf(root, id), 'utf8').replace('- [ ] works', '- [x] works'));
  const r = cli(root, 'complete', id, '--session', 's');
  assert.equal(r.code, 3); assert.match(r.json.error, /original task content/);
  fs.writeFileSync(fileOf(root, id), fs.readFileSync(fileOf(root, id), 'utf8').replace('- [x] works', '- [ ] works'));
  assert.equal(cli(root, 'complete', id, '--session', 's').code, 0);
  const done = parse(fs.readFileSync(fileOf(root, id), 'utf8')).data;
  assert.equal(done.status, 'done');
  assert.equal(cli(root, 'validate').code, 0);
});

test('legacy done tasks without Evidence still validate', () => {
  const root = workspace();
  assert.ok(fs.existsSync(path.join(root, 'tasks', 'T-0003-done-c.md')));
  assert.equal(cli(root, 'validate').code, 0);
  assert.equal(cli(root, 'show', 'T-0003').json.status, 'done');
});

test('renderMarkdown renders task-scoped images safely', () => {
  const b = { assetBase: '/api/tasks/T-0001/files/' };
  assert.match(renderMarkdown('![shot](assets/a%20b.png)', b), /<img src="\/api\/tasks\/T-0001\/files\/assets\/a%20b.png" alt="shot"/);
  assert.match(renderMarkdown('![x](assets/_draft_.png)', b), /files\/assets\/_draft_\.png/);
  for (const bad of ['../../x.png', 'https://e.com/a.png', '//e.com/a.png', 'javascript:alert(1)', 'data:image/png;base64,AA', '/etc/x.png']) {
    assert.doesNotMatch(renderMarkdown(`![a](${bad})`, b), /<img/, bad);
  }
  assert.doesNotMatch(renderMarkdown('![<script>x</script>](a.png)', b), /<script>/);
  assert.doesNotMatch(renderMarkdown('![a](a.png)'), /<img/);
});

test('renderMarkdown wraps checklist item inline content in a single span', () => {
  const html = renderMarkdown('- [ ] Run `validate` and check `T-0001`');
  assert.match(html, /<li class="check"><span class="box" aria-hidden="true"><\/span><span class="check-text">Run <code>validate<\/code> and check <code>T-0001<\/code><\/span><\/li>/);
});

test('renderMarkdown keeps ordered list numbering across nested sub-lists and explicit start', () => {
  const md = [
    '1. First step:',
    '   - Sub A',
    '   - Sub B',
    '2. Second step',
    '3. Third step',
    '',
    '4. Resumed after blank line',
  ].join('\n');
  const html = renderMarkdown(md);
  assert.match(html, /<ol><li>First step:<ul><li>Sub A<\/li><li>Sub B<\/li><\/ul><\/li><li>Second step<\/li><li>Third step<\/li><\/ol>/);
  assert.match(html, /<ol start="4"><li>Resumed after blank line<\/li><\/ol>/);
});

function rawGet(port, rawPath, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, method, headers: { Host: 'localhost' } }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: Buffer.concat(chunks) }));
    });
    req.on('error', reject); req.end();
  });
}

test('control plane serves only images inside tasks/<T-ID>/ and reports the index.md path', async () => {
  const root = workspace();
  const id = newClaimed(root);
  fs.mkdirSync(path.join(root, 'tasks', 'T-0004', 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tasks', id, 'a.png'), PNG);
  fs.writeFileSync(path.join(root, 'tasks', id, 'x.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  fs.writeFileSync(path.join(root, 'tasks', 'T-0004', 'assets', 'x.png'), PNG);
  fs.writeFileSync(path.join(root, 'secret.png'), PNG);
  let link = false;
  try { fs.symlinkSync(path.join(root, 'secret.png'), path.join(root, 'tasks', id, 'link.png')); link = true; } catch { /* EPERM on Windows */ }
  const server = createServer({ root });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const item = JSON.parse((await rawGet(port, `/api/item/${id}`)).body);
    assert.equal(item.file, `tasks/${id}/index.md`);
    const ok = await rawGet(port, `/api/tasks/${id}/files/a.png`);
    assert.equal(ok.status, 200); assert.equal(ok.type, 'image/png'); assert.deepEqual(ok.body, PNG);
    const base = `/api/tasks/${id}/files/`;
    for (const p of ['../../T-0004/files/assets/x.png', '..%2f..%2findex.md', '%2e%2e/index.md', '..%5cindex.md', 'a%5c.png', 'index.md', 'x.svg', '../a.png']) {
      const r = await rawGet(port, base + p);
      assert.equal(r.status, 403, p);
    }
    assert.equal((await rawGet(port, `/api/tasks/${id}/files/nope.png`)).status, 404);
    assert.equal((await rawGet(port, `/api/tasks/${id}/files/a.png`, 'POST')).status, 405);
    if (link) assert.equal((await rawGet(port, base + 'link.png')).status, 403);
  } finally { server.close(); }
});

// ---- PROMPT-004: daily vs one-time cadences, 3-section body, plan-gated /goal ----

test('new-task defaults to one-time with three-section body and validates custom section order', () => {
  const root = workspace();
  const created = cli(root, 'new-task', '--title', 'Default three sections', '--summary', 'Check template');
  assert.equal(created.code, 0, created.stdout + created.stderr);
  assert.equal(created.json.cadence, 'one-time');
  const shown = cli(root, 'show', created.json.id).json;
  assert.equal(shown.cadence, 'one-time');
  assert.match(shown.body, /## Context[\s\S]*## Task[\s\S]*## Expected Output/);
  assert.equal(cli(root, 'validate').code, 0);

  // Custom body missing one of the three sections fails with usage code 2.
  const badMissing = cli(root, 'new-task', '--title', 'Bad', '--summary', 'Missing', '--body', '## Context\n\nok\n\n## Task\n\ndo\n');
  assert.equal(badMissing.code, 2);
  assert.match(badMissing.json.error, /## Expected Output/);

  // Custom body out of order fails with usage code 2.
  const badOrder = cli(root, 'new-task', '--title', 'Order', '--summary', 'Out of order', '--body', '## Task\n\na\n\n## Context\n\nb\n\n## Expected Output\n\nc\n');
  assert.equal(badOrder.code, 2);
  assert.match(badOrder.json.error, /in order/);
});

test('plan writes and updates ## Plan without touching base sections and enforces immutability', () => {
  const root = workspace();
  const id = cli(root, 'new-task', '--title', 'Planned task', '--summary', 'Needs a plan', '--body', THREE_BODY).json.id;

  // complete before planning fails (after claim)
  assert.equal(cli(root, 'claim', id, '--session', 'p1').code, 0);
  assert.equal(cli(root, 'append', id, '--evidence', 'Ran check and got 0 errors.', '--session', 'p1').code, 0);
  const noPlanComplete = cli(root, 'complete', id, '--session', 'p1');
  assert.equal(noPlanComplete.code, 3);
  assert.match(noPlanComplete.json.error, /## Plan/);

  // plan is rejected while in_progress
  assert.equal(cli(root, 'plan', id, '--plan', '1. Cannot set while in_progress.').code, 3);

  // Fresh task: plan before claim, update plan, verify base sections unchanged
  const id2 = cli(root, 'new-task', '--title', 'Plan then execute', '--summary', 'Full flow', '--body', THREE_BODY).json.id;
  const p1 = cli(root, 'plan', id2, '--plan', '1. First draft step.');
  assert.equal(p1.code, 0, p1.stdout + p1.stderr);
  const p2 = cli(root, 'plan', id2, '--plan', '1. Updated step.\n2. Run tests.');
  assert.equal(p2.code, 0, p2.stdout + p2.stderr);
  const bodyAfterPlan = cli(root, 'show', id2).json.body;
  assert.ok(bodyAfterPlan.includes(THREE_BODY), 'base three sections must remain intact');
  assert.match(bodyAfterPlan, /## Expected Output[\s\S]*## Plan\n\nDecisions applied:\n- D-0001 [^\n]*\n\n1\. Updated step\./);

  // claim locks base + ## Plan; tampering with ## Plan causes complete to exit 3
  assert.equal(cli(root, 'claim', id2, '--session', 'p2').code, 0);
  assert.equal(cli(root, 'append', id2, '--evidence', 'Ran node --test: all passed.', '--session', 'p2').code, 0);
  const f = fileOf(root, id2);
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('1. Updated step.', '1. Tampered step.'));
  const tampered = cli(root, 'complete', id2, '--session', 'p2');
  assert.equal(tampered.code, 3);
  assert.match(tampered.json.error, /original task content/);

  // Restore ## Plan and complete succeeds; plan on done task is rejected with 3
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('1. Tampered step.', '1. Updated step.'));
  assert.equal(cli(root, 'complete', id2, '--session', 'p2').code, 0);
  assert.equal(cli(root, 'plan', id2, '--plan', '1. Too late.').code, 3);
  const events = fs.readFileSync(path.join(root, '.harness', 'events', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(events.some((e) => e.id === id2 && e.type === 'task.planned'));
});

test('daily task lifecycle: due queue, dated run proof, lock release, same-day exclusion, next-day due', async () => {
  const root = workspace();
  const { localYmd, nowIso } = await import('../lib/store.mjs');
  const today = localYmd();
  const yest = new Date(Date.now() - 86400000);
  const yestYmd = localYmd(yest);

  const d = cli(root, 'new-task', '--title', 'Daily health check', '--summary', 'Verify logs daily', '--cadence', 'daily', '--body', THREE_BODY);
  assert.equal(d.code, 0, d.stdout + d.stderr);
  const id = d.json.id;
  assert.equal(d.json.cadence, 'daily');

  // plan is rejected on daily tasks
  assert.equal(cli(root, 'plan', id, '--plan', '1. Should fail.').code, 3);

  // goal shows daily status instead of /goal
  const gDue = cli(root, 'goal', id);
  assert.equal(gDue.code, 0);
  assert.equal(gDue.json.cadence, 'daily');
  assert.equal(gDue.json.daily_status, 'due_today');
  assert.doesNotMatch(gDue.json.prompt, /^\/goal /);

  // boot places due daily in due_daily_tasks and not in ready_tasks
  let b = cli(root, 'boot', '--session', 'daily-1').json;
  assert.ok(b.due_daily_tasks.some((t) => t.id === id));
  assert.ok(!b.ready_tasks.some((t) => t.id === id));

  // claim and try completing with only yesterday's run file -> rejected with 3
  assert.equal(cli(root, 'claim', id, '--session', 'daily-1').code, 0);
  fs.mkdirSync(path.join(root, 'tasks', id, 'runs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tasks', id, 'runs', `${yestYmd}.md`), 'Yesterday run proof that is long enough.\n');
  assert.equal(cli(root, 'complete', id, '--session', 'daily-1').code, 3);

  // append --evidence writes runs/YYYY-MM-DD.md and complete returns task to todo
  const ap = cli(root, 'append', id, '--evidence', 'Checked logs: 0 errors today.', '--session', 'daily-1');
  assert.equal(ap.code, 0, ap.stdout + ap.stderr);
  assert.equal(ap.json.file, `tasks/${id}/runs/${today}.md`);
  assert.ok(fs.existsSync(path.join(root, 'tasks', id, 'runs', `${today}.md`)));

  const comp = cli(root, 'complete', id, '--session', 'daily-1');
  assert.equal(comp.code, 0, comp.stdout + comp.stderr);
  assert.equal(comp.json.status, 'todo');
  assert.equal(comp.json.run_date, today);
  assert.ok(comp.json.last_run_at);

  // session lock is cleared and task is excluded from due_daily_tasks for today
  const after = cli(root, 'show', id).json;
  assert.equal(after.status, 'todo');
  assert.equal(after.session_id, undefined);
  assert.ok(after.last_run_at);
  b = cli(root, 'boot', '--session', 'daily-2').json;
  assert.ok(!b.due_daily_tasks.some((t) => t.id === id));
  const doneEntry = b.completed_today_daily.find((t) => t.id === id);
  assert.ok(doneEntry);
  assert.equal(doneEntry.has_run_proof, true);
  assert.equal(cli(root, 'goal', id).json.daily_status, 'completed_today');

  // If today's run proof is missing while last_run_at is today, boot flags has_run_proof: false and still excludes it from due_daily_tasks
  fs.unlinkSync(path.join(root, 'tasks', id, 'runs', `${today}.md`));
  b = cli(root, 'boot', '--session', 'daily-2b').json;
  assert.ok(!b.due_daily_tasks.some((t) => t.id === id));
  assert.equal(b.completed_today_daily.find((t) => t.id === id).has_run_proof, false);

  // Rewind last_run_at to 5 days ago -> due once for today (no multi-day backfill) and test dated ## Evidence entry
  const f = fileOf(root, id);
  const parsed = parse(fs.readFileSync(f, 'utf8'));
  const fiveDaysAgo = new Date(Date.now() - 5 * 86400000);
  parsed.data.last_run_at = nowIso(fiveDaysAgo);
  fs.writeFileSync(f, serialize(parsed.data, parsed.body));
  b = cli(root, 'boot', '--session', 'daily-3').json;
  assert.equal(b.due_daily_tasks.filter((t) => t.id === id).length, 1);

  assert.equal(cli(root, 'claim', id, '--session', 'daily-3').code, 0);
  const datedEv = parse(fs.readFileSync(f, 'utf8'));
  datedEv.body = `${datedEv.body.trimEnd()}\n\n## Evidence\n\n### ${today}\n\nVerified service health via dated Evidence heading.\n`;
  fs.writeFileSync(f, serialize(datedEv.data, datedEv.body));
  assert.equal(cli(root, 'complete', id, '--session', 'daily-3').code, 0);

  // Also check awr-daily skill documents today-only + report-back logic
  const hd = fs.readFileSync(path.join(REPO, '.agents', 'skills', 'awr-daily', 'SKILL.md'), 'utf8');
  assert.match(hd, /has_run_proof/);
  assert.match(hd, /backfill/i);

  // Check list --cadence filter and metrics daily_runs
  const dailyList = cli(root, 'list', '--type', 'task', '--cadence', 'daily').json.items;
  assert.deepEqual(dailyList.map((x) => x.id), [id]);
  const m = cli(root, 'metrics').json;
  assert.equal(m.daily_runs.total, 1);

  // Blocked daily task is excluded from due_daily_tasks
  const blockedDaily = cli(root, 'new-task', '--title', 'Blocked daily', '--summary', 'Waits', '--cadence', 'daily', '--depends-on', 'D-0002');
  assert.equal(blockedDaily.json.status, 'blocked');
  assert.ok(!cli(root, 'boot', '--session', 'daily-4').json.due_daily_tasks.some((t) => t.id === blockedDaily.json.id));
  assert.equal(cli(root, 'goal', blockedDaily.json.id).json.daily_status, 'blocked');
});

test('validate rejects ## Plan on daily tasks and out-of-order append sections', () => {
  const root = workspace();
  const id = cli(root, 'new-task', '--title', 'Daily bad plan', '--summary', 'Invalid', '--cadence', 'daily', '--body', THREE_BODY).json.id;
  const f = fileOf(root, id);
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8') + '\n## Plan\n\n1. Not allowed on daily.\n');
  const v = cli(root, 'validate');
  assert.equal(v.code, 1);
  assert.match(v.json.errors.map((e) => e.message).join('\n'), /only allowed on one-time/);
});

test('control plane creates daily tasks and exposes runs and cadence filters in UI', async () => {
  const root = workspace();
  const { start } = await import('../server.mjs');
  const server = await start({ port: 0, root, quiet: true });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const res = await fetch(`${base}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Web daily', summary: 'Created via API', cadence: 'daily' }),
    });
    assert.equal(res.status, 201);
    const created = await res.json();
    assert.equal(created.cadence, 'daily');
    assert.equal(cli(root, 'claim', created.id, '--session', 'w').code, 0);
    assert.equal(cli(root, 'append', created.id, '--evidence', 'Daily web API check passed cleanly.', '--session', 'w').code, 0);
    assert.equal(cli(root, 'complete', created.id, '--session', 'w').code, 0);
    const item = await (await fetch(`${base}/api/item/${created.id}`)).json();
    assert.equal(item.cadence, 'daily');
    assert.equal(item.goal.daily_status, 'completed_today');
    assert.equal(item.runs.length, 1);
    const js = await (await fetch(`${base}/app.js`)).text();
    assert.match(js, /cadenceFilter/);
    assert.match(js, /Daily task/);
  } finally {
    server.close();
  }
});

test('PROMPT-005: buildGoal next_step, GET /api/item, CLI goal, and Next Step UI cover every task state', async () => {
  const root = workspace();
  const { buildGoal } = await import('../lib/goal.mjs');
  const { loadAll } = await import('../lib/store.mjs');
  const { start } = await import('../server.mjs');

  // Create a due daily task and a blocked daily task
  const dailyDueId = cli(root, 'new-task', '--title', 'Daily check', '--summary', 'Run daily check', '--cadence', 'daily', '--body', THREE_BODY).json.id;
  const dailyBlockedId = cli(root, 'new-task', '--title', 'Blocked daily', '--summary', 'Wait on D-0002', '--cadence', 'daily', '--depends-on', 'D-0002', '--body', THREE_BODY).json.id;

  let state = loadAll(root);
  // 1. Unplanned unblocked one-time -> /awr-plan <T-ID>, copyable: true
  const unplanned = buildGoal(state.byId.get('T-0004'), state);
  assert.equal(unplanned.awaiting_plan, true);
  assert.equal(unplanned.next_step.kind, 'plan');
  assert.equal(unplanned.next_step.copyable, true);
  assert.equal(unplanned.next_step.command, '/awr-plan T-0004');
  assert.equal(unplanned.next_step.prompt, '/awr-plan T-0004');

  // 2. Unplanned blocked one-time -> blocked takes precedence, copyable: false
  const unplannedBlocked = buildGoal(state.byId.get('T-0006'), state);
  assert.equal(unplannedBlocked.awaiting_plan, true);
  assert.equal(unplannedBlocked.blocked, true);
  assert.equal(unplannedBlocked.next_step.kind, 'blocked');
  assert.equal(unplannedBlocked.next_step.copyable, false);
  assert.equal(unplannedBlocked.next_step.command, null);
  assert.equal(unplannedBlocked.next_step.prompt, null);

  // 3. Legacy done one-time without ## Plan -> done takes precedence, copyable: false
  const legacyDone = buildGoal(state.byId.get('T-0001'), state);
  assert.equal(legacyDone.done, true);
  assert.equal(legacyDone.next_step.kind, 'done');
  assert.equal(legacyDone.next_step.copyable, false);
  assert.equal(legacyDone.next_step.command, null);
  assert.equal(legacyDone.next_step.prompt, null);

  // 4. Daily due_today -> /awr-daily, copyable: true
  const dailyDue = buildGoal(state.byId.get(dailyDueId), state);
  assert.equal(dailyDue.daily_status, 'due_today');
  assert.equal(dailyDue.next_step.kind, 'daily');
  assert.equal(dailyDue.next_step.copyable, true);
  assert.equal(dailyDue.next_step.command, '/awr-daily');
  assert.equal(dailyDue.next_step.prompt, '/awr-daily');

  // 5. Daily blocked -> copyable: false
  const dailyBlocked = buildGoal(state.byId.get(dailyBlockedId), state);
  assert.equal(dailyBlocked.daily_status, 'blocked');
  assert.equal(dailyBlocked.next_step.kind, 'blocked');
  assert.equal(dailyBlocked.next_step.copyable, false);
  assert.equal(dailyBlocked.next_step.prompt, null);

  // Plan T-0004 and T-0006, and complete dailyDueId for today
  assert.equal(cli(root, 'plan', 'T-0004', '--plan', '1. Execute T-0004.').code, 0);
  assert.equal(cli(root, 'plan', 'T-0006', '--plan', '1. Execute T-0006.').code, 0);
  assert.equal(cli(root, 'claim', dailyDueId, '--session', 'p5').code, 0);
  assert.equal(cli(root, 'append', dailyDueId, '--evidence', 'Verified daily health check output.', '--session', 'p5').code, 0);
  assert.equal(cli(root, 'complete', dailyDueId, '--session', 'p5').code, 0);

  state = loadAll(root);
  // 6. Planned ready one-time -> full /goal prompt, copyable: true
  const plannedReady = buildGoal(state.byId.get('T-0004'), state);
  assert.equal(plannedReady.next_step.kind, 'goal');
  assert.equal(plannedReady.next_step.copyable, true);
  assert.equal(plannedReady.next_step.command, '/goal');
  assert.equal(plannedReady.next_step.prompt, plannedReady.prompt);
  assert.match(plannedReady.next_step.prompt, /^\/goal Complete harness task T-0004:/);

  // 7. Planned blocked one-time -> copyable: false (while CLI prompt stays intact)
  const plannedBlocked = buildGoal(state.byId.get('T-0006'), state);
  assert.equal(plannedBlocked.blocked, true);
  assert.equal(plannedBlocked.next_step.kind, 'blocked');
  assert.equal(plannedBlocked.next_step.copyable, false);
  assert.equal(plannedBlocked.next_step.prompt, null);
  assert.match(plannedBlocked.prompt, /STATUS: BLOCKED/);

  // 8. Daily completed_today -> copyable: false
  const dailyDone = buildGoal(state.byId.get(dailyDueId), state);
  assert.equal(dailyDone.daily_status, 'completed_today');
  assert.equal(dailyDone.next_step.kind, 'completed_today');
  assert.equal(dailyDone.next_step.copyable, false);
  assert.equal(dailyDone.next_step.prompt, null);

  // 9. CLI plain-text goal output remains unchanged for ready, blocked, daily
  const rawReady = spawnSync(process.execPath, [CLI, 'goal', 'T-0004'], { env: { ...process.env, HARNESS_ROOT: root, HARNESS_SESSION: '' }, encoding: 'utf8' });
  assert.equal(rawReady.status, 0, rawReady.stderr);
  assert.equal(rawReady.stdout.trimEnd(), plannedReady.prompt.trimEnd());
  const rawDaily = spawnSync(process.execPath, [CLI, 'goal', dailyDueId], { env: { ...process.env, HARNESS_ROOT: root, HARNESS_SESSION: '' }, encoding: 'utf8' });
  assert.equal(rawDaily.status, 0, rawDaily.stderr);
  assert.equal(rawDaily.stdout.trimEnd(), dailyDone.prompt.trimEnd());
  assert.doesNotMatch(rawDaily.stdout, /^\/goal /);

  // 10. GET /api/item preserves legacy fields and serves next_step + updated Next Step UI
  const server = await start({ port: 0, root, quiet: true });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const get = async (id) => (await fetch(`${base}/api/item/${id}`)).json();
    const apiReady = await get('T-0004');
    assert.equal(apiReady.goal.awaiting_plan, false);
    assert.equal(apiReady.goal.blocked, false);
    assert.equal(apiReady.goal.next_step.kind, 'goal');
    assert.equal(apiReady.goal.next_step.copyable, true);
    assert.equal(apiReady.goal.next_step.prompt, apiReady.goal.prompt);

    const apiBlocked = await get('T-0006');
    assert.equal(apiBlocked.goal.blocked, true);
    assert.equal(apiBlocked.goal.next_step.kind, 'blocked');
    assert.equal(apiBlocked.goal.next_step.copyable, false);

    const apiDone = await get('T-0001');
    assert.equal(apiDone.goal.done, true);
    assert.equal(apiDone.goal.next_step.kind, 'done');
    assert.equal(apiDone.goal.next_step.copyable, false);

    const apiDailyDone = await get(dailyDueId);
    assert.equal(apiDailyDone.goal.daily_status, 'completed_today');
    assert.equal(apiDailyDone.goal.next_step.kind, 'completed_today');
    assert.equal(apiDailyDone.goal.next_step.copyable, false);

    const js = await (await fetch(`${base}/app.js`)).text();
    assert.match(js, /g\.next_step/);
    assert.match(js, /Next Step/);
    assert.match(js, /\/awr-plan/);
    assert.match(js, /\/awr-daily/);
    assert.match(js, /ns\.copyable/);
    const css = await (await fetch(`${base}/style.css`)).text();
    assert.match(css, /\.goal-title/);
    assert.match(css, /\.goal pre\.goal-cmd/);
  } finally {
    server.close();
  }
});

test('PROMPT-006: all CLI decisions start in review and block dependent tasks until human web approval, and slim /goal omits body/rules', async () => {
  const root = workspace();
  const { start } = await import('../server.mjs');
  const created = cli(root, 'new-task', '--title', 'Auth refactor', '--summary', 'Refactor auth middleware', '--body', THREE_BODY);
  assert.equal(created.code, 0, created.stdout + created.stderr);
  const tid = created.json.id;

  // No CLI pre-approval bypass exists: new-decision is removed, and --approved / --human-confirmed are refused with exit 3
  assert.equal(cli(root, 'new-decision', '--task', tid, '--title', 'Require HMAC', '--summary', 'Use HMAC-SHA256', '--approved', '--human-confirmed', '--session', 'awr-task').code, 2);
  assert.equal(cli(root, 'propose-decision', '--task', tid, '--title', 'Bypass', '--summary', 'No', '--approved', '--session', 'awr-task').code, 3);
  assert.equal(cli(root, 'propose-decision', '--task', tid, '--title', 'Bypass', '--summary', 'No', '--human-confirmed', '--session', 'awr-task').code, 3);
  assert.equal(cli(root, 'approve', 'D-0002').code, 3);
  assert.equal(cli(root, 'deprecate', 'D-0002').code, 3);

  // Post-task system decision candidate goes through propose-decision -> review, blocking the dependent task
  const bodyFile = path.join(root, 'review-dec.md');
  fs.writeFileSync(bodyFile, 'All webhooks must verify X-Signature with HMAC-SHA256.');
  const pd = cli(root, 'propose-decision', '--task', tid, '--title', 'Verify webhook signatures', '--summary', 'Require HMAC-SHA256 on all webhook routes', '--body-file', bodyFile, '--tags', 'security,system', '--session', 'awr-task');
  assert.equal(pd.code, 0, pd.stdout + pd.stderr);
  const did = pd.json.decision;
  assert.equal(pd.json.task, tid);
  assert.equal(pd.json.task_status, 'blocked');

  const dec = cli(root, 'show', did).json;
  assert.equal(dec.status, 'review');
  assert.ok(dec.links.includes(tid));
  assert.match(dec.body, /X-Signature with HMAC-SHA256/);

  const blockedTask = cli(root, 'show', tid).json;
  assert.equal(blockedTask.status, 'blocked');
  assert.ok(blockedTask.depends_on.includes(did));
  assert.ok(blockedTask.links.includes(did));

  // Dependent task cannot be claimed and goal/next_step stays blocked until a human approves the decision
  assert.equal(cli(root, 'claim', tid, '--session', 'work-1').code, 3);
  const blockedGoal = cli(root, 'goal', tid);
  assert.equal(blockedGoal.code, 0);
  assert.equal(blockedGoal.json.blocked, true);
  assert.equal(blockedGoal.json.next_step.kind, 'blocked');
  assert.equal(blockedGoal.json.next_step.copyable, false);

  // Human approves the decision in the web control plane -> task unblocks to todo
  const server = await start({ port: 0, root, quiet: true });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const res = await fetch(`${base}/api/decisions/${did}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'approved');
    assert.deepEqual(body.unblocked, [{ id: tid, status: 'todo' }]);
  } finally {
    server.close();
  }

  assert.equal(cli(root, 'show', did).json.status, 'approved');
  assert.equal(cli(root, 'show', tid).json.status, 'todo');

  // Events recorded properly and reindex is idempotent (eventsAdded === 0)
  const events = fs.readFileSync(path.join(root, '.harness', 'events', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const decEvents = events.filter((e) => e.id === did);
  assert.deepEqual(decEvents.map((e) => e.type), ['decision.created', 'decision.approved']);
  assert.equal(decEvents[1].actor, 'web');
  assert.equal(cli(root, 'reindex').json.eventsAdded, 0);
  assert.equal(cli(root, 'validate').code, 0);

  // Plan unlocks slim /goal pointer (no body dump, no Harness rules block), and claim now succeeds
  assert.equal(cli(root, 'plan', tid, '--plan', '1. Implement HMAC check.\n2. Verify webhook tests.').code, 0);
  const goalRes = cli(root, 'goal', tid);
  assert.equal(goalRes.code, 0);
  assert.equal(goalRes.json.blocked, false);
  assert.equal(goalRes.json.next_step.kind, 'goal');
  assert.match(goalRes.json.prompt, new RegExp(`^/goal Complete harness task ${tid}: Auth refactor`));
  assert.match(goalRes.json.prompt, /Summary: Refactor auth middleware/);
  assert.match(goalRes.json.prompt, new RegExp(`- ${did} Verify webhook signatures`));
  assert.match(goalRes.json.prompt, new RegExp(`claim ${tid} --session <session>`));
  assert.match(goalRes.json.prompt, new RegExp(`show ${tid}`));
  assert.doesNotMatch(goalRes.json.prompt, /## Context|## Task|## Expected Output|## Plan|Harness rules:|Implement HMAC check/);
  assert.equal(cli(root, 'claim', tid, '--session', 'work-1').code, 0);

  // Skill docs stay consistent with review-only decision creation and slim /goal
  const ht = fs.readFileSync(path.join(REPO, '.agents', 'skills', 'awr-task', 'SKILL.md'), 'utf8');
  assert.doesNotMatch(ht, /--approved --human-confirmed|new-decision/);
  assert.match(ht, /propose-decision/);
  const hw = fs.readFileSync(path.join(REPO, '.agents', 'skills', 'awr-work', 'SKILL.md'), 'utf8');
  assert.match(hw, /compact pointer/i);
  assert.doesNotMatch(hw, /new-decision --approved/);
});

// ---------- PROMPT-007: decision consult gate ----------

const EVENTS = (root) => fs.readFileSync(path.join(root, '.harness', 'events', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const bodyOf = (root, id) => fs.readFileSync(fileOf(root, id), 'utf8');
// Fixture: D-0001 approved, plus D-0004 approved (extra), D-0002 review, D-0003 deprecated.
function consultWorkspace() {
  const root = workspace();
  put(root, 'decision', 'D-0004', 'extra-rule', { status: 'approved' }, '## Decision\n\nAlways write task content in English.\n');
  assert.equal(cliRaw(root, 'reindex').code, 0);
  return root;
}
const refusal = (r, { reason, related, fix = 'consult --session' }) => {
  assert.equal(r.code, 3, r.stdout + r.stderr);
  const m = r.json.error;
  assert.match(m, reason, 'states the reason');
  assert.match(m, /Related decisions: /, 'lists related decisions');
  assert.match(m, related, 'names the decision(s)');
  assert.match(m, /Fix: /, 'tells how to fix');
  assert.ok(m.includes(fix), `fix mentions ${fix}`);
};

test('PROMPT-007: new-task, plan and claim are refused without a declaration, with reason, related decisions and a fix', () => {
  const root = consultWorkspace();
  refusal(cliRaw(root, 'new-task', '--title', 'X', '--summary', 'y', '--session', 'a1'), { reason: /has not declared which approved decisions/, related: /D-0001 \(approved choice\)/ });
  refusal(cliRaw(root, 'new-task', '--title', 'X', '--summary', 'y'), { reason: /no session identity/, related: /D-0001/ });
  assert.ok(!fs.existsSync(path.join(root, 'tasks', 'T-0007')), 'nothing was created');

  refusal(cliRaw(root, 'plan', 'T-0004', '--plan', '1. Do it carefully.', '--session', 'a1'), { reason: /cannot write a plan for T-0004/, related: /D-0001/, fix: '--task T-0004' });
  refusal(cliRaw(root, 'plan', 'T-0004', '--plan', '1. Do it carefully.'), { reason: /no session identity/, related: /D-0001/ });
  refusal(cliRaw(root, 'claim', 'T-0004', '--session', 'a1'), { reason: /cannot claim T-0004/, related: /D-0001/, fix: '--task T-0004' });
  assert.equal(cliRaw(root, 'claim', 'T-0004').code, 2, 'claim still needs --session');

  // After a real declaration each step passes
  assert.equal(cliRaw(root, 'consult', '--session', 'a1', '--decisions', 'D-0001').code, 0);
  assert.equal(cliRaw(root, 'new-task', '--title', 'X', '--summary', 'y', '--session', 'a1').code, 0);
  assert.equal(cliRaw(root, 'plan', 'T-0004', '--plan', '1. Do it right.', '--session', 'a1').code, 0);
  assert.equal(cliRaw(root, 'claim', 'T-0004', '--session', 'a1').code, 0);
});

test('PROMPT-007: a workspace with no decisions works as before, and propose-decision is never gated', () => {
  const root = emptyWorkspace();
  let r = cliRaw(root, 'new-task', '--title', 'Plain', '--summary', 'no decisions exist', '--body', THREE_BODY);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const id = r.json.id;
  assert.equal(cliRaw(root, 'plan', id, '--plan', '1. Run the checks.').code, 0);
  assert.equal(cliRaw(root, 'claim', id, '--session', 'plain').code, 0);
  assert.equal(cliRaw(root, 'append', id, '--evidence', 'Ran the checks: all green today.', '--session', 'plain').code, 0);
  r = cliRaw(root, 'complete', id, '--session', 'plain');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.doesNotMatch(bodyOf(root, id), /Decisions Applied|Decisions applied/, 'no section when there was nothing to declare');
  assert.equal(cliRaw(root, 'validate').code, 0);

  // `--none` needs no reason when there is nothing to choose
  assert.equal(cliRaw(root, 'consult', '--session', 'plain', '--none').code, 0);

  // Escalation never needs a declaration (requirement 8)
  const w = consultWorkspace();
  const pd = cliRaw(w, 'propose-decision', '--task', 'T-0004', '--title', 'Missing rule', '--summary', 'No decision covers this', '--session', 'undeclared');
  assert.equal(pd.code, 0, pd.stdout + pd.stderr);
});

test('PROMPT-007: consult returns the full decision text; decisions must be approved; --none needs a real reason', () => {
  const root = consultWorkspace();
  const r = cliRaw(root, 'consult', '--session', 'c1', '--decisions', 'D-0004');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.json.declared[0].content, /Always write task content in English\./);
  assert.deepEqual(r.json.not_chosen.map((d) => d.id), ['D-0001']);
  const text = spawnSync(process.execPath, [CLI, 'consult', '--session', 'c1', '--decisions', 'D-0004'], { env: { ...process.env, HARNESS_ROOT: root }, encoding: 'utf8' });
  assert.match(text.stdout, /----- D-0004 -----[\s\S]*Always write task content in English\./);
  assert.match(text.stdout, /does not replace following/);

  refusal(cliRaw(root, 'consult', '--session', 'c1', '--decisions', 'D-0002'), { reason: /D-0002 is review/, related: /D-0002/, fix: 'Fix: ' });
  refusal(cliRaw(root, 'consult', '--session', 'c1', '--decisions', 'D-0003'), { reason: /D-0003 is deprecated/, related: /D-0003/, fix: 'Fix: ' });
  assert.equal(cliRaw(root, 'consult', '--session', 'c1', '--decisions', 'D-9999').code, 4);
  assert.equal(cliRaw(root, 'consult', '--decisions', 'D-0001').code, 2, 'a declaration needs a session identity');
  assert.equal(cliRaw(root, 'consult', '--session', 'c1').code, 2, 'must choose something');
  assert.equal(cliRaw(root, 'consult', '--session', 'c1', '--none', '--decisions', 'D-0001').code, 2);
  refusal(cliRaw(root, 'consult', '--session', 'c1', '--none'), { reason: /needs a real reason/, related: /D-0001/ });
  refusal(cliRaw(root, 'consult', '--session', 'c1', '--none', '--reason', 'n/a'), { reason: /needs a real reason/, related: /D-0004/ });
  const ok = cliRaw(root, 'consult', '--session', 'c1', '--none', '--reason', 'Only touches generated wiki files, no rule applies');
  assert.equal(ok.code, 0, ok.stdout + ok.stderr);
  assert.equal(ok.json.none, true);
});

test('PROMPT-007: a declaration that omits a decision attached to the task is refused, at consult and at the gate', () => {
  const root = consultWorkspace();
  const id = cli(root, 'new-task', '--title', 'Attached', '--summary', 'Has D-0004 attached', '--body', THREE_BODY, '--depends-on', 'D-0004', '--session', 'h1').json.id;
  refusal(cliRaw(root, 'consult', '--session', 'a1', '--task', id, '--decisions', 'D-0001'), { reason: /omits decision\(s\) a human attached to T-\d+: D-0004/, related: /D-0004 \(extra rule\)/, fix: '--decisions D-0001,D-0004' });
  refusal(cliRaw(root, 'consult', '--session', 'a1', '--task', id, '--none', '--reason', 'I think nothing applies to this task'), { reason: /attached to it/, related: /D-0004/, fix: `--task ${id}` });
  // A session-level declaration that skipped it does not pass the task gates either
  assert.equal(cliRaw(root, 'consult', '--session', 'a2', '--decisions', 'D-0001').code, 0);
  refusal(cliRaw(root, 'plan', id, '--plan', '1. Do it carefully.', '--session', 'a2'), { reason: /omits decision\(s\) a human attached to/, related: /D-0004/, fix: `--task ${id}` });
  refusal(cliRaw(root, 'claim', id, '--session', 'a2'), { reason: /omits decision\(s\) a human attached to/, related: /D-0004/ });
  // Review/deprecated links are not binding and never required
  const t5 = cli(root, 'new-task', '--title', 'Links review', '--summary', 'x', '--links', 'D-0002,D-0003', '--session', 'h1').json.id;
  assert.equal(cliRaw(root, 'consult', '--session', 'a3', '--task', t5, '--decisions', 'D-0001').code, 0);
  // Including the attached decision passes
  assert.equal(cliRaw(root, 'consult', '--session', 'a2', '--task', id, '--decisions', 'D-0001,D-0004').code, 0);
  assert.equal(cliRaw(root, 'plan', id, '--plan', '1. Do it carefully.', '--session', 'a2').code, 0);
});

test('PROMPT-007: a declaration belongs to its session; the planner declaration does not let the executor pass', () => {
  const root = consultWorkspace();
  const id = cli(root, 'new-task', '--title', 'Handoff', '--summary', 'plan then execute', '--body', THREE_BODY, '--session', 'h1').json.id;
  assert.equal(cliRaw(root, 'consult', '--session', 'planner', '--task', id, '--decisions', 'D-0001').code, 0);
  assert.equal(cliRaw(root, 'plan', id, '--plan', '1. Run the checks.', '--session', 'planner').code, 0);
  refusal(cliRaw(root, 'claim', id, '--session', 'worker'), { reason: /session "worker" has not declared/, related: /D-0001/, fix: `--session worker --task ${id}` });
  refusal(cliRaw(root, 'plan', id, '--plan', '1. Changed the plan.', '--session', 'planner2'), { reason: /session "planner2" has not declared/, related: /D-0001/ });
  assert.equal(cliRaw(root, 'consult', '--session', 'worker', '--task', id, '--decisions', 'D-0001').code, 0);
  assert.equal(cliRaw(root, 'claim', id, '--session', 'worker').code, 0);
  // someone else's session-level declaration cannot create a task
  refusal(cliRaw(root, 'new-task', '--title', 'Borrowed', '--summary', 'x', '--session', 'thief'), { reason: /has not declared/, related: /D-0001/ });
  // and a task-scoped declaration for another task does not cover this one
  const other = cli(root, 'new-task', '--title', 'Other', '--summary', 'x', '--session', 'h1').json.id;
  assert.equal(cliRaw(root, 'consult', '--session', 'solo', '--task', other, '--decisions', 'D-0001').code, 0);
  refusal(cliRaw(root, 'claim', 'T-0004', '--session', 'solo'), { reason: /cannot claim T-0004/, related: /D-0001/ });
});

function claimedWithDecisions(root, session = 'w1', decisions = 'D-0001,D-0004') {
  const id = cli(root, 'new-task', '--title', 'Running', '--summary', 'in flight', '--body', THREE_BODY, '--session', 'h1').json.id;
  assert.equal(cliRaw(root, 'consult', '--session', session, '--task', id, '--decisions', decisions).code, 0);
  assert.equal(cliRaw(root, 'plan', id, '--plan', '1. Run the checks.', '--session', session).code, 0);
  assert.equal(cliRaw(root, 'claim', id, '--session', session).code, 0);
  assert.equal(cliRaw(root, 'append', id, '--evidence', 'Ran the checks: everything passed today.', '--session', session).code, 0);
  return id;
}

test('PROMPT-007: edits that only change whitespace are not changes; real edits only warn until complete', () => {
  const root = consultWorkspace();
  const id = claimedWithDecisions(root);
  const f = fileOf(root, 'D-0004');
  // whitespace only: extra blank lines, doubled spaces, CRLF, trailing spaces
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('Always write', 'Always   write').replace(/\n/g, '\r\n') + '\r\n\r\n   \r\n');
  let ap = cliRaw(root, 'append', id, '--unplanned', 'Nothing unexpected, whitespace check.', '--session', 'w1');
  assert.equal(ap.code, 0, ap.stdout + ap.stderr);
  assert.equal(ap.json.warnings, undefined, 'whitespace-only change is not a change');
  assert.deepEqual(cliRaw(root, 'boot', '--session', 'w1').json.decision_warnings, []);

  // real edit: work continues with a warning, completion is blocked
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8') + '\nAlso write comments in English.\n');
  ap = cliRaw(root, 'append', id, '--unplanned', 'Second note while editing happened.', '--session', 'w1');
  assert.equal(ap.code, 0, 'work is not blocked');
  assert.match(ap.json.warnings.join('\n'), /edited after you declared them: D-0004/);
  assert.match(ap.json.warnings.join('\n'), /Fix before complete: node \.harness\/bin\/harness\.mjs consult --session w1 --task T-\d+ --decisions D-0001,D-0004/);
  const b = cliRaw(root, 'boot', '--session', 'w1').json;
  assert.equal(b.decision_warnings[0].id, id);
  assert.equal(b.decision_warnings[0].status, 'stale');
  assert.equal(cliRaw(root, 'claim', id, '--session', 'w1').json.resumed, true, 'resume still works');
  refusal(cliRaw(root, 'complete', id, '--session', 'w1'), { reason: /edited after you declared them: D-0004/, related: /D-0004 \(extra rule\)/, fix: `--task ${id} --decisions D-0001,D-0004` });
  assert.equal(cliRaw(root, 'show', id).json.status, 'in_progress');

  assert.equal(cliRaw(root, 'consult', '--session', 'w1', '--task', id, '--decisions', 'D-0001,D-0004').code, 0);
  assert.equal(cliRaw(root, 'complete', id, '--session', 'w1').code, 0);
});

test('PROMPT-007: removing a chosen decision or approving a new one blocks complete only, and re-consulting clears it', async () => {
  const root = consultWorkspace();
  const a = claimedWithDecisions(root, 'w1');
  const b = claimedWithDecisions(root, 'w2', 'D-0001');
  // a human removes D-0004 (file gone)
  fs.unlinkSync(fileOf(root, 'D-0004'));
  refusal(cliRaw(root, 'complete', a, '--session', 'w1'), { reason: /removed or are no longer approved: D-0004 \(missing\)/, related: /D-0004/ });
  assert.equal(cliRaw(root, 'append', a, '--unplanned', 'Still working after the removal.', '--session', 'w1').code, 0);
  // the other session never chose D-0004: not affected
  assert.equal(cliRaw(root, 'complete', b, '--session', 'w2').code, 0);
  assert.equal(cliRaw(root, 'consult', '--session', 'w1', '--task', a, '--decisions', 'D-0004').code, 4, 'a removed decision cannot be declared');
  assert.equal(cliRaw(root, 'consult', '--session', 'w1', '--task', a, '--decisions', 'D-0001').code, 0);
  assert.equal(cliRaw(root, 'complete', a, '--session', 'w1').code, 0);

  // a new decision approved while two tasks run: only completion is blocked, not the work
  const root2 = consultWorkspace();
  const t1 = claimedWithDecisions(root2, 'x1');
  const t2 = claimedWithDecisions(root2, 'x2');
  const { start } = await import('../server.mjs');
  const dec = cliRaw(root2, 'propose-decision', '--task', 'T-0005', '--title', 'New rule', '--summary', 'Added later', '--session', 'x3').json.decision;
  const server = await start({ port: 0, root: root2, quiet: true });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/decisions/${dec}/approve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 200);
  } finally { server.close(); }
  for (const [id, s] of [[t1, 'x1'], [t2, 'x2']]) {
    const ap = cliRaw(root2, 'append', id, '--unplanned', 'Work continues after the new decision.', '--session', s);
    assert.equal(ap.code, 0);
    assert.match(ap.json.warnings.join('\n'), new RegExp(`approved after you declared: ${dec}`));
    refusal(cliRaw(root2, 'complete', id, '--session', s), { reason: new RegExp(`approved after you declared: ${dec}`), related: new RegExp(dec) });
  }
  assert.equal(cliRaw(root2, 'consult', '--session', 'x1', '--task', t1, '--decisions', 'D-0001,D-0004').code, 0);
  assert.equal(cliRaw(root2, 'complete', t1, '--session', 'x1').code, 0, 'one session re-declared; it can finish');
  refusal(cliRaw(root2, 'complete', t2, '--session', 'x2'), { reason: /approved after you declared/, related: new RegExp(dec) });
  assert.equal(cliRaw(root2, 'consult', '--session', 'x2', '--task', t2, '--decisions', `D-0001,D-0004,${dec}`).code, 0);
  assert.equal(cliRaw(root2, 'complete', t2, '--session', 'x2').code, 0);
});

test('PROMPT-007: the reviewer sees the decisions applied in the task file, the plan, and the events', () => {
  const root = consultWorkspace();
  const id = claimedWithDecisions(root, 'w1', 'D-0001,D-0004');
  assert.match(bodyOf(root, id), /## Plan\n\nDecisions applied:\n- D-0001 approved choice\n- D-0004 extra rule\n\n1\. Run the checks\./);
  assert.equal(cliRaw(root, 'complete', id, '--session', 'w1').code, 0);
  assert.match(bodyOf(root, id), /## Decisions Applied\n\nDeclared by session `w1` at [^\n]+\n\n- D-0001 approved choice\n- D-0004 extra rule\n\n## Evidence/);
  assert.equal(cliRaw(root, 'validate').code, 0);
  const ev = EVENTS(root).find((e) => e.type === 'task.completed' && e.id === id);
  assert.deepEqual(ev.data.decisions_applied.decisions, ['D-0001', 'D-0004']);
  assert.match(fs.readFileSync(path.join(root, '.harness', 'wiki', 'log.md'), 'utf8'), /decisions\.consulted/);
  assert.equal(cliRaw(root, 'reindex').json.eventsAdded, 0);

  // "none" with a reason is shown too
  const id2 = cli(root, 'new-task', '--title', 'None applies', '--summary', 'x', '--body', THREE_BODY, '--session', 'h1').json.id;
  assert.equal(cliRaw(root, 'consult', '--session', 'w9', '--task', id2, '--none', '--reason', 'Pure refactor of a test helper, no rule applies').code, 0);
  assert.equal(cliRaw(root, 'plan', id2, '--plan', '1. Move the helper.', '--session', 'w9').code, 0);
  assert.match(bodyOf(root, id2), /## Plan\n\nDecisions applied: none\. Pure refactor of a test helper, no rule applies\n\n1\. Move the helper\./);
  assert.equal(cliRaw(root, 'claim', id2, '--session', 'w9').code, 0);
  assert.equal(cliRaw(root, 'append', id2, '--evidence', 'Moved the helper; tests pass today.', '--session', 'w9').code, 0);
  assert.equal(cliRaw(root, 'complete', id2, '--session', 'w9').code, 0);
  assert.match(bodyOf(root, id2), /## Decisions Applied\n\nDeclared by session `w9` at [^\n]+\n\nNone\. Pure refactor of a test helper, no rule applies\n\n## Evidence/);

  // re-planning with the header copied from `show` does not stack headers
  const id3 = cli(root, 'new-task', '--title', 'Replan', '--summary', 'x', '--body', THREE_BODY, '--session', 'h1').json.id;
  assert.equal(cliRaw(root, 'consult', '--session', 'w8', '--task', id3, '--decisions', 'D-0001').code, 0);
  assert.equal(cliRaw(root, 'plan', id3, '--plan', '1. First draft step.', '--session', 'w8').code, 0);
  assert.equal(cliRaw(root, 'plan', id3, '--plan', 'Decisions applied:\n- D-0001 approved choice\n\n1. Second draft step.', '--session', 'w8').code, 0);
  assert.equal((bodyOf(root, id3).match(/Decisions applied:/g) || []).length, 1);
  // a plan that is only the header is still an empty plan
  assert.equal(cliRaw(root, 'plan', id3, '--plan', 'Decisions applied:\n- D-0001 approved choice', '--session', 'w8').code, 2);
});

test('PROMPT-007: daily runs record the decisions applied in the dated run file', () => {
  const root = consultWorkspace();
  const id = cli(root, 'new-task', '--title', 'Daily check', '--summary', 'daily', '--cadence', 'daily', '--body', THREE_BODY, '--session', 'h1').json.id;
  assert.equal(cliRaw(root, 'consult', '--session', 'd1', '--task', id, '--decisions', 'D-0001').code, 0);
  assert.equal(cliRaw(root, 'claim', id, '--session', 'd1').code, 0);
  assert.equal(cliRaw(root, 'append', id, '--evidence', 'Checked the logs: zero errors today.', '--session', 'd1').code, 0);
  const r = cliRaw(root, 'complete', id, '--session', 'd1');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const run = fs.readdirSync(path.join(root, 'tasks', id, 'runs'))[0];
  assert.match(fs.readFileSync(path.join(root, 'tasks', id, 'runs', run), 'utf8'), /## Decisions Applied\n\nDeclared by session `d1`[^\n]*\n\n- D-0001 approved choice/);
  assert.deepEqual(r.json.decisions_applied, ['D-0001']);
  assert.equal(cliRaw(root, 'validate').code, 0);
});

test('PROMPT-007: tasks already in progress at rollout are guided to declare, not broken', () => {
  const root = consultWorkspace();
  const id = claimedWithDecisions(root, 'old');
  // simulate a task claimed before the feature existed: no declaration on record
  const evFile = path.join(root, '.harness', 'events', 'events.jsonl');
  fs.writeFileSync(evFile, fs.readFileSync(evFile, 'utf8').split('\n').filter((l) => !l.includes('decisions.consulted')).join('\n'));
  assert.equal(cliRaw(root, 'validate').code, 0, 'validate still passes');
  const b = cliRaw(root, 'boot', '--session', 'old');
  assert.equal(b.code, 0);
  assert.equal(b.json.decision_warnings[0].status, 'missing');
  assert.match(b.json.decision_warnings[0].fix, new RegExp(`consult --session old --task ${id}`));
  const text = spawnSync(process.execPath, [CLI, 'boot', '--session', 'old'], { env: { ...process.env, HARNESS_ROOT: root }, encoding: 'utf8' }).stdout;
  assert.match(text, /warning: T-\d+: .*has not declared/);
  const resumed = cliRaw(root, 'claim', id, '--session', 'old');
  assert.equal(resumed.code, 0);
  assert.match(resumed.json.warnings.join('\n'), /has not declared/);
  assert.equal(cliRaw(root, 'append', id, '--unplanned', 'Found while resuming the old task.', '--session', 'old').code, 0);
  refusal(cliRaw(root, 'complete', id, '--session', 'old'), { reason: /session "old" has not declared/, related: /D-0001/, fix: `--session old --task ${id}` });
  assert.equal(cliRaw(root, 'consult', '--session', 'old', '--task', id, '--decisions', 'D-0001').code, 0);
  assert.equal(cliRaw(root, 'complete', id, '--session', 'old').code, 0);
});

test('PROMPT-007: boot lists attached decisions and the consult step, goal names it, and master-prompts stay untouched', () => {
  const root = consultWorkspace();
  const before = hashDir(path.join(root, '.harness', 'master-prompts'));
  const id = cli(root, 'new-task', '--title', 'Attached', '--summary', 'x', '--body', THREE_BODY, '--depends-on', 'D-0004', '--session', 'h1').json.id;
  const b = cliRaw(root, 'boot', '--session', 'b1').json;
  assert.equal(b.consult.required, true);
  assert.deepEqual(b.ready_tasks.find((t) => t.id === id).attached_decisions, ['D-0004']);
  assert.equal(b.next.consult_required, true);
  assert.equal(cliRaw(root, 'consult', '--session', 'b1', '--task', id, '--decisions', 'D-0004').code, 0);
  assert.equal(cliRaw(root, 'plan', id, '--plan', '1. Run the checks.', '--session', 'b1').code, 0);
  const g = cliRaw(root, 'goal', id).json.prompt;
  assert.match(g, new RegExp(`consult --session <session> --task ${id} --decisions <D-ids>`));
  assert.match(g, /include D-0004/);
  assert.match(g, /boot[\s\S]*consult[\s\S]*claim/, 'goal lists boot, consult, claim in the order the harness checks');
  assert.match(cliRaw(root, 'help').json.help, /consult --session S/);
  assert.equal(hashDir(path.join(root, '.harness', 'master-prompts')), before);
});

test('PROMPT-007: every awr skill states the rule in its role boundary and starts with "Consult approved decisions"', () => {
  const skills = fs.readdirSync(path.join(REPO, '.agents', 'skills')).filter((n) => n.startsWith('awr-'));
  assert.equal(skills.length, 5);
  for (const name of skills) {
    const md = fs.readFileSync(path.join(REPO, '.agents', 'skills', name, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
    const rb = md.match(/## Role boundary\n([\s\S]*?)(?=\n## )/);
    assert.ok(rb, `${name}: has a Role boundary section`);
    assert.match(rb[1], /follow the relevant approved decisions/i, `${name}: must follow decisions`);
    assert.match(rb[1], /does not replace following/i, `${name}: declaring is not following`);
    assert.match(rb[1], /propose-decision/, `${name}: missing rule -> propose-decision`);
    if (name === 'awr-humanizer') {
      // its numbered ### headings are pattern ids, so the workflow is the "How to work" list
      const hw = md.match(/## How to work\n\n[^\n]*\n\n(1\. \*\*Consult approved decisions\.\*\*[^\n]*)\n2\. /);
      assert.ok(hw, `${name}: first "How to work" step is Consult approved decisions`);
      assert.match(hw[1], /boot/);
      continue;
    }
    const steps = [...md.matchAll(/^### (\d+)\. (.+)$/gm)];
    assert.equal(steps[0][1], '1', `${name}: first step is 1`);
    assert.equal(steps[0][2], 'Consult approved decisions', `${name}: first step is the consult step`);
    assert.match(md.slice(md.indexOf('### 1. Consult approved decisions')), /boot/, `${name}: step 1 starts up`);
  }
  for (const f of ['AGENTS.md', 'PROTOCOL.md']) {
    const md = fs.readFileSync(path.join(REPO, f), 'utf8');
    assert.match(md, /consult/, `${f} mentions consult`);
    assert.match(md, /Consult approved decisions/i, `${f} names the step`);
  }
  const proto = fs.readFileSync(path.join(REPO, 'PROTOCOL.md'), 'utf8');
  assert.match(proto, /decisions\.consulted/);
  assert.match(proto, /Decisions Applied/);
});

test('PROMPT-007: a decision proposed mid-work and approved by a human becomes attached, so complete needs a new declaration', async () => {
  const root = consultWorkspace();
  const id = claimedWithDecisions(root, 'w1');
  const pd = cliRaw(root, 'propose-decision', '--task', id, '--title', 'Escalated rule', '--summary', 'The work needed a rule', '--session', 'w1');
  assert.equal(pd.code, 0, pd.stdout + pd.stderr);
  const dec = pd.json.decision;
  const { start } = await import('../server.mjs');
  const server = await start({ port: 0, root, quiet: true });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/decisions/${dec}/approve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 200);
  } finally { server.close(); }
  assert.equal(cliRaw(root, 'show', id).json.status, 'in_progress');
  refusal(cliRaw(root, 'complete', id, '--session', 'w1'), { reason: new RegExp(`omits decision\\(s\\) a human attached to ${id}: ${dec}`), related: new RegExp(dec) });
  assert.match(cliRaw(root, 'complete', id, '--session', 'w1').json.error, new RegExp(`approved after you declared: ${dec}`));
  refusal(cliRaw(root, 'consult', '--session', 'w1', '--task', id, '--decisions', 'D-0001,D-0004'), { reason: /omits decision\(s\)/, related: new RegExp(dec), fix: `D-0001,D-0004,${dec}` });
  assert.equal(cliRaw(root, 'consult', '--session', 'w1', '--task', id, '--decisions', `D-0001,D-0004,${dec}`).code, 0);
  assert.equal(cliRaw(root, 'complete', id, '--session', 'w1').code, 0);
  assert.match(bodyOf(root, id), new RegExp(`## Decisions Applied[\\s\\S]*- ${dec} Escalated rule`));
});

test('PROMPT-007: every consult refusal states reason, related decisions and a fix', () => {
  const root = consultWorkspace();
  const done = 'T-0001';
  refusal(cliRaw(root, 'consult', '--session', 's1', '--task', done, '--decisions', 'D-0001'), { reason: /already done/, related: /D-0001|none/, fix: 'Fix: ' });
  const id = claimedWithDecisions(root, 'holder');
  refusal(cliRaw(root, 'consult', '--session', 'intruder', '--task', id, '--decisions', 'D-0001'), { reason: /held by session "holder"/, related: /none/, fix: 'holder' });
  const noSession = cliRaw(root, 'consult', '--decisions', 'D-0001');
  assert.equal(noSession.code, 2);
  assert.match(noSession.json.error, /session without an identity[\s\S]*Related decisions: [\s\S]*D-0001[\s\S]*Fix: /);
  const nothing = cliRaw(root, 'consult', '--session', 's1');
  assert.equal(nothing.code, 2);
  assert.match(nothing.json.error, /Related decisions: [\s\S]*Fix: /);
});

test('PROMPT-007: the goal handoff and awaiting-plan cues name the consult step before plan', () => {
  const root = consultWorkspace();
  const id = cli(root, 'new-task', '--title', 'Needs plan', '--summary', 'x', '--body', THREE_BODY, '--session', 'h1').json.id;
  const g = cliRaw(root, 'goal', id).json;
  assert.match(g.prompt, /consult --session <session> --task T-\d+ --decisions <D-ids>[\s\S]*plan T-\d+ --plan-file/);
  assert.match(g.next_step.cue, /consult --session <session> --task T-\d+ --decisions <D-ids>[\s\S]*plan T-\d+ --plan-file/);
  const help = cliRaw(root, 'help').json.help;
  assert.match(help, /complete <T-ID> --session S/);
  assert.match(help, /needs a consult declaration/);
});

function cliStdin(root, input, ...args) {
  const r = spawnSync(process.execPath, [CLI, ...args, '--json'], {
    env: { ...process.env, HARNESS_ROOT: root, HARNESS_SESSION: '' },
    encoding: 'utf8',
    input,
  });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* not json */ }
  return { code: r.status, json, stdout: r.stdout, stderr: r.stderr };
}

test('PROMPT-008: *-file - reads UTF-8 stdin for new-task, propose-decision, plan, and append', () => {
  const root = workspace();
  assert.equal(cliRaw(root, 'consult', '--session', 's1', '--decisions', 'D-0001').code, 0);

  const taskBody = '## Context\n\n---\nUTF-8 context: café, "quotes", `ticks`.\n\n## Task\n\nExecute via stdin.\n\n## Expected Output\n\n- [ ] Stdin body saved.\n';
  const created = cliStdin(root, taskBody, 'new-task', '--title', 'Stdin task', '--summary', 'Via stdin', '--body-file', '-', '--session', 's1');
  assert.equal(created.code, 0, created.stdout + created.stderr);
  const tid = created.json.id;
  assert.match(fs.readFileSync(fileOf(root, tid), 'utf8'), /UTF-8 context: café, "quotes", `ticks`\./);

  assert.equal(cliRaw(root, 'consult', '--session', 's1', '--task', tid, '--decisions', 'D-0001').code, 0);
  const planText = '---\n1. First step with `backticks`.\n2. Second step — verify UTF-8.\n';
  const planned = cliStdin(root, planText, 'plan', tid, '--plan-file', '-', '--session', 's1');
  assert.equal(planned.code, 0, planned.stdout + planned.stderr);
  assert.match(bodyOf(root, tid), /## Plan[\s\S]*2\. Second step — verify UTF-8\./);

  assert.equal(cliRaw(root, 'claim', tid, '--session', 's1').code, 0);

  const unplannedText = '---\nFound extra edge case with "quotes".\n';
  const unp = cliStdin(root, unplannedText, 'append', tid, '--unplanned-file', '-', '--session', 's1');
  assert.equal(unp.code, 0, unp.stdout + unp.stderr);
  assert.match(bodyOf(root, tid), /## Unplanned Work[\s\S]*Found extra edge case with "quotes"\./);

  const emptyEv = cliStdin(root, '   \n', 'append', tid, '--evidence-file', '-', '--session', 's1');
  assert.equal(emptyEv.code, 2);

  const evText = '---\nRan `node --test` -> 51 passed.\n';
  const ev = cliStdin(root, evText, 'append', tid, '--evidence-file', '-', '--session', 's1');
  assert.equal(ev.code, 0, ev.stdout + ev.stderr);
  assert.match(bodyOf(root, tid), /## Evidence[\s\S]*Ran `node --test` -> 51 passed\./);

  const decBody = '---\nOption A: use stdin.\nOption B: use scratch file.\n';
  const dec = cliStdin(root, decBody, 'propose-decision', '--task', tid, '--title', 'Stdin decision', '--summary', 'Pick input mode', '--body-file', '-', '--session', 's1');
  assert.equal(dec.code, 0, dec.stdout + dec.stderr);
  assert.match(fs.readFileSync(fileOf(root, dec.json.decision), 'utf8'), /Option A: use stdin\./);
});

test('PROMPT-008: inline flags accept values starting with --', () => {
  const root = workspace();
  const c = cliRaw(root, 'consult', '--session', 's2', '--none', '--reason', '--not applicable here');
  assert.equal(c.code, 0, c.stdout + c.stderr);
  assert.equal(c.json.reason, '--not applicable here');

  const created = cliRaw(root, 'new-task', '--title', '--dashed title', '--summary', '---', '--body', '---\n## Context\n\nDash context.\n\n## Task\n\nDash task.\n\n## Expected Output\n\n- [ ] Dash output.\n', '--session', 's2');
  assert.equal(created.code, 0, created.stdout + created.stderr);
  const tid = created.json.id;
  const shown = cliRaw(root, 'show', tid).json;
  assert.equal(shown.title, '--dashed title');
  assert.equal(shown.summary, '---');

  assert.equal(cliRaw(root, 'consult', '--session', 's2', '--task', tid, '--decisions', 'D-0001').code, 0);
  const planned = cliRaw(root, 'plan', tid, '--plan', '--step 1\n--step 2', '--session', 's2');
  assert.equal(planned.code, 0, planned.stdout + planned.stderr);
  assert.match(bodyOf(root, tid), /## Plan[\s\S]*--step 1[\s\S]*--step 2/);

  assert.equal(cliRaw(root, 'claim', tid, '--session', 's2').code, 0);
  const appended = cliRaw(root, 'append', tid, '--evidence', '---\n## Result\n- verified', '--session', 's2');
  assert.equal(appended.code, 0, appended.stdout + appended.stderr);
  assert.match(bodyOf(root, tid), /## Evidence[\s\S]*---[\s\S]*## Result/);

  // Trailing value flag without a value still fails with usage error (exit 2).
  const missingVal = spawnSync(process.execPath, [CLI, 'append', tid, '--evidence'], {
    env: { ...process.env, HARNESS_ROOT: root, HARNESS_SESSION: '' },
    encoding: 'utf8',
  });
  assert.equal(missingVal.status, 2);
});

// ---------- PROMPT-009: advisory lessons (cross-task experience library) ----------

async function withServer(root, fn) {
  const server = createServer({ root });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (url, body = {}) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try { return await fn({ base, post }); } finally { server.close(); }
}

// T-0004 planned and claimed by session "p9", labelled so lessons inherit its labels.
function labelledRunningTask(root, title = 'Lesson source', labels = ['--task-type', 'research', '--project', 'alpha']) {
  const created = cli(root, 'new-task', '--title', title, '--summary', 'Source of lessons', '--session', 'p9', ...labels);
  assert.equal(created.code, 0, created.stdout + created.stderr);
  const id = created.json.id;
  assert.equal(cli(root, 'plan', id, '--plan', '1. Do the work.', '--session', 'p9').code, 0);
  assert.equal(cli(root, 'claim', id, '--session', 'p9').code, 0);
  return id;
}

test('PROMPT-009: new-task takes slug labels, boot lists the vocabulary, bad labels are refused', () => {
  const root = workspace();
  const bad = cli(root, 'new-task', '--title', 'Bad label', '--summary', 's', '--task-type', 'Not A Slug', '--session', 'p9');
  assert.equal(bad.code, 2, bad.stdout + bad.stderr);
  const id = labelledRunningTask(root);
  const shown = cli(root, 'show', id).json;
  assert.equal(shown.task_type, 'research');
  assert.equal(shown.project, 'alpha');
  const boot = cli(root, 'boot', '--session', 'p9').json;
  assert.deepEqual(boot.lessons.labels_in_use, { task_types: ['research'], projects: ['alpha'] });
  assert.equal(boot.lessons.approved, 0);
  // unlabelled legacy tasks stay valid (I21)
  assert.equal(cli(root, 'validate').code, 0);
  assert.equal(cli(root, 'show', 'T-0004').json.task_type, undefined);
});

test('PROMPT-009: propose-lesson starts in review, never blocks the task, and the CLI cannot approve', () => {
  const root = workspace();
  const id = labelledRunningTask(root);
  // todo and unlabelled sources are refused with a fix
  assert.equal(cli(root, 'propose-lesson', '--task', 'T-0005', '--title', 'x', '--summary', 'y', '--session', 'p9').code, 3);
  const unlabelled = cli(root, 'propose-lesson', '--task', 'T-0001', '--title', 'x', '--summary', 'y', '--session', 'p9');
  assert.equal(unlabelled.code, 2);
  assert.match(unlabelled.json.error, /--task-type <slug>/);
  // an agent cannot create an approved lesson
  const forced = cliRaw(root, 'propose-lesson', '--task', id, '--title', 'x', '--summary', 'y', '--approved', '--session', 'p9');
  assert.equal(forced.code, 3);
  assert.match(forced.json.error, /always start in review/);

  const r = cliRaw(root, 'propose-lesson', '--task', id, '--title', 'Check the lockfile first', '--summary', 'Stale lockfiles broke the build', '--body', 'Run the lockfile check before the build.', '--session', 'p9');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const lid = r.json.lesson;
  assert.match(lid, /^L-\d{4}$/);
  const lesson = cliRaw(root, 'show', lid).json;
  assert.deepEqual([lesson.status, lesson.type, lesson.task_type, lesson.project, lesson.source_task, lesson.depends_on], ['review', 'lesson', 'research', 'alpha', id, undefined]);
  assert.ok(fs.existsSync(path.join(root, 'lessons')) && fileOf(root, lid).includes(`${path.sep}lessons${path.sep}`));
  // the source task is untouched and not blocked
  const t = cliRaw(root, 'show', id).json;
  assert.equal(t.status, 'in_progress');
  assert.ok(!(t.depends_on || []).includes(lid));
  assert.equal(cliRaw(root, 'validate').code, 0);
  // a review lesson is not knowledge: retrieval hides it and boot lists it as awaiting review
  assert.equal(cliRaw(root, 'lessons', '--task', id).json.lessons.length, 0);
  assert.deepEqual(cliRaw(root, 'boot', '--session', 'p9').json.lessons.awaiting_review, [lid]);
  // no CLI path to approve or retire
  for (const cmd of ['approve', 'deprecate']) {
    const x = cliRaw(root, cmd, lid);
    assert.equal(x.code, 3, cmd);
    assert.equal(cliRaw(root, 'show', lid).json.status, 'review');
  }
  // event recorded
  const events = fs.readFileSync(path.join(root, '.harness', 'events', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(events.some((e) => e.type === 'lesson.created' && e.id === lid));
});

test('PROMPT-009: a human approves, retires and promotes lessons on the web; retrieval and use-lessons follow', async () => {
  const root = workspace();
  const id = labelledRunningTask(root);
  const propose = (title, labels = []) => cliRaw(root, 'propose-lesson', '--task', id, '--title', title, '--summary', `${title} summary`, '--body', `${title} body`, ...labels, '--session', 'p9').json.lesson;
  const both = propose('Both labels match');
  const projOnly = propose('Project only', ['--task-type', 'coding']);
  const typeOnly = propose('Type only', ['--project', 'beta']);
  const other = propose('Unrelated', ['--task-type', 'ops', '--project', 'beta']);
  const stale = propose('Outdated one');
  const pending = propose('Still in review');

  // use-lessons refuses a lesson that is still in review
  const early = cliRaw(root, 'use-lessons', id, '--lessons', both, '--session', 'p9');
  assert.equal(early.code, 3);
  assert.match(early.json.error, /only approved lessons/);

  await withServer(root, async ({ base, post }) => {
    assert.equal((await fetch(`${base}/api/lessons/${both}/approve`, { method: 'POST' })).status, 415);
    for (const l of [both, projOnly, typeOnly, other]) assert.equal((await post(`/api/lessons/${l}/approve`)).status, 200);
    assert.equal((await post(`/api/lessons/${both}/approve`)).status, 409, 'only review lessons can be approved');
    assert.equal((await post(`/api/lessons/${other}/deprecate`)).status, 200, 'an approved lesson that went stale can be marked outdated');
    assert.equal((await post(`/api/lessons/${other}/deprecate`)).status, 409, 'an outdated lesson cannot be outdated again');
    assert.equal((await post(`/api/lessons/${other}/approve`)).status, 409, 'an outdated lesson cannot be approved back');
    assert.equal((await post(`/api/lessons/${stale}/deprecate`)).status, 200);
    assert.equal((await post(`/api/lessons/${stale}/promote`)).status, 409, 'only approved lessons can be promoted');
    assert.equal((await post(`/api/lessons/${pending}/promote`)).status, 409);

    const state = await (await fetch(`${base}/api/state`)).json();
    assert.equal(state.lessons.length, 6);
    const item = await (await fetch(`${base}/api/item/${both}`)).json();
    assert.deepEqual([item.type, item.task_type, item.project], ['lesson', 'research', 'alpha']);
    assert.match(await (await fetch(`${base}/app.js`)).text(), /Mark outdated/);
    assert.match(await (await fetch(`${base}/`)).text(), /href="#\/lessons"/);

    // promote: approved lesson -> decision in review, linked to the lesson only, blocks nothing
    const promoted = await (await post(`/api/lessons/${projOnly}/promote`)).json();
    assert.equal(promoted.status, 'review');
    const d = cliRaw(root, 'show', promoted.decision).json;
    assert.deepEqual([d.status, d.links, d.depends_on], ['review', [projOnly], []]);
    assert.match(d.body, /Project only body/);
    assert.deepEqual(cliRaw(root, 'show', projOnly).json.promoted_to, [promoted.decision]);
    const src = cliRaw(root, 'show', id).json;
    assert.equal(src.status, 'in_progress');
    assert.ok(![...(src.links || []), ...(src.depends_on || [])].includes(promoted.decision));
  });

  // ranking: both labels, then project only, then type only; unrelated, outdated and review lessons excluded
  const found = cliRaw(root, 'lessons', '--task', id).json;
  assert.deepEqual(found.lessons.map((l) => [l.id, l.match]), [[both, 'task_type+project'], [projOnly, 'project'], [typeOnly, 'task_type']]);
  assert.equal(found.total_matches, 3);
  assert.deepEqual(cliRaw(root, 'lessons', '--task', id, '--limit', '1').json.lessons.map((l) => l.id), [both]);
  assert.deepEqual(cliRaw(root, 'lessons', '--task-type', 'ops', '--project', 'beta').json.lessons.map((l) => l.id), [typeOnly]);
  assert.equal(cliRaw(root, 'lessons').code, 2, 'no labels to match');
  assert.deepEqual(cliRaw(root, 'boot', '--session', 'p9').json.in_progress[0].relevant_lessons, [both, projOnly, typeOnly]);

  // use-lessons: approved only; recorded as an advisory event that never gates the task
  assert.equal(cliRaw(root, 'use-lessons', id, '--lessons', stale, '--session', 'p9').code, 3);
  assert.equal(cliRaw(root, 'use-lessons', id, '--lessons', other, '--session', 'p9').code, 3, 'retired after approval');
  assert.equal(cliRaw(root, 'use-lessons', id, '--lessons', pending, '--session', 'p9').code, 3);
  assert.equal(cliRaw(root, 'use-lessons', id, '--lessons', both, '--session', 'someone-else').code, 3);
  const used = cliRaw(root, 'use-lessons', id, '--lessons', `${both},${typeOnly}`, '--session', 'p9');
  assert.equal(used.code, 0, used.stdout + used.stderr);
  assert.equal(cliRaw(root, 'use-lessons', id, '--none', '--session', 'p9').code, 0);
  assert.equal(cliRaw(root, 'use-lessons', id, '--session', 'p9').code, 2);
  const events = fs.readFileSync(path.join(root, '.harness', 'events', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const consulted = events.filter((e) => e.type === 'lessons.consulted' && e.id === id);
  assert.equal(consulted.length, 2);
  assert.deepEqual(consulted[0].data.lessons.map((l) => l.id), [both, typeOnly]);
  for (const t of ['lesson.created', 'lesson.approved', 'lesson.deprecated']) assert.ok(events.some((e) => e.type === t), t);
  // lessons never gate completion: evidence is enough, the review lesson does not block
  assert.equal(cliRaw(root, 'append', id, '--evidence', 'Ran `node --test`: 12 passed, 0 failed.', '--session', 'p9').code, 0);
  assert.equal(cli(root, 'complete', id, '--session', 'p9').code, 0);
  assert.equal(cliRaw(root, 'validate').code, 0);
  const m = cliRaw(root, 'metrics').json;
  assert.deepEqual(m.lessons, { review: 1, approved: 3, deprecated: 2 });
  assert.match(fs.readFileSync(path.join(root, '.harness', 'wiki', 'index.md'), 'utf8'), /## Lessons \(advisory, never binding\)[\s\S]*Both labels match/);
});

test('PROMPT-009: validate guards lessons, and a hand-added lesson file is reconciled into events', () => {
  const root = workspace();
  const lessonFile = (id, fields = {}, name = `${id}-hand-made.md`) => {
    fs.mkdirSync(path.join(root, 'lessons'), { recursive: true });
    const data = { id, type: 'lesson', title: 'Hand made', status: 'approved', summary: 'By hand', created_at: TS, updated_at: TS, tags: [], links: [], task_type: 'research', project: 'alpha', source_task: 'T-0001', ...fields };
    fs.writeFileSync(path.join(root, 'lessons', name), serialize(data, '# Hand made\n\nBy hand\n\n## Lesson\n\nText.\n'));
  };
  lessonFile('L-0001');
  const ok = cliRaw(root, 'reindex');
  assert.equal(ok.code, 0, ok.stdout + ok.stderr);
  const events = fs.readFileSync(path.join(root, '.harness', 'events', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(events.filter((e) => e.id === 'L-0001').map((e) => e.type).sort(), ['lesson.approved', 'lesson.created']);
  assert.deepEqual(cliRaw(root, 'lessons', '--task-type', 'research').json.lessons.map((l) => l.id), ['L-0001']);

  const bad = (fields, name, expect) => {
    lessonFile('L-0002', fields, name);
    const v = cliRaw(root, 'validate');
    assert.equal(v.code, 1, JSON.stringify(fields));
    assert.match(v.stdout, expect);
    fs.rmSync(path.join(root, 'lessons', name));
  };
  bad({ source_task: 'T-9999' }, 'L-0002-a.md', /source_task points to nonexistent task/);
  bad({ project: 'Not A Slug' }, 'L-0002-b.md', /project.{1,3} must be a lowercase slug/);
  bad({ depends_on: [] }, 'L-0002-c.md', /cannot define .{1,3}depends_on/);
  bad({ status: 'todo' }, 'L-0002-d.md', /status .{1,3}todo.{1,3} not one of/);
  bad({ promoted_to: ['D-9999'] }, 'L-0002-e.md', /promoted_to points to nonexistent decision/);
  bad({ type: 'decision' }, 'L-0002-f.md', /does not match folder/);
  assert.equal(cliRaw(root, 'validate').code, 0);
  // a decision cannot carry lesson fields
  put(root, 'decision', 'D-0004', 'sneaky', { project: 'alpha' });
  const v = cliRaw(root, 'validate');
  assert.equal(v.code, 1);
  assert.match(v.stdout, /decisions cannot define .{1,3}project/);
});

test('decisions are general rules: PROTOCOL defines it and every awr skill chooses and proposes by it', () => {
  const read = (...p) => fs.readFileSync(path.join(REPO, ...p), 'utf8');
  const proto = read('PROTOCOL.md');
  assert.match(proto, /### Decisions are general rules/); assert.match(proto, /<T-ID> only:/);
  assert.match(read('AGENTS.md'), /general rule, not a ruling on one task/);
  for (const name of ['awr-task', 'awr-plan', 'awr-work', 'awr-daily', 'awr-humanizer']) {
    const md = read('.agents', 'skills', name, 'SKILL.md');
    assert.match(md, /general rule for how work is done across tasks, never a ruling on one task/, name);
    if (name === 'awr-humanizer') continue;
    assert.match(md, /Choose by the rule each one states/, `${name}: choosing`);
    assert.match(md, /--title "<general rule>"/, `${name}: proposing`);
    assert.match(md, /<T-ID> only:/, `${name}: last resort`);
  }
});

// ---- Archive: a human archives a task that will not be finished ----
test('archive: human-only on the web, needs a reason, and is final for every agent command', async () => {
  const root = workspace();
  const refused = cliRaw(root, 'archive', 'T-0004', '--reason', 'not wanted any more');
  assert.equal(refused.code, 3); assert.match(refused.stdout + refused.stderr, /human-only/);
  const doneBefore = cli(root, 'metrics').json.completed.total;
  await withServer(root, async ({ post }) => {
    for (const body of [{}, { reason: '   ' }, { reason: 42 }, { reason: 'x'.repeat(501) }]) assert.equal((await post('/api/tasks/T-0004/archive', body)).status, 400);
    assert.equal(parse(fs.readFileSync(fileOf(root, 'T-0004'), 'utf8')).data.status, 'todo');
    assert.equal((await post('/api/tasks/T-0001/archive', { reason: 'too late' })).status, 409, 'done tasks stay done');
    assert.equal((await post('/api/tasks/D-0001/archive', { reason: 'wrong kind' })).status, 400);
    assert.equal((await post('/api/tasks/T-9999/archive', { reason: 'missing' })).status, 404);

    // todo, in_progress and blocked can all be archived
    const running = newClaimed(root);
    const why = 'Failed: the output\nwas "not" usable: [see notes]';
    for (const id of ['T-0004', running, 'T-0006']) assert.equal((await post(`/api/tasks/${id}/archive`, { reason: why })).status, 200, id);
    const fm = parse(fs.readFileSync(fileOf(root, running), 'utf8')).data;
    assert.equal(fm.status, 'archived'); assert.ok(fm.archived_at);
    assert.equal(fm.archived_reason, 'Failed: the output was "not" usable: [see notes]');
    const ev = EVENTS(root).filter((e) => e.type === 'task.archived' && e.id === running);
    assert.equal(ev.length, 1); assert.deepEqual([ev[0].actor, ev[0].data.from, ev[0].data.reason], ['web', 'in_progress', fm.archived_reason]);
    assert.equal((await post(`/api/tasks/${running}/archive`, { reason: 'again' })).status, 409);

    for (const args of [
      ['consult', '--task', running, '--decisions', 'D-0001'], ['plan', running, '--plan', '1. Do the work again.'], ['claim', running],
      ['append', running, '--evidence', 'Ran it.'], ['propose-decision', '--task', running, '--title', 'q', '--summary', 'q'], ['complete', running],
    ]) assert.equal(cliRaw(root, ...args, '--session', 's').code, 3, args[0]);

    // a later decision does not reopen it
    assert.equal((await post('/api/decisions/D-0002/approve', {})).status, 200);
    assert.equal(parse(fs.readFileSync(fileOf(root, 'T-0006'), 'utf8')).data.status, 'archived');

    const boot = cli(root, 'boot', '--session', 's').json;
    assert.equal(boot.counts.archived, 3);
    for (const k of ['in_progress', 'ready_tasks', 'blocked_tasks', 'due_daily_tasks']) assert.ok(!boot[k].some((t) => ['T-0004', running, 'T-0006'].includes(t.id)), k);
    const goal = cliRaw(root, 'goal', running);
    assert.match(goal.stdout, /ARCHIVED/); assert.doesNotMatch(goal.stdout, /\/goal Complete/);
  });
  const m = cli(root, 'metrics').json;
  assert.equal(m.completed.total, doneBefore); assert.equal(m.tasks.archived, 3);
  assert.equal(cli(root, 'validate').code, 0);
  const n = EVENTS(root).length;
  assert.equal(cli(root, 'reindex').code, 0); assert.equal(EVENTS(root).length, n, 'reindex adds no duplicate event');
});

test('archive: validate needs the reason, and the UI ships the form and filter', () => {
  const root = workspace();
  put(root, 'task', 'T-0007', 'no-reason', { status: 'archived' });
  const v = cli(root, 'validate');
  assert.equal(v.code, 1); assert.match(v.stdout + v.stderr, /archived_reason/);
  const app = fs.readFileSync(path.join(REPO, '.harness', 'web', 'app.js'), 'utf8');
  assert.match(app, /id="archive-form"/); assert.match(app, /\['archived', 'Archived'/);
});

// ---- Evidence Worker line: append --worker "<model name> <effort>" ----
test('append --worker writes a Worker line first in evidence; missing worker only warns', () => {
  const root = workspace();
  const id = newClaimed(root);
  const warned = cli(root, 'append', id, '--evidence', 'Ran `node --test`: 12 passed today.', '--session', 's');
  assert.equal(warned.code, 0);
  assert.match(JSON.stringify(warned.json.warnings), /Worker/);
  const id2 = newClaimed(root, 's2');
  const ok = cli(root, 'append', id2, '--evidence', 'Ran `node --test`: 12 passed today.', '--worker', 'sonnet-5.5 medium', '--session', 's2');
  assert.equal(ok.code, 0, ok.stdout + ok.stderr);
  assert.equal(ok.json.warnings, undefined);
  assert.match(parse(fs.readFileSync(fileOf(root, id2), 'utf8')).body, /## Evidence\s+Worker: sonnet-5\.5 medium\s+Ran `node --test`/);
  assert.equal(cli(root, 'complete', id2, '--session', 's2').code, 0);
});

test('--worker is validated and a Worker line alone is not proof', () => {
  const root = workspace();
  const id = newClaimed(root);
  assert.equal(cli(root, 'append', id, '--evidence', 'Ran the checks, all passed.', '--worker', 'sonnet', '--session', 's').code, 2);
  assert.equal(cli(root, 'append', id, '--unplanned', 'Found an edge case.', '--worker', 'a b', '--session', 's').code, 2);
  assert.equal(cli(root, 'append', id, '--evidence', 'TBD', '--worker', 'crux-alpha medium', '--session', 's').code, 0);
  const r = cli(root, 'complete', id, '--session', 's');
  assert.equal(r.code, 3); assert.match(r.json.error, /Evidence/);
});

test('complete records worker_model / worker_effort in the task frontmatter', () => {
  const root = workspace();
  const id = newClaimed(root);
  assert.equal(cli(root, 'append', id, '--evidence', 'Ran `node --test`: 12 passed today.', '--worker', 'sonnet 5.5 medium', '--session', 's').code, 0);
  const r = cli(root, 'complete', id, '--session', 's');
  assert.equal(r.code, 0, r.stdout + r.stderr);
  let fm = parse(fs.readFileSync(fileOf(root, id), 'utf8')).data;
  assert.equal(fm.worker_model, 'sonnet 5.5'); assert.equal(fm.worker_effort, 'medium');
  assert.equal(cli(root, 'validate').code, 0);
  // --worker on complete wins; missing worker only warns and leaves the fields unset
  const id2 = newClaimed(root, 's2');
  assert.equal(cli(root, 'append', id2, '--evidence', 'Ran `node --test`: 12 passed today.', '--session', 's2').code, 0);
  const r2 = cli(root, 'complete', id2, '--worker', 'crux-alpha high', '--session', 's2');
  assert.equal(r2.code, 0, r2.stdout + r2.stderr);
  fm = parse(fs.readFileSync(fileOf(root, id2), 'utf8')).data;
  assert.equal(fm.worker_model, 'crux-alpha'); assert.equal(fm.worker_effort, 'high');
  const id3 = newClaimed(root, 's3');
  assert.equal(cli(root, 'append', id3, '--evidence', 'Ran `node --test`: 12 passed today.', '--session', 's3').code, 0);
  const r3 = cli(root, 'complete', id3, '--session', 's3');
  assert.equal(r3.code, 0); assert.match(JSON.stringify(r3.json.warnings), /worker/);
  assert.equal('worker_model' in parse(fs.readFileSync(fileOf(root, id3), 'utf8')).data, false);
  assert.equal(cli(root, 'complete', newClaimed(root, 's4'), '--worker', 'solo', '--session', 's4').code, 2);
});
