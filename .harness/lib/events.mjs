// Append-only lifecycle event log (.harness/events/events.jsonl).
import fs from 'node:fs';
import { paths, rootDir, safeAppend } from './paths.mjs';
import { nowIso } from './store.mjs';

export const EVENT_TYPES = [
  'task.created', 'task.planned', 'task.claimed', 'task.blocked', 'task.unblocked',
  'task.completed', 'task.daily_completed', 'task.archived',
  'decision.created', 'decision.approved', 'decision.deprecated',
  'decisions.consulted',
  'lesson.created', 'lesson.approved', 'lesson.deprecated', 'lessons.consulted',
];

export function appendEvent(evt, root = rootDir()) {
  const rec = { ts: evt.ts || nowIso(), type: evt.type, id: evt.id, title: evt.title || '', actor: evt.actor || 'cli', session: evt.session || '', data: evt.data || {} };
  if (!EVENT_TYPES.includes(rec.type)) throw new Error(`unknown event type ${rec.type}`);
  safeAppend(paths(root).events, JSON.stringify(rec) + '\n', root);
  return rec;
}

export function readEvents(root = rootDir()) {
  const file = paths(root).events;
  if (!fs.existsSync(file)) return [];
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* skip malformed line */ }
  }
  return out;
}
