// Builds the copyable `/goal` handoff prompt and `next_step` metadata for a task. Pure: no I/O.
// Used by the local server (GET /api/item/:id) so the dashboard shows one source of truth.
import { taskCadence, isDailyCompletedToday, localYmd } from './store.mjs';
import { planCheck } from './sections.mjs';

const CLI = 'node .harness/bin/harness.mjs';

const list = (v) => (Array.isArray(v) ? v.map(String) : []);

// Map task lifecycle state to the single actionable Next Step shown in the dashboard.
function buildNextStep(task, { cadence, dailyStatus, awaitingPlan, blocked, done, pending, reviewLinks, goalPrompt }) {
  if (blocked) {
    const waiting = pending.map((p) => `${p.id} (${p.status}) ${p.title}`).join('; ') || 'a pending decision';
    return {
      kind: 'blocked',
      title: 'Next Step · Blocked',
      label: 'Blocked',
      command: null,
      prompt: null,
      copyable: false,
      cue: `Waiting on human approval of: ${waiting}. Approve or deprecate before proceeding.`,
    };
  }
  if (done) {
    return {
      kind: 'done',
      title: 'Next Step · Done',
      label: 'Done',
      command: null,
      prompt: null,
      copyable: false,
      cue: 'Already done. Nothing to run.',
    };
  }
  if (cadence === 'daily') {
    if (dailyStatus === 'completed_today') {
      return {
        kind: 'completed_today',
        title: 'Next Step · Completed today',
        label: 'Completed today',
        command: null,
        prompt: null,
        copyable: false,
        cue: 'Completed for today. Due again on the next local calendar day.',
      };
    }
    return {
      kind: 'daily',
      title: 'Next Step · /awr-daily',
      label: 'Due today',
      command: '/awr-daily',
      prompt: '/awr-daily',
      copyable: true,
      cue: 'Due today. Paste this into a new agent session to run due daily tasks autonomously.',
    };
  }
  if (awaitingPlan) {
    const cmd = `/awr-plan ${task.id}`;
    return {
      kind: 'plan',
      title: 'Next Step · /awr-plan',
      label: 'Awaiting plan',
      command: cmd,
      prompt: cmd,
      copyable: true,
      cue: `Record ## Plan to unlock /goal. Paste this into an agent session, or run \`${CLI} consult --session <session> --task ${task.id} --decisions <D-ids>\` then \`${CLI} plan ${task.id} --plan-file <file> --session <session>\`.`,
    };
  }
  return {
    kind: 'goal',
    title: 'Next Step · /goal',
    label: 'Ready',
    command: '/goal',
    prompt: goalPrompt,
    copyable: true,
    cue: reviewLinks.length
      ? `Claimable, but completion waits on ${reviewLinks.map((d) => `${d.id} (${d.status})`).join(', ')}. Approve or deprecate before the agent finishes.`
      : 'Ready to hand off. Paste this into a new agent session.',
  };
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

  // Archived is final, whatever its decisions say: never a runnable handoff.
  if (task.status === 'archived') {
    const cue = `Archived by a human: ${task.archived_reason || 'no reason recorded'}. Nothing to run.`;
    return {
      cadence, awaiting_plan: false, blocked: false, done: false, archived: true, pending: [], approved, completion_waiting_on: [],
      prompt: `Task ${task.id}: ${task.title}\n\nSTATUS: ARCHIVED. ${cue} Do not start or resume it; stop and report.`,
      next_step: { kind: 'archived', title: 'Next Step · Archived', label: 'Archived', command: null, prompt: null, copyable: false, cue },
    };
  }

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
    const nextStep = buildNextStep(task, {
      cadence: 'daily',
      dailyStatus,
      awaitingPlan: false,
      blocked,
      done: false,
      pending,
      reviewLinks,
      goalPrompt: null,
    });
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
      next_step: nextStep,
    };
  }

  const hasPlan = planCheck(task._body).ok;
  if (!hasPlan) {
    const lines = [
      `Awaiting plan for ${task.id}: ${task.title}`,
      '',
      `No ## Plan section is recorded yet. Invoke the awr-plan skill, or declare the decisions you apply with \`${CLI} consult --session <session> --task ${task.id} --decisions <D-ids>\` and then run \`${CLI} plan ${task.id} --plan-file <file> --session <session>\`, before handing off /goal.`,
    ];
    if (blocked) {
      lines.push('', `Blocked on human approval of: ${pending.map((p) => `${p.id} (${p.status}) ${p.title}`).join('; ') || 'a pending decision'}.`);
    }
    const nextStep = buildNextStep(task, {
      cadence: 'one-time',
      dailyStatus: null,
      awaitingPlan: true,
      blocked,
      done,
      pending,
      reviewLinks,
      goalPrompt: null,
    });
    return {
      cadence: 'one-time',
      awaiting_plan: true,
      blocked,
      done,
      pending,
      approved,
      completion_waiting_on: reviewLinks,
      prompt: lines.join('\n'),
      next_step: nextStep,
    };
  }

  const out = [`/goal Complete harness task ${task.id}: ${task.title}`, '', `Summary: ${task.summary}`];
  if (blocked) {
    out.push('', `STATUS: BLOCKED. Waiting on human approval of: ${pending.map((p) => `${p.id} (${p.status}) ${p.title}`).join('; ') || 'a pending decision'}.`,
      'Do NOT start work. A human must approve these in the control plane first; if the task is not claimable, stop and report.');
  } else if (done) {
    out.push('', 'STATUS: This task is already done. Do not redo it; stop and report.');
  }
  if (approved.length) out.push('', 'Approved decisions to follow (`show <D-ID>`):', ...approved.map((d) => `- ${d.id} ${d.title}`));
  if (reviewLinks.length) out.push('', 'Linked decisions still in review (NOT binding; `complete` will be refused until resolved):', ...reviewLinks.map((d) => `- ${d.id} ${d.title}`));
  out.push(
    '',
    `Run \`awr-work\` (follow \`AGENTS.md\`): \`${CLI} boot --session <session> --json\`, declare the decisions you apply with \`${CLI} consult --session <session> --task ${task.id} --decisions <D-ids>\`${approved.length ? ` (include ${approved.map((d) => d.id).join(', ')})` : ''}, \`${CLI} claim ${task.id} --session <session>\`, then \`${CLI} show ${task.id}\`${approved.length ? ' and `show <D-ID>` for the approved decisions above' : ''} to read the task spec and plan.`,
  );
  const goalPrompt = out.join('\n');
  const nextStep = buildNextStep(task, {
    cadence: 'one-time',
    dailyStatus: null,
    awaitingPlan: false,
    blocked,
    done,
    pending,
    reviewLinks,
    goalPrompt,
  });
  return { cadence: 'one-time', awaiting_plan: false, prompt: goalPrompt, blocked, done, pending, approved, completion_waiting_on: reviewLinks, next_step: nextStep };
}
