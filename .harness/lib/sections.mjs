// Pure helpers for the append-only task body: H2 sections, spec hash, plan, evidence check.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const BASE_SECTIONS = ['Context', 'Task', 'Expected Output'];
export const PLAN = 'Plan';
export const UNPLANNED = 'Unplanned Work';
export const EVIDENCE = 'Evidence';
export const DECISIONS_APPLIED = 'Decisions Applied';

const norm = (s) => String(s || '').replace(/\r\n?/g, '\n');

export function defaultTaskBody() {
  return [
    '## Context',
    '',
    '_Add background context._',
    '',
    '## Task',
    '',
    '_Describe the concrete work to do._',
    '',
    '## Expected Output',
    '',
    '- [ ] Define expected deliverables and verification checks.',
    '',
  ].join('\n');
}

// Fence-aware scan of `## Heading` lines. Returns [{ title, start, end }] with offsets into the normalized body.
export function splitSections(body) {
  const src = norm(body);
  const out = [];
  let pos = 0, fence = false;
  for (const line of src.split('\n')) {
    if (/^\s*```/.test(line)) fence = !fence;
    else if (!fence) {
      const m = line.match(/^##\s+(.+?)\s*#*\s*$/);
      if (m) out.push({ title: m[1].trim(), start: pos });
    }
    pos += line.length + 1;
  }
  out.forEach((s, i) => { s.end = i + 1 < out.length ? out[i + 1].start : src.length; });
  return out;
}

export const findSection = (body, title) => splitSections(body).find((s) => s.title.toLowerCase() === title.toLowerCase());

function sectionContent(src, sec) {
  return sec ? src.slice(sec.start, sec.end).replace(/^[^\n]*\n?/, '') : null;
}

// Everything before Plan / Unplanned Work / Evidence: the base task specification.
export function baseSpecPortion(body) {
  const src = norm(body);
  const first = splitSections(src).find((s) => [PLAN, UNPLANNED, DECISIONS_APPLIED, EVIDENCE].some((t) => t.toLowerCase() === s.title.toLowerCase()));
  return (first ? src.slice(0, first.start) : src).replace(/^\n+/, '').trimEnd();
}

export const baseSpecHash = (body) => crypto.createHash('sha256').update(baseSpecPortion(body)).digest('hex');

// Everything before the first Unplanned Work / Evidence heading (includes ## Plan when present).
export function specPortion(body) {
  const src = norm(body);
  const first = splitSections(src).find((s) => [UNPLANNED, DECISIONS_APPLIED, EVIDENCE].some((t) => t.toLowerCase() === s.title.toLowerCase()));
  return (first ? src.slice(0, first.start) : src).replace(/^\n+/, '').trimEnd();
}

export const specHash = (body) => crypto.createHash('sha256').update(specPortion(body)).digest('hex');

export function evidenceText(body) {
  const src = norm(body);
  return sectionContent(src, findSection(src, EVIDENCE));
}

export function planText(body) {
  const src = norm(body);
  return sectionContent(src, findSection(src, PLAN));
}

// Relative image refs (`![alt](src)`) in a text, outside code fences.
export function imageRefs(text) {
  const refs = [];
  let fence = false;
  for (const line of norm(text).split('\n')) {
    if (/^\s*```/.test(line)) { fence = !fence; continue; }
    if (fence) continue;
    for (const m of line.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) refs.push(m[1]);
  }
  return refs;
}

export const isExternal = (src) => /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src);

// Resolve a relative ref inside dir; null when it escapes or is absolute.
export function resolveInside(dir, src) {
  if (!src || isExternal(src) || src.startsWith('/') || src.includes('\\') || src.includes('\0')) return null;
  let rel;
  try { rel = decodeURIComponent(src.split(/[?#]/)[0]); } catch { return null; }
  const target = path.resolve(dir, rel);
  const r = path.relative(path.resolve(dir), target);
  if (!r || r.startsWith('..') || path.isAbsolute(r)) return null;
  return target;
}

const PLACEHOLDER = /^(tbd|todo|n\/a|none|-|_[^_]*_|\.\.\.)$/i;

// "Worker: <model name> <effort>" line recorded at the top of evidence (not proof by itself).
export const WORKER_LINE = /^\s*(?:[-*]\s+)?\**worker\**\s*:/i;
export function hasWorkerLine(text) {
  return norm(text).split('\n').some((l) => WORKER_LINE.test(l));
}
// Split "<model name> <effort>" into { model, effort } (effort = last word).
export function splitWorker(value) {
  const parts = String(value ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return null;
  return { model: parts.slice(0, -1).join(' '), effort: parts[parts.length - 1] };
}
// The last "Worker: ..." line inside a text, or null.
export function findWorker(text) {
  let found = null;
  for (const l of norm(text ?? '').split('\n')) {
    if (WORKER_LINE.test(l)) found = splitWorker(l.replace(WORKER_LINE, '').replace(/\*+/g, ''));
  }
  return found;
}
export function workerValue(raw) {
  const v = String(raw ?? '').trim();
  if (!v) return { ok: false, reason: '--worker is empty' };
  if (/[\r\n]/.test(v)) return { ok: false, reason: '--worker must be one line' };
  if (v.split(/\s+/).length < 2) return { ok: false, reason: '--worker must be "<model name> <effort>", e.g. --worker "sonnet-5.5 medium"' };
  return { ok: true, value: v };
}

function substantiveCheck(text, { dir = null, minChars = 20, label = '"## Evidence"' } = {}) {
  if (dir) {
    const refs = imageRefs(text).filter((r) => !isExternal(r));
    for (const r of refs) {
      const f = resolveInside(dir, r);
      let good = false;
      try { good = !!f && fs.statSync(f).isFile(); } catch { /* missing */ }
      if (!good) return { ok: false, reason: `evidence image "${r}" does not exist inside the task directory` };
    }
    if (refs.length) return { ok: true };
  }
  const kept = norm(text).replace(/<!--[\s\S]*?-->/g, '').split('\n')
    .map((l) => l.trim()).filter((l) => l && !WORKER_LINE.test(l) && !/^#{1,6}\s/.test(l) && !PLACEHOLDER.test(l.replace(/^[-*]\s+/, '')));
  const chars = kept.join('').replace(/\s+/g, '').length;
  if (chars < minChars) return { ok: false, reason: `${label} is empty or has no substantive content` };
  return { ok: true };
}

export function planCheck(body) {
  const text = planText(body);
  if (text === null) return { ok: false, reason: 'missing "## Plan" section' };
  const c = substantiveCheck(text, { minChars: 10, label: '"## Plan"' });
  return c.ok ? c : { ok: false, reason: '"## Plan" is empty or has only placeholder text' };
}

// { ok, reason } for the Evidence section of a one-time task body.
export function evidenceCheck(body, dir) {
  const text = evidenceText(body);
  if (text === null) return { ok: false, reason: 'missing "## Evidence" section' };
  const sections = splitSections(body);
  if (sections[sections.length - 1].title.toLowerCase() !== EVIDENCE.toLowerCase()) {
    return { ok: false, reason: '"## Evidence" must be the last section of the task body' };
  }
  const c = substantiveCheck(text, { dir, minChars: 20, label: '"## Evidence"' });
  if (!c.ok && /no substantive content/.test(c.reason)) {
    return { ok: false, reason: '"## Evidence" is empty or has no substantive proof (commands run, observed output, changed files, or an image)' };
  }
  return c;
}

// Dated proof check for daily tasks: accepts runs/YYYY-MM-DD.md or a dated entry for today inside ## Evidence.
export function dailyEvidenceCheck(body, dir, today) {
  const runFile = path.join(dir, 'runs', `${today}.md`);
  if (fs.existsSync(runFile) && fs.statSync(runFile).isFile()) {
    const content = fs.readFileSync(runFile, 'utf8');
    const c = substantiveCheck(content, { dir, minChars: 20, label: `"runs/${today}.md"` });
    if (c.ok) return { ok: true, source: `runs/${today}.md` };
    return { ok: false, reason: `daily run file runs/${today}.md has no substantive proof` };
  }
  const text = evidenceText(body);
  if (text !== null) {
    const sections = splitSections(body);
    if (sections[sections.length - 1].title.toLowerCase() !== EVIDENCE.toLowerCase()) {
      return { ok: false, reason: '"## Evidence" must be the last section of the task body' };
    }
    const lines = norm(text).split('\n');
    const dateRe = /\b(\d{4}-\d{2}-\d{2})\b/;
    const collected = [];
    let active = false;
    for (const line of lines) {
      const m = line.match(dateRe);
      if (m && (/^\s*(#{1,6}\s|[-*]\s|\[)/.test(line) || m[1] === today)) {
        active = m[1] === today;
        if (active) collected.push(line.replace(today, '').replace(/^[\s#*\-\[\]:]+/, ''));
        continue;
      }
      if (/^\s*#{1,6}\s/.test(line)) active = false;
      if (active) collected.push(line);
    }
    if (collected.length) {
      const c = substantiveCheck(collected.join('\n'), { dir, minChars: 20, label: `"## Evidence (${today})"` });
      if (c.ok) return { ok: true, source: '## Evidence' };
    }
  }
  return { ok: false, reason: `missing daily run proof for ${today} (expected tasks/<T-ID>/runs/${today}.md or a dated "${today}" entry in "## Evidence")` };
}

// Validate that new task bodies contain ## Context, ## Task, ## Expected Output in order.
export function validateBaseThreeSections(body) {
  const sections = splitSections(body);
  const appendNames = new Set([PLAN, UNPLANNED, DECISIONS_APPLIED, EVIDENCE].map((s) => s.toLowerCase()));
  const firstAppend = sections.findIndex((s) => appendNames.has(s.title.toLowerCase()));
  const baseLimit = firstAppend === -1 ? sections.length : firstAppend;
  const indices = BASE_SECTIONS.map((name) => sections.findIndex((s) => s.title.toLowerCase() === name.toLowerCase()));
  const missing = BASE_SECTIONS.filter((_, i) => indices[i] === -1);
  if (missing.length) {
    return { ok: false, reason: `task body must contain ## Context, ## Task, and ## Expected Output (missing: ${missing.map((m) => `## ${m}`).join(', ')})` };
  }
  if (!(indices[0] < indices[1] && indices[1] < indices[2])) {
    return { ok: false, reason: 'task body sections must appear in order: ## Context, ## Task, ## Expected Output' };
  }
  if (indices[2] >= baseLimit) {
    return { ok: false, reason: '## Context, ## Task, and ## Expected Output must appear before ## Plan, ## Unplanned Work, and ## Evidence' };
  }
  for (const name of BASE_SECTIONS) {
    if (sections.filter((s) => s.title.toLowerCase() === name.toLowerCase()).length > 1) {
      return { ok: false, reason: `duplicate "## ${name}" section` };
    }
  }
  return { ok: true };
}

// Validate append-only section ordering (backwards-compatible with legacy base headings).
export function validateSectionOrder(body, cadence = 'one-time') {
  const sections = splitSections(body);
  const errors = [];
  const countOf = (name) => sections.filter((s) => s.title.toLowerCase() === name.toLowerCase()).length;
  for (const name of [PLAN, UNPLANNED, DECISIONS_APPLIED, EVIDENCE]) {
    if (countOf(name) > 1) errors.push(`duplicate "## ${name}" section`);
  }
  const planIdx = sections.findIndex((s) => s.title.toLowerCase() === PLAN.toLowerCase());
  const unpIdx = sections.findIndex((s) => s.title.toLowerCase() === UNPLANNED.toLowerCase());
  const evIdx = sections.findIndex((s) => s.title.toLowerCase() === EVIDENCE.toLowerCase());
  const daIdx = sections.findIndex((s) => s.title.toLowerCase() === DECISIONS_APPLIED.toLowerCase());

  if (planIdx !== -1 && cadence === 'daily') errors.push('"## Plan" is only allowed on one-time tasks');

  const appendIndices = [planIdx, unpIdx, daIdx, evIdx].filter((i) => i !== -1);
  const minAppend = appendIndices.length ? Math.min(...appendIndices) : sections.length;
  for (let i = minAppend; i < sections.length; i++) {
    const low = sections[i].title.toLowerCase();
    if (![PLAN, UNPLANNED, DECISIONS_APPLIED, EVIDENCE].some((t) => t.toLowerCase() === low)) {
      errors.push(`section "## ${sections[i].title}" must appear before ## Plan / ## Unplanned Work / ## Evidence`);
    }
  }
  if (planIdx !== -1 && unpIdx !== -1 && planIdx > unpIdx) errors.push('"## Plan" must appear before "## Unplanned Work"');
  if (daIdx !== -1 && planIdx !== -1 && daIdx < planIdx) errors.push('"## Decisions Applied" must appear after "## Plan"');
  if (daIdx !== -1 && unpIdx !== -1 && daIdx < unpIdx) errors.push('"## Decisions Applied" must appear after "## Unplanned Work"');
  if (daIdx !== -1 && evIdx !== -1 && daIdx > evIdx) errors.push('"## Decisions Applied" must appear before "## Evidence"');
  if (planIdx !== -1 && evIdx !== -1 && planIdx > evIdx) errors.push('"## Plan" must appear before "## Evidence"');
  if (unpIdx !== -1 && evIdx !== -1 && unpIdx > evIdx) errors.push('"## Unplanned Work" must appear before "## Evidence"');
  if (evIdx !== -1 && evIdx !== sections.length - 1) errors.push('"## Evidence" must be the last section of the task body');
  return { ok: errors.length === 0, errors };
}

// Write or update ## Plan after base sections and before ## Unplanned Work / ## Evidence.
export function setPlanInBody(body, text) {
  const src = norm(body);
  const base = baseSpecPortion(src);
  const tailSec = splitSections(src).find((s) => [UNPLANNED, DECISIONS_APPLIED, EVIDENCE].some((t) => t.toLowerCase() === s.title.toLowerCase()));
  const tail = tailSec ? src.slice(tailSec.start).replace(/^\n+/, '').replace(/\s+$/, '') : '';
  const planBody = norm(text).trim();
  return `${base}\n\n## ${PLAN}\n\n${planBody}${tail ? `\n\n${tail}` : ''}\n`;
}

// Append text to a body, keeping the order: base + Plan, Unplanned Work, Evidence (last).
export function appendToBody(body, kind, text) {
  const src = norm(body).replace(/\s+$/, '');
  const add = norm(text).trim();
  const title = kind === 'unplanned' ? UNPLANNED : EVIDENCE;
  const sec = findSection(src, title);
  const ev = findSection(src, EVIDENCE);
  if (kind === 'unplanned') {
    if (sec) return `${src.slice(0, sec.end).replace(/\s+$/, '')}\n\n${add}\n${src.slice(sec.end) ? '\n' + src.slice(sec.end).replace(/^\n+/, '') : ''}`.replace(/\s+$/, '') + '\n';
    if (ev) return `${src.slice(0, ev.start).replace(/\s+$/, '')}\n\n## ${title}\n\n${add}\n\n${src.slice(ev.start)}`.replace(/\s+$/, '') + '\n';
    return `${src}\n\n## ${title}\n\n${add}\n`;
  }
  return sec ? `${src}\n\n${add}\n` : `${src}\n\n## ${title}\n\n${add}\n`;
}

// Insert (or replace) the harness-written "## Decisions Applied" section right before "## Evidence".
export function setDecisionsAppliedInBody(body, text) {
  const src = norm(body).replace(/\s+$/, '');
  const block = `## ${DECISIONS_APPLIED}\n\n${norm(text).trim()}`;
  const secs = splitSections(src);
  const da = secs.find((s) => s.title.toLowerCase() === DECISIONS_APPLIED.toLowerCase());
  const ev = secs.find((s) => s.title.toLowerCase() === EVIDENCE.toLowerCase());
  const cut = (a, b) => `${src.slice(0, a).replace(/\s+$/, '')}\n\n`;
  if (da) {
    const tail = src.slice(da.end).replace(/^\n+/, '');
    return `${cut(da.start)}${block}${tail ? `\n\n${tail}` : ''}\n`;
  }
  if (ev) return `${cut(ev.start)}${block}\n\n${src.slice(ev.start)}\n`;
  return `${src}\n\n${block}\n`;
}
