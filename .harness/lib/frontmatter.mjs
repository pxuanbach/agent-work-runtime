// Minimal, deterministic YAML-subset frontmatter parser/serializer.
// Supports: scalars (bare or quoted), inline lists [a, b], block lists (- item), empty values.

export const KEY_ORDER = [
  'id', 'type', 'cadence', 'title', 'status', 'summary', 'created_at', 'updated_at',
  'tags', 'links', 'depends_on', 'task_type', 'project', 'source_task', 'promoted_to',
  'claimed_by', 'session_id', 'claimed_at', 'spec_sha256', 'completed_at', 'last_run_at', 'archived_at', 'archived_reason',
  'worker_model', 'worker_effort',
];
export const LIST_KEYS = new Set(['tags', 'links', 'depends_on', 'promoted_to']);

function unquote(v) {
  v = v.trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try { return JSON.parse(v); } catch { return v.slice(1, -1); }
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'");
  }
  return v;
}

function splitInline(inner) {
  const out = [];
  let cur = '', q = null;
  for (const ch of inner) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === ',') { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim() !== '') out.push(cur);
  return out.map(unquote).filter((s) => s !== '');
}

export function parse(text) {
  const src = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const m = src.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { data: null, body: src, error: 'missing frontmatter block' };
  const data = {};
  const lines = m[1].split('\n');
  let listKey = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = line.match(/^\s+-\s*(.*)$/) || line.match(/^-\s+(.*)$/);
    if (item && listKey) { data[listKey].push(unquote(item[1])); continue; }
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!kv) return { data: null, body: m[2], error: `cannot parse line: ${line}` };
    const [, key, raw] = kv;
    const val = raw.trim();
    listKey = null;
    if (val === '') {
      data[key] = [];
      listKey = key; // may be a block list; collapses to '' below if not a list key
    } else if (val.startsWith('[') && val.endsWith(']')) {
      data[key] = splitInline(val.slice(1, -1));
    } else {
      data[key] = unquote(val);
    }
  }
  for (const k of Object.keys(data)) {
    if (Array.isArray(data[k]) && data[k].length === 0 && !LIST_KEYS.has(k)) data[k] = '';
  }
  return { data, body: m[2], error: null };
}

function scalar(v) {
  const s = v == null ? '' : String(v);
  if (s === '') return '""';
  if (/^[\w.+@/-][\w .+@/:-]*$/.test(s) && !/:\s/.test(s) && !/\s$/.test(s) && !/^(true|false|null|yes|no)$/i.test(s)) return s;
  return JSON.stringify(s);
}

export function serialize(data, body = '') {
  const keys = [
    ...KEY_ORDER.filter((k) => k in data),
    ...Object.keys(data).filter((k) => !KEY_ORDER.includes(k)).sort(),
  ];
  const out = ['---'];
  for (const k of keys) {
    const v = data[k];
    if (Array.isArray(v) || LIST_KEYS.has(k)) {
      const arr = Array.isArray(v) ? v : (v ? [v] : []);
      out.push(arr.length ? `${k}: [${arr.map(scalar).join(', ')}]` : `${k}: []`);
    } else {
      out.push(`${k}: ${scalar(v)}`);
    }
  }
  out.push('---');
  const b = body.replace(/\r\n?/g, '\n').replace(/^\n+/, '');
  return `${out.join('\n')}\n\n${b.endsWith('\n') || b === '' ? b : b + '\n'}`;
}
