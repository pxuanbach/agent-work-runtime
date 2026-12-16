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

function cli(root, ...args) {
  const r = spawnSync(process.execPath, [CLI, ...args, '--json'], { env: { ...process.env, HARNESS_ROOT: root, HARNESS_SESSION: '' }, encoding: 'utf8' });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* not json */ }
  return { code: r.status, json, stdout: r.stdout, stderr: r.stderr };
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
  const dir = path.join(root, id.startsWith('T') ? 'tasks' : 'decisions');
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
  assert.deepEqual(v.json.counts, { tasks: 0, decisions: 0 });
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
  assert.deepEqual(events.filter((e) => e.id === id).map((e) => e.type), ['task.created', 'task.blocked']);
  // reindex must not invent or duplicate events for it
  assert.equal(cli(root, 'reindex').json.eventsAdded, 0);
  // plain-text output names the blocker
  const plain = spawnSync(process.execPath, [CLI, 'new-task', '--title', 'Plain', '--summary', 'x', '--depends-on', 'D-0002'], { env: { ...process.env, HARNESS_ROOT: root }, encoding: 'utf8' });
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
  assert.match(ready.prompt, /claim T-0004 --session <your-session-name>/);
  assert.match(ready.prompt, /Claim this task even if `boot` suggests another/);
  assert.match(ready.prompt, /Never approve or deprecate/);
  assert.match(ready.prompt, /## Plan/);
  assert.match(ready.prompt, /- \[ \] Do it/);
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
  const done = buildGoal({ ...state.byId.get('T-0001'), _body: `${state.byId.get('T-0001')._body}\n## Plan\n\n1. Done.\n` }, state);
  assert.equal(done.done, true);
  assert.deepEqual(done.approved.map((d) => d.id), ['D-0001']);
  const long = { ...state.byId.get('T-0004'), _body: `# ready a\n\nSummary of T-0004\n\n## Plan\n\n1. Step one.\n\n${'x'.repeat(9000)}` };
  const trunc = buildGoal(long, state);
  assert.match(trunc.prompt, /\[Truncated\. Run `node \.harness\/bin\/harness\.mjs show T-0004`/);
  assert.ok(trunc.prompt.length < 9000);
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

test('all five shared skills live in .agents/skills and .claude resolves to .agents', (t) => {
  const requiredSkills = ['awr-humanizer', 'awr-task', 'awr-plan', 'awr-daily', 'awr-work'];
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
  assert.match(bodyAfterPlan, /## Expected Output[\s\S]*## Plan\n\n1\. Updated step\./);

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
