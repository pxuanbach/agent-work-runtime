// Shared definitions for the harness-warden scripts: what the AWR harness is made of,
// where the bundled snapshot lives, and small file helpers. No external dependencies.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const SKILL_DIR = path.resolve(path.dirname(fs.realpathSync(fileURLToPath(import.meta.url))), '..');
export const BUNDLE_DIR = path.join(SKILL_DIR, 'assets', 'harness');
export const SEED_DIR = path.join(SKILL_DIR, 'assets', 'seed-decisions');
export const BUNDLE_MANIFEST = path.join(BUNDLE_DIR, 'MANIFEST.json');
export const SKILL_NAME = 'harness-warden';

// The workspace that holds this skill: <root>/.agents/skills/harness-warden
export function liveRoot() {
  return path.resolve(SKILL_DIR, '..', '..', '..');
}

// Paths (relative to the workspace root, POSIX separators) that make up the harness.
// Directories are copied recursively. Everything else in a workspace is project data.
export const HARNESS_PATHS = [
  '.harness/bin',
  '.harness/lib',
  '.harness/server.mjs',
  '.harness/web',
  '.harness/tests',
  '.harness/wiki/SCHEMA.md',
  '.harness/master-prompts',
  'AGENTS.md',
  'PROTOCOL.md',
  'README.md',
  '.agents/skills/awr-humanizer',
  '.agents/skills/awr-task',
  '.agents/skills/awr-plan',
  '.agents/skills/awr-daily',
  '.agents/skills/awr-work',
];

// Seed decisions shipped with the bundle. init lays them down only with --seed-decisions, always in `review`.
export const SEED_DECISIONS = ['D-0001', 'D-0002'];

// Files the CLI owns; never bundled, never copied, never hand-edited.
export const CLI_OWNED = ['.harness/wiki/index.md', '.harness/wiki/log.md', '.harness/events/events.jsonl'];

export const GITIGNORE_LINES = ['*.tmp-*', 'node_modules/', '.temp/', '.agents/settings.local.json', '.claude/settings.local.json'];

// Bundled SKILL.md files are renamed so agents never discover them as duplicate skills.
export const toBundleName = (rel) => (path.posix.basename(rel) === 'SKILL.md' ? `${rel}.tmpl` : rel);
export const fromBundleName = (rel) => (rel.endsWith('/SKILL.md.tmpl') ? rel.slice(0, -'.tmpl'.length) : rel);

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
export const posix = (p) => p.split(path.sep).join('/');

// List files (relative POSIX paths) under root for the given entries. Missing entries are reported, not thrown.
export function listFiles(root, entries = HARNESS_PATHS) {
  const files = [];
  const missing = [];
  const walk = (rel) => {
    const abs = path.join(root, rel);
    let st;
    try { st = fs.statSync(abs); } catch { missing.push(rel); return; }
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(abs).sort()) {
        if (name.includes('.tmp-')) continue;
        walk(path.posix.join(rel, name));
      }
    } else files.push(rel);
  };
  for (const e of entries) walk(e);
  return { files, missing };
}

export function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

export function parseArgs(argv, bools = []) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { opts._.push(a); continue; }
    const eq = a.indexOf('=');
    if (eq > -1) { opts[a.slice(2, eq)] = a.slice(eq + 1); continue; }
    const key = a.slice(2);
    if (bools.includes(key) || argv[i + 1] === undefined || argv[i + 1].startsWith('--')) opts[key] = true;
    else opts[key] = argv[++i];
  }
  return opts;
}
