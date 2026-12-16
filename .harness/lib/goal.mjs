// Builds the copyable `/goal` handoff prompt for a task, or status message when unplanned/daily. Pure: no I/O.
// Used by the local server (GET /api/item/:id) so the dashboard shows one source of truth.
import { taskCadence, isDailyCompletedToday, localYmd } from './store.mjs';
import { planCheck } from './sections.mjs';

const CLI = 'node .harness/bin/harness.mjs';
const MAX_BODY = 6000;

const list = (v) => (Array.isArray(v) ? v.map(String) : []);

// The body repeats the title and summary by convention; the prompt already states them.
function stripLead(body, task) {
  let b = String(body || '').replace(/\r\n?/g, '\n').replace(/^\s+/, '');
  const h = b.match(/^#\s+(.*)\n+/);
  if (h && h[1].trim() === String(task.title).trim()) b = b.slice(h[0].length);
  const p = b.match(/^([^\n]+)\n(\n|$)/);
  if (p && p[1].trim() === String(task.summary).trim()) b = b.slice(p[0].length);
  return b.trim();
}

export function buildGoal(task, state) {
  const dep = (id) => state.byId.get(id);
  const decisions = [...new Set([...list(task.depends_on), ...list(task.links)])]
    .map(dep).filter((x) => x && x.type === 'decision');
  const pending = list(task.depends_on).map(dep)
    .filter((x) => x && x.type === 'decision' && x.status !== 'approved')
    .map((x) => ({ id: x.id, title: x.title, status: x.status }));
  const approved = decisions.filter((x) => x.status === 'approved').map((x) => ({ id: x.id, title: x.title }));
  const reviewLinks = decisions.filter((x) => x.status === 'review' && !pending.some((p) => p.id === x.id))
    .map((x) => ({ id: x.id, title: x.title, status: x.status }));
  const blocked = pending.length > 0 || task.status === 'blocked';
  const done = task.status === 'done';
  const cadence = taskCadence(task);

  if (cadence === 'daily') {
    const completedToday = isDailyCompletedToday(task, localYmd());
    const dailyStatus = blocked ? 'blocked' : completedToday ? 'completed_today' : 'due_today';
    const label = dailyStatus === 'blocked' ? 'Blocked' : dailyStatus === 'completed_today' ? 'Completed today' : 'Due today';
    const lines = [
      `Daily task ${task.id}: ${task.title}`,
      `Cadence: daily · Status: ${label}${task.last_run_at ? ` (last_run_at: ${task.last_run_at})` : ''}`,
    ];
    if (blocked) {
      lines.push(`Waiting on human approval of: ${pending.map((p) => `${p.id} (${p.status}) ${p.title}`).join('; ') || 'a pending decision'}.`);
    } else if (completedToday) {
      lines.push('Already completed for today. It becomes due again on the next local calendar day.');
    } else {
      lines.push('Run due daily tasks autonomously with the awr-daily skill (no one-time /goal handoff).');
    }
    return {
      cadence: 'daily',
      daily_status: dailyStatus,
      awaiting_plan: false,
      blocked,
      done: false,
      completed_today: completedToday,
      last_run_at: task.last_run_at || null,
      pending,
      approved,
      completion_waiting_on: reviewLinks,
      prompt: lines.join('\n'),
    };
  }

  const hasPlan = planCheck(task._body).ok;
  if (!hasPlan) {
    const lines = [
      `Awaiting plan for ${task.id}: ${task.title}`,
      '',
      `No ## Plan section is recorded yet. Run \`${CLI} plan ${task.id} --plan-file <file>\` (or invoke the awr-plan skill) before handing off /goal.`,
    ];
    if (blocked) {
      lines.push('', `Blocked on human approval of: ${pending.map((p) => `${p.id} (${p.status}) ${p.title}`).join('; ') || 'a pending decision'}.`);
    }
    return {
      cadence: 'one-time',
      awaiting_plan: true,
      blocked,
      done,
      pending,
      approved,
      completion_waiting_on: reviewLinks,
      prompt: lines.join('\n'),
    };
  }

  let body = stripLead(task._body, task);
  if (body.length > MAX_BODY) body = `${body.slice(0, MAX_BODY).trimEnd()}\n\n[Truncated. Run \`${CLI} show ${task.id}\` for the full task.]`;

  const out = [`/goal Complete harness task ${task.id}: ${task.title}`, '', `Summary: ${task.summary}`];
  if (blocked) {
    out.push('', `STATUS: BLOCKED. Waiting on human approval of: ${pending.map((p) => `${p.id} (${p.status}) ${p.title}`).join('; ') || 'a pending decision'}.`,
      'Do NOT start work. A human must approve these in the control plane first; if the task is not claimable, stop and report.');
  } else if (done) {
    out.push('', 'STATUS: This task is already done. Do not redo it; stop and report.');
  }
  if (approved.length) out.push('', 'Approved decisions to follow (read each with `show <ID>`):', ...approved.map((d) => `- ${d.id} ${d.title}`));
  if (reviewLinks.length) out.push('', 'Linked decisions still in review (NOT binding; do not act on them). `complete` will be refused until a human resolves them:', ...reviewLinks.map((d) => `- ${d.id} ${d.title}`));
  out.push('', 'Task details (execute according to ## Plan):', body || '(no further details; see the summary)');
  out.push('',
    'Harness rules:',
    `Your assignment is ${task.id}. Claim this task even if \`boot\` suggests another; if ${task.id} is not claimable, stop and report.`,
    `1. Boot: ${CLI} boot --session <your-session-name> --json`,
    `2. Claim: ${CLI} claim ${task.id} --session <your-session-name> (if it is already in_progress under your session, resume it).`,
    `3. Read narrowly: \`show ${task.id}\`, then \`show <D-ID>\` only for the approved decisions above.`,
    '4. Follow the recorded ## Plan and approved decisions only. Ignore decisions in review or deprecated.',
    `5. If blocked or unsure, do not guess and do not retry in a loop: ${CLI} propose-decision --task ${task.id} --title "..." --summary "..." --body "..." --session <your-session-name>`,
    `6. Finish: never edit ## Context, ## Task, ## Expected Output, or ## Plan (they are immutable after claim). Record unexpected findings with \`${CLI} append ${task.id} --unplanned-file <file>\` and proof (commands run, observed output, changed files, optional images under tasks/${task.id}/) with \`${CLI} append ${task.id} --evidence-file <file> --session <your-session-name>\`. Then ${CLI} validate, then ${CLI} complete ${task.id} --session <your-session-name>. A non-zero exit means the gate refused: read the message and fix the cause.`,
    'Never approve or deprecate a decision (humans only, in the web control plane). Never edit .harness/master-prompts/, .harness/wiki/index.md, .harness/wiki/log.md or .harness/events/events.jsonl. Change status only through CLI commands.');
  return { cadence: 'one-time', awaiting_plan: false, prompt: out.join('\n'), blocked, done, pending, approved, completion_waiting_on: reviewLinks };
}
