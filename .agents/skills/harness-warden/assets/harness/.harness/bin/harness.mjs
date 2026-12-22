#!/usr/bin/env node
// Workspace Work Runtime CLI. Standard interface for any agent or human.
// Usage: node .harness/bin/harness.mjs <command> [args] [--json]
import { loadAll, meta, localYmd, taskCadence, isDailyDue, isDailyCompletedToday, TASK_CADENCES } from '../lib/store.mjs';
import { validate } from '../lib/validate.mjs';
import { reindex } from '../lib/wiki.mjs';
import { metrics } from '../lib/metrics.mjs';
import { EXIT, HarnessError, createTask, planTask, claim, proposeDecision, proposeLesson, complete, appendSection, readBody } from '../lib/lifecycle.mjs';
import { rootDir } from '../lib/paths.mjs';
import { buildGoal } from '../lib/goal.mjs';
import { consult, consultStatus, attachedOf } from '../lib/consult.mjs';
import { findLessons, useLessons, vocabulary, relevantIds, approvedLessons } from '../lib/lessons.mjs';
import { dailyEvidenceCheck } from '../lib/sections.mjs';
import fs from 'node:fs';

const HELP = `Workspace Work Runtime CLI

Usage: node .harness/bin/harness.mjs <command> [options] [--json]

Session commands
  boot [--session S]                         Compact work-state summary (start every session here)
  consult --session S [--task T-ID] (--decisions D-1,D-2 | --none --reason R)
                                             Declare which approved decisions you apply (required before new-task, plan, claim;
                                             re-run if told a decision changed). Prints the full text of the chosen decisions.
  show <ID>                                  Print one task or decision in full
  list [--type task|decision|lesson] [--status S] [--cadence one-time|daily]
                                             Metadata-only listing
  goal <T-ID>                                Print the copy-ready /goal handoff (one-time, planned) or status

Task lifecycle
  new-task --title T --summary S [--cadence one-time|daily] [--task-type X] [--project Y] [--tags a,b] [--links ID,..] [--depends-on ID,..] [--body B | --body-file F] --session S
                                             Create a task with ## Context, ## Task, ## Expected Output; needs a consult declaration.
                                             --task-type / --project are lowercase slug labels (reuse the ones boot lists)
  plan <T-ID> (--plan T | --plan-file F) --session S
                                             Write or update ## Plan on a one-time task (unlocks /goal); needs a consult declaration
  claim <T-ID> --session S                   todo -> in_progress (alias: start); needs a consult declaration
  propose-decision --task <T-ID> --title T --summary S [--body B | --body-file F] [--tags a,b] [--session S]
                                             Propose a general rule as a review decision; task -> blocked until a human approves it
  propose-lesson --task <T-ID> --title T --summary S [--body B | --body-file F] [--task-type X] [--project Y] [--tags a,b] [--session S]
                                             Propose an advisory lesson (always review, human approves on the web); does not block the task
  lessons [--task T-ID | --task-type X --project Y] [--limit N]
                                             List approved lessons relevant to a task or labels (advisory; \`show L-ID\` for the full text)
  use-lessons <T-ID> (--lessons L-1,L-2 | --none) --session S
                                             Declare which approved lessons you read and apply (advisory, never gates a task)
  append <T-ID> (--evidence T | --evidence-file F | --unplanned T | --unplanned-file F) [--worker "<model> <effort>"] [--session S]
                                             Record ## Unplanned Work / ## Evidence (or runs/YYYY-MM-DD.md for daily)
  complete <T-ID> --session S [--worker "<model> <effort>"]
                                             Complete a task (one-time -> done; daily -> todo + last_run_at); writes ## Decisions Applied.
                                             --session is required when approved decisions exist

Maintenance
  validate                                   Check OKF schema, section ordering, and cross-links
  reindex                                    Rebuild .harness/wiki/index.md and log.md, reconcile events
  metrics                                    Completion, daily run, and decision metrics
  serve [--port N]                           Start the local control plane (default 4317)

Human-only (always rejected here; use the web control plane)
  approve <D-ID|L-ID>, deprecate <D-ID|L-ID>  (decisions and lessons)
  archive <T-ID>                              (close a task that will not be finished)

Pass - to any --*-file flag to read UTF-8 text from stdin.
Session name may also come from the HARNESS_SESSION environment variable.

Exit codes: 0 ok, 1 validation failed, 2 usage error, 3 gate violation, 4 not found/conflict`;

const BOOL_FLAGS = new Set(['json', 'approved', 'human-confirmed', 'none', 'help']);

function parseArgs(argv) {
  const pos = [], opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > -1) { opts[a.slice(2, eq)] = a.slice(eq + 1); continue; }
      const key = a.slice(2);
      const next = argv[i + 1];
      if (BOOL_FLAGS.has(key) || next === undefined) opts[key] = true;
      else { opts[key] = next; i++; }
    } else pos.push(a);
  }
  return { pos, opts };
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function textFromOpt(opts, key, { required = true } = {}) {
  const fileKey = `${key}-file`;
  if (opts[fileKey] !== undefined) {
    if (typeof opts[fileKey] !== 'string') throw new HarnessError(EXIT.USAGE, `--${fileKey} requires a path`);
    if (opts[fileKey] === '-') {
      try { return await readStdin(); } catch (e) { throw new HarnessError(EXIT.USAGE, `cannot read --${fileKey} from stdin: ${e.message}`); }
    }
    try { return fs.readFileSync(opts[fileKey], 'utf8'); } catch (e) { throw new HarnessError(EXIT.USAGE, `cannot read --${fileKey}: ${e.message}`); }
  }
  if (opts[key] !== undefined) {
    if (typeof opts[key] !== 'string') throw new HarnessError(EXIT.USAGE, `--${key} requires text`);
    return opts[key];
  }
  if (required) throw new HarnessError(EXIT.USAGE, `give --${key} or --${fileKey}`);
  return undefined;
}

const short = (it) => ({
  id: it.id,
  title: it.title,
  status: it.status,
  ...(it.type === 'task' ? { cadence: taskCadence(it), ...(it.last_run_at ? { last_run_at: it.last_run_at } : {}) } : {}),
  summary: it.summary,
  tags: it.tags || [],
  depends_on: it.depends_on || [],
  links: it.links || [],
  ...(it.session_id ? { session_id: it.session_id } : {}),
  ...(it.task_type ? { task_type: it.task_type } : {}),
  ...(it.project ? { project: it.project } : {}),
});

function boot(opts) {
  const root = rootDir();
  const state = loadAll(root);
  const v = validate(root, state);
  const today = localYmd();
  const approved = state.decisions.filter((d) => d.status === 'approved');
  const pendingOf = (t) => (t.depends_on || []).map((x) => state.byId.get(x)).filter((x) => x && x.type === 'decision' && x.status !== 'approved').map((x) => x.id);
  const todo = state.tasks.filter((t) => t.status === 'todo');
  const ready = todo.filter((t) => taskCadence(t) === 'one-time' && pendingOf(t).length === 0);
  const dueDaily = todo.filter((t) => isDailyDue(t, today) && pendingOf(t).length === 0);
  const completedTodayDaily = todo
    .filter((t) => isDailyCompletedToday(t, today))
    .map((t) => ({ ...short(t), has_run_proof: dailyEvidenceCheck(t._body, t._dir, today).ok }));
  const inProgress = state.tasks.filter((t) => t.status === 'in_progress');
  const blocked = state.tasks.filter((t) => t.status === 'blocked');
  const session = opts.session || process.env.HARNESS_SESSION || '';
  const mine = inProgress.filter((t) => session && t.session_id === session);
  const withAttached = (t) => {
    const a = attachedOf(t, state).map((d) => d.id);
    const rl = relevantIds(state, t);
    return { ...short(t), ...(a.length ? { attached_decisions: a } : {}), ...(rl.length ? { relevant_lessons: rl } : {}) };
  };
  const decisionChecks = mine.map((t) => ({ id: t.id, ...consultStatus(state, { session, task: t }, root) })).filter((c) => c.status !== 'ok');
  let next;
  if (mine.length) next = { action: 'resume', id: mine[0].id };
  else if (ready.length) next = { action: 'claim', id: ready[0].id, cadence: 'one-time' };
  else if (dueDaily.length) next = { action: 'claim', id: dueDaily[0].id, cadence: 'daily' };
  else next = { action: 'end_session', id: null };
  next.consult_required = approved.length > 0 && next.action !== 'end_session';
  return {
    session: session || null,
    today,
    valid: v.ok,
    validation_errors: v.errors.length,
    approved_decisions: approved.map((d) => ({ id: d.id, title: d.title, summary: d.summary, links: d.links || [] })),
    consult: { required: approved.length > 0, how: `node .harness/bin/harness.mjs consult --session ${session || '<session>'} [--task <T-ID>] --decisions <D-ids> | --none --reason "<why>"` },
    decision_warnings: decisionChecks,
    in_progress: inProgress.map(withAttached),
    due_daily_tasks: dueDaily.map(withAttached),
    completed_today_daily: completedTodayDaily,
    ready_tasks: ready.map(withAttached),
    blocked_tasks: blocked.map((t) => ({ ...short(t), waiting_on: pendingOf(t) })),
    awaiting_human_review: state.decisions.filter((d) => d.status === 'review').map((d) => d.id),
    lessons: {
      approved: approvedLessons(state).length,
      awaiting_review: state.lessons.filter((l) => l.status === 'review').map((l) => l.id),
      labels_in_use: vocabulary(state),
      how: `node .harness/bin/harness.mjs lessons --task <T-ID>   (advisory; approved lessons only)`,
    },
    counts: { tasks: state.tasks.length, decisions: state.decisions.length, lessons: state.lessons.length, done: state.tasks.filter((t) => t.status === 'done').length, archived: state.tasks.filter((t) => t.status === 'archived').length, deprecated: state.decisions.filter((d) => d.status === 'deprecated').length },
    next,
  };
}

function printBoot(b) {
  const line = (it) => `  ${it.id}  ${it.title}${it.cadence === 'daily' ? '  [daily]' : ''}${it.session_id ? `  [session ${it.session_id}]` : ''}\n      ${it.summary}${it.last_run_at ? `\n      last_run_at: ${it.last_run_at}` : ''}${it.depends_on?.length ? `\n      depends_on: ${it.depends_on.join(', ')}` : ''}${it.attached_decisions?.length ? `\n      attached decisions (declare these): ${it.attached_decisions.join(', ')}` : ''}${it.task_type || it.project ? `\n      labels: task_type=${it.task_type || '-'} project=${it.project || '-'}` : ''}${it.relevant_lessons?.length ? `\n      relevant lessons (advisory): ${it.relevant_lessons.join(', ')}` : ''}`;
  const out = [];
  out.push(`Workspace state${b.session ? ` (session ${b.session})` : ''} — validate: ${b.valid ? 'OK' : `FAILED (${b.validation_errors} errors, run validate)`}`);
  out.push('', `Approved decisions (${b.approved_decisions.length}) — follow only these:`);
  for (const d of b.approved_decisions) out.push(`  ${d.id}  ${d.title}\n      ${d.summary}`);
  if (b.consult.required) out.push('', `Before create/plan/claim, declare the decisions you apply: ${b.consult.how}`);
  for (const w of b.decision_warnings) out.push(`  warning: ${w.id}: ${w.reasons.join('; ')}\n      Fix: ${w.fix}`);
  out.push('', `In progress (${b.in_progress.length}):`); for (const t of b.in_progress) out.push(line(t));
  out.push('', `Due daily today (${b.due_daily_tasks.length}):`); for (const t of b.due_daily_tasks) out.push(line(t));
  if (b.completed_today_daily.length) {
    out.push('', `Completed today (daily) (${b.completed_today_daily.length}):`);
    for (const t of b.completed_today_daily) out.push(`${line(t)}${t.has_run_proof === false ? '\n      warning: missing today run proof (runs/YYYY-MM-DD.md or dated ## Evidence)' : ''}`);
  }
  out.push('', `Ready to claim (${b.ready_tasks.length}):`); for (const t of b.ready_tasks) out.push(line(t));
  out.push('', `Blocked (${b.blocked_tasks.length}):`); for (const t of b.blocked_tasks) out.push(`${line(t)}\n      waiting on: ${t.waiting_on.join(', ') || '-'}`);
  out.push('', `Awaiting human review: ${b.awaiting_human_review.join(', ') || 'none'} (do not act on these)`);
  const lab = b.lessons.labels_in_use;
  out.push(`Lessons (advisory, never binding): ${b.lessons.approved} approved; awaiting human review: ${b.lessons.awaiting_review.join(', ') || 'none'}`);
  out.push(`Labels in use — task types: ${lab.task_types.join(', ') || 'none'}; projects: ${lab.projects.join(', ') || 'none'} (reuse these on new-task)`);
  out.push(`Totals: ${b.counts.tasks} tasks (${b.counts.done} done, ${b.counts.archived} archived), ${b.counts.decisions} decisions, ${b.counts.lessons} lessons`);
  const n = b.next;
  const c = n.consult_required ? ' (declare decisions with consult first)' : '';
  out.push('', n.action === 'resume' ? `Next: resume ${n.id} — run: show ${n.id}`
    : n.action === 'claim' ? `Next: claim ${n.id}${c} — run: claim ${n.id} --session <name>`
    : 'Next: no available work — end the session.');
  return out.join('\n');
}

async function main() {
  const { pos, opts } = parseArgs(process.argv.slice(2));
  const json = !!opts.json;
  const cmd = pos[0];
  const session = typeof opts.session === 'string' ? opts.session : (process.env.HARNESS_SESSION || '');
  const emit = (data, text) => { process.stdout.write((json ? JSON.stringify(data, null, 2) : text) + '\n'); };
  const root = rootDir();
  const warned = (text, r) => (r && r.warnings && r.warnings.length ? `${text}\n${r.warnings.join('\n')}` : text);

  switch (cmd) {
    case undefined: case 'help': case '--help':
      emit({ help: HELP }, HELP); return EXIT.OK;

    case 'boot': {
      const b = boot(opts);
      emit(b, printBoot(b)); return EXIT.OK;
    }

    case 'consult': {
      const r = consult({
        session,
        task: typeof opts.task === 'string' ? opts.task : '',
        decisions: typeof opts.decisions === 'string' ? opts.decisions : '',
        none: opts.none !== undefined,
        reason: typeof opts.reason === 'string' ? opts.reason : '',
      }, root);
      const head = r.none
        ? `Recorded: session ${r.session}${r.task ? ` (${r.task})` : ''} applies no approved decision. Reason: ${r.reason}`
        : `Recorded: session ${r.session}${r.task ? ` (${r.task})` : ''} applies ${r.declared.map((d) => d.id).join(', ')}. Follow them: the declaration does not replace following.`;
      const body = r.declared.map((d) => `\n----- ${d.id} -----\n${d.content.trimEnd()}`).join('\n');
      const rest = r.not_chosen.length ? `\nApproved but not declared: ${r.not_chosen.map((d) => `${d.id} ${d.title}`).join('; ')}` : '';
      emit(r, `${head}${body}${rest}`); return EXIT.OK;
    }

    case 'list': {
      const state = loadAll(root);
      let items = [...state.tasks, ...state.decisions, ...state.lessons];
      if (opts.type) items = items.filter((x) => x.type === opts.type);
      if (opts.status) items = items.filter((x) => x.status === opts.status);
      if (opts.cadence) {
        if (!TASK_CADENCES.includes(opts.cadence)) throw new HarnessError(EXIT.USAGE, `--cadence must be one of: ${TASK_CADENCES.join(', ')}`);
        items = items.filter((x) => x.type === 'task' && taskCadence(x) === opts.cadence);
      }
      emit({ items: items.map(short) }, items.map((x) => `${x.id}  ${x.status.padEnd(11)}  ${(x.type === 'task' ? taskCadence(x) : x.type).padEnd(8)}  ${x.title}`).join('\n') || '(none)');
      return EXIT.OK;
    }

    case 'show': {
      const id = pos[1];
      if (!id) throw new HarnessError(EXIT.USAGE, 'usage: show <ID>');
      const it = loadAll(root).byId.get(id);
      if (!it) throw new HarnessError(EXIT.NOT_FOUND, `no item with id ${id}`);
      const raw = readBody(it);
      emit({ ...meta(it), ...(it.type === 'task' ? { cadence: taskCadence(it) } : {}), body: it._body }, raw.trimEnd()); return EXIT.OK;
    }

    case 'goal': {
      const id = pos[1];
      if (!id) throw new HarnessError(EXIT.USAGE, 'usage: goal <T-ID>');
      const state = loadAll(root);
      const it = state.byId.get(id);
      if (!it) throw new HarnessError(EXIT.NOT_FOUND, `no item with id ${id}`);
      if (it.type !== 'task') throw new HarnessError(EXIT.USAGE, `${id} is a ${it.type}; goal needs a task`);
      const g = buildGoal(it, state);
      emit({ id, ...g }, g.prompt); return EXIT.OK;
    }

    case 'new-task': {
      const r = createTask({
        title: opts.title,
        summary: opts.summary,
        cadence: typeof opts.cadence === 'string' ? opts.cadence : 'one-time',
        body: await textFromOpt(opts, 'body', { required: false }),
        tags: opts.tags,
        links: opts.links,
        depends_on: opts['depends-on'],
        task_type: opts['task-type'],
        project: opts.project,
        session,
        actor: 'cli',
      }, root);
      emit(r, r.status === 'blocked' ? `Created ${r.id} (${r.cadence}, blocked: waiting on ${r.waiting_on.join(', ')})` : `Created ${r.id} (${r.cadence}, todo)`); return EXIT.OK;
    }

    case 'plan': {
      const id = pos[1];
      if (!id) throw new HarnessError(EXIT.USAGE, 'usage: plan <T-ID> (--plan T | --plan-file F) [--session S]');
      const text = await textFromOpt(opts, 'plan');
      const r = planTask(id, { text, session }, root);
      emit(r, `${id}: recorded ## Plan (${r.file})`);
      return EXIT.OK;
    }

    case 'claim': case 'start': {
      const id = pos[1];
      if (!id) throw new HarnessError(EXIT.USAGE, `usage: ${cmd} <T-ID> --session <name>`);
      const r = claim(id, { session }, root);
      emit(r, warned(r.resumed ? `${id} already in_progress under your session; resuming.` : `${id} -> in_progress (session ${session})`, r));
      return EXIT.OK;
    }

    case 'propose-decision': {
      const r = proposeDecision({
        task: opts.task,
        title: opts.title,
        summary: opts.summary,
        body: await textFromOpt(opts, 'body', { required: false }),
        tags: opts.tags,
        session,
        approved: opts.approved !== undefined,
        humanConfirmed: opts['human-confirmed'] !== undefined,
      }, root);
      emit(r, `Created ${r.decision} (review). ${r.task} -> blocked. Pick another task or end the session.`);
      return EXIT.OK;
    }

    case 'propose-lesson': {
      const r = proposeLesson({
        task: opts.task,
        title: opts.title,
        summary: opts.summary,
        body: await textFromOpt(opts, 'body', { required: false }),
        tags: opts.tags,
        task_type: opts['task-type'],
        project: opts.project,
        session,
        approved: opts.approved !== undefined,
        humanConfirmed: opts['human-confirmed'] !== undefined,
      }, root);
      emit(r, `Created ${r.lesson} (review, ${r.task_type}/${r.project}). Advisory: it has no effect until a human approves it; ${r.task} is not blocked.`);
      return EXIT.OK;
    }

    case 'lessons': {
      const state = loadAll(root);
      let task = null;
      if (typeof opts.task === 'string') {
        task = state.byId.get(opts.task);
        if (!task) throw new HarnessError(EXIT.NOT_FOUND, `no item with id ${opts.task}`);
        if (task.type !== 'task') throw new HarnessError(EXIT.USAGE, `${opts.task} is a ${task.type}; --task needs a task`);
      }
      const r = findLessons(state, {
        task,
        taskType: typeof opts['task-type'] === 'string' ? opts['task-type'] : '',
        project: typeof opts.project === 'string' ? opts.project : '',
        limit: opts.limit !== undefined ? Number(opts.limit) : undefined,
      });
      if (!r.task_type && !r.project) {
        throw new HarnessError(EXIT.USAGE, `no labels to match: ${task ? `${task.id} has no task_type/project` : 'give --task <T-ID> or --task-type/--project'}. Fix: pass --task-type <slug> and/or --project <slug> (\`boot\` lists labels in use)`);
      }
      const head = `Approved lessons for task_type=${r.task_type || '-'} project=${r.project || '-'} (${r.lessons.length} of ${r.total_matches}; advisory, not binding):`;
      emit(r, r.lessons.length ? `${head}\n${r.lessons.map((l) => `  ${l.id}  ${l.title}  [${l.match}]\n      ${l.summary}`).join('\n')}\nRead one with: show <L-ID>. Declare the ones you apply with: use-lessons <T-ID> --lessons <L-ids> --session <name>` : `${head}\n  none`);
      return EXIT.OK;
    }

    case 'use-lessons': {
      const id = pos[1];
      if (!id) throw new HarnessError(EXIT.USAGE, 'usage: use-lessons <T-ID> (--lessons L-1,L-2 | --none) --session <name>');
      const r = useLessons(id, { lessons: typeof opts.lessons === 'string' ? opts.lessons : '', none: opts.none !== undefined, session }, root);
      emit(r, r.none ? `Recorded: session ${r.session} applies no lesson on ${id}.` : `Recorded: session ${r.session} applies ${r.lessons.join(', ')} on ${id}. Lessons are advisory: they never replace approved decisions.`);
      return EXIT.OK;
    }

    case 'complete': {
      const id = pos[1];
      if (!id) throw new HarnessError(EXIT.USAGE, 'usage: complete <T-ID>');
      const r = complete(id, { session, worker: typeof opts.worker === 'string' ? opts.worker : '' }, root);
      emit(r, warned(r.cadence === 'daily' ? `${id} -> todo (daily run logged for ${r.run_date})` : `${id} -> done`, r));
      return EXIT.OK;
    }

    case 'append': {
      const id = pos[1];
      if (!id) throw new HarnessError(EXIT.USAGE, 'usage: append <T-ID> --evidence-file F | --unplanned-file F');
      const pick = ['evidence', 'unplanned'].filter((k) => opts[k] !== undefined || opts[k + '-file'] !== undefined);
      if (pick.length !== 1) throw new HarnessError(EXIT.USAGE, 'give exactly one of --evidence, --evidence-file, --unplanned, --unplanned-file');
      const kind = pick[0];
      const text = await textFromOpt(opts, kind);
      const r = appendSection(id, { kind, text, worker: typeof opts.worker === 'string' ? opts.worker : '' }, { session }, root);
      emit(r, warned(`${id}: appended ## ${r.appended} (${r.file})`, r)); return EXIT.OK;
    }

    case 'approve': case 'deprecate': case 'archive':
      throw new HarnessError(EXIT.GATE, `"${cmd}" is a human-only action and is rejected by the CLI. A human must use the web control plane (node .harness/server.mjs).`);

    case 'validate': {
      const v = validate(root);
      const text = v.ok ? `OK: ${v.counts.tasks} tasks, ${v.counts.decisions} decisions valid.`
        : `INVALID: ${v.errors.length} error(s)\n` + v.errors.map((e) => `  ${e.file}: ${e.message}`).join('\n');
      if (v.ok) { emit(v, text); return EXIT.OK; }
      if (json) emit(v, text); else process.stderr.write(text + '\n');
      return EXIT.INVALID;
    }

    case 'reindex': {
      const r = reindex(root);
      const v = validate(root);
      emit({ ...r, valid: v.ok, errors: v.errors }, `index.md ${r.indexChanged ? 'updated' : 'unchanged'}, log.md ${r.logChanged ? 'updated' : 'unchanged'}, ${r.eventsAdded} event(s) reconciled. validate: ${v.ok ? 'OK' : `${v.errors.length} error(s)`}`);
      return v.ok ? EXIT.OK : EXIT.INVALID;
    }

    case 'metrics': {
      const m = metrics(root);
      const fmt = (s) => s.map((x) => `${x.key}:${x.count}`).join('  ');
      emit(m, `Completed total: ${m.completed.total}\nPer day:   ${fmt(m.completed.day)}\nPer week:  ${fmt(m.completed.week)}\nPer month: ${fmt(m.completed.month)}\nDecisions: ${Object.entries(m.decisions).map(([k, v]) => `${k}=${v}`).join(' ')}`);
      return EXIT.OK;
    }

    case 'serve': {
      const { start } = await import('../server.mjs');
      await start({ port: opts.port ? Number(opts.port) : undefined });
      return null; // keep running
    }

    default:
      throw new HarnessError(EXIT.USAGE, `unknown command "${cmd}". Run: help`);
  }
}

main().then((code) => { if (code !== null) process.exitCode = code; }).catch((e) => {
  const json = process.argv.includes('--json');
  const code = e instanceof HarnessError ? e.code : 1;
  if (json) process.stdout.write(JSON.stringify({ ok: false, code, error: e.message, details: e.details || undefined }, null, 2) + '\n');
  else {
    process.stderr.write(`error: ${e.message}\n`);
    if (Array.isArray(e.details)) for (const d of e.details) process.stderr.write(`  ${d.file}: ${d.message}\n`);
  }
  process.exitCode = code;
});
