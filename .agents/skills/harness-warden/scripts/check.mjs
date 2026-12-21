#!/usr/bin/env node
// Health and consistency check for an AWR workspace.
// Reports structure gaps, workspace validity, doc/code drift, skill format, and drift
// between the live harness and the bundled snapshot that init uses.
//
// Usage: node <skill>/scripts/check.mjs [--root <workspace>] [--tests] [--json]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  SKILL_NAME, BUNDLE_DIR, BUNDLE_MANIFEST, HARNESS_PATHS, CLI_OWNED,
  liveRoot, listFiles, readJson, sha256, parseArgs,
} from './manifest.mjs';

const opts = parseArgs(process.argv.slice(2), ['tests', 'json', 'help']);
if (opts.help) { console.log('Usage: check.mjs [--root <workspace>] [--tests] [--json]'); process.exit(0); }
const root = path.resolve(typeof opts.root === 'string' ? opts.root : liveRoot());
const errors = [];
const warnings = [];
const info = [];
const read = (rel) => { try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return null; } };

// 1. Structure
const { missing } = listFiles(root);
for (const m of missing) {
  if (m === 'README.md' && fs.existsSync(path.join(root, '.harness', 'README.md'))) continue;
  errors.push(`missing harness path: ${m}`);
}
for (const f of [...CLI_OWNED, 'tasks', 'decisions', `.agents/skills/${SKILL_NAME}/SKILL.md`]) {
  if (!fs.existsSync(path.join(root, f))) (f.startsWith('.harness/wiki') ? warnings : errors).push(`missing: ${f}${f.startsWith('.harness/wiki') ? ' (run reindex)' : ''}`);
}
// lessons/ arrived with PROMPT-009; a workspace installed earlier works without it (the CLI creates it on the first lesson).
if (!fs.existsSync(path.join(root, 'lessons'))) warnings.push('missing: lessons/ (advisory lessons, PROMPT-009; created on the first propose-lesson, or re-run init)');
{
  const via = path.join(root, '.claude', 'skills');
  const real = path.join(root, '.agents', 'skills');
  let ok = false;
  try { ok = fs.realpathSync(via) === fs.realpathSync(real); } catch {}
  if (!ok) errors.push('.claude/skills does not resolve to .agents/skills (recreate the .claude -> .agents link)');
}

const env = { ...process.env };
delete env.HARNESS_ROOT;
delete env.HARNESS_SESSION;
const cliPath = path.join(root, '.harness', 'bin', 'harness.mjs');

// 2. Workspace validity
if (fs.existsSync(cliPath)) {
  const v = spawnSync(process.execPath, [cliPath, 'validate'], { cwd: root, env, encoding: 'utf8' });
  if (v.status !== 0) errors.push(`validate failed (exit ${v.status}): ${(v.stderr || v.stdout).trim()}`);
  else info.push((v.stdout || '').trim());
}

// 3. Doc/code sync
const cliSrc = read('.harness/bin/harness.mjs') || '';
const readme = read('README.md') && /harness\.mjs/.test(read('README.md')) ? read('README.md') : (read('.harness/README.md') || '');
const protocol = read('PROTOCOL.md') || '';
const agents = read('AGENTS.md') || '';
const helpText = (cliSrc.match(/const HELP = `([\s\S]*?)`;/) || [])[1] || '';
const commands = [...new Set([...cliSrc.matchAll(/case '([a-z-]+)':/g)].map((m) => m[1]))].filter((c) => !['help', '--help'].includes(c));
for (const c of commands) {
  if (!new RegExp(`(^|\\s)${c}\\b`, 'm').test(helpText)) warnings.push(`CLI command "${c}" is handled in harness.mjs but missing from HELP`);
  if (!new RegExp(`[\`\\s]${c}[\`\\s]`).test(readme)) warnings.push(`CLI command "${c}" is not documented in README.md (CLI table)`);
}
const eventsSrc = read('.harness/lib/events.mjs') || '';
const eventTypes = [...((eventsSrc.match(/EVENT_TYPES = \[([\s\S]*?)\]/) || [])[1] || '').matchAll(/'([a-z_.]+)'/g)].map((m) => m[1]);
for (const e of eventTypes) if (!protocol.includes(`\`${e}\``)) warnings.push(`event type "${e}" (events.mjs) is not listed in PROTOCOL.md section 7`);
const exitSrc = read('.harness/lib/lifecycle.mjs') || '';
const exitCodes = [...((exitSrc.match(/export const EXIT = \{([^}]*)\}/) || [])[1] || '').matchAll(/(\d+)/g)].map((m) => m[1]);
for (const code of exitCodes) if (!new RegExp(`^\\| ${code} \\|`, 'm').test(agents)) warnings.push(`exit code ${code} (lifecycle.mjs EXIT) missing from the AGENTS.md exit-code table`);

// 4. Skills: frontmatter shape the test suite expects, anti-trigger clause, README mention
const skillsDir = path.join(root, '.agents', 'skills');
if (fs.existsSync(skillsDir)) {
  for (const name of fs.readdirSync(skillsDir).sort()) {
    const f = path.join(skillsDir, name, 'SKILL.md');
    if (!fs.existsSync(f)) continue;
    const text = fs.readFileSync(f, 'utf8');
    if (!new RegExp(`^---\\nname: ${name}\\ndescription: .+\\nversion: \\d+\\.\\d+\\.\\d+(?:\\n[a-z_]+: .+)?\\n---\\n`).test(text)) errors.push(`.agents/skills/${name}/SKILL.md: frontmatter must be name/description/version with LF line endings`);
    if (!/Do NOT use/.test(text)) errors.push(`.agents/skills/${name}/SKILL.md: description needs a "Do NOT use" anti-trigger clause`);
    if (!readme.includes(`\`${name}\``)) warnings.push(`skill ${name} is not listed in README.md (Shared skills section)`);
  }
}

// 5. Master prompts: every PROMPT file should be in index.md (the warden adds the row)
const mpDir = path.join(root, '.harness', 'master-prompts');
if (fs.existsSync(mpDir)) {
  const index = read('.harness/master-prompts/index.md') || '';
  for (const n of fs.readdirSync(mpDir).filter((n) => /^PROMPT-\d+.*\.md$/.test(n)).sort()) {
    const id = n.match(/^PROMPT-\d+/)[0];
    if (!index.includes(id)) warnings.push(`${n} is not in master-prompts/index.md (add its row; harness-warden may edit index.md)`);
    else if (new RegExp(`\\| \\[ \\] \\| ${id} `).test(index)) info.push(`${id} is listed as not yet implemented`);
  }
}

// 6. Bundle drift: does init still lay down what this workspace runs?
const manifest = readJson(BUNDLE_MANIFEST);
const drift = { modified: [], missing_in_bundle: [], removed_from_live: [] };
if (!manifest) errors.push('bundle missing: run scripts/snapshot.mjs');
else {
  const bundled = new Map(manifest.files.map((f) => [f.path, f.sha256]));
  const { files } = listFiles(root, HARNESS_PATHS);
  // Project-owned copies: init merges AGENTS.md into an awr block and moves the harness README to .harness/README.md.
  const liveHash = (f) => {
    if (f === 'README.md' && fs.existsSync(path.join(root, '.harness', 'README.md'))) return sha256(fs.readFileSync(path.join(root, '.harness', 'README.md')));
    const buf = fs.readFileSync(path.join(root, f));
    if (f === 'AGENTS.md') {
      const m = buf.toString('utf8').match(/<!-- awr:begin[^>]*-->\n([\s\S]*?)\n<!-- awr:end -->/);
      if (m) return sha256(Buffer.from(m[1].trimEnd()));
    }
    return sha256(buf);
  };
  const bundledHash = (f) => (f === 'AGENTS.md' && /awr:begin/.test(read('AGENTS.md') || '')
    ? sha256(Buffer.from(fs.readFileSync(path.join(BUNDLE_DIR, 'AGENTS.md'), 'utf8').trimEnd()))
    : bundled.get(f));
  for (const f of files) {
    if (!bundled.has(f)) drift.missing_in_bundle.push(f);
    else if (bundledHash(f) !== liveHash(f)) drift.modified.push(f);
  }
  for (const f of bundled.keys()) if (!files.includes(f)) drift.removed_from_live.push(f);
  const n = drift.modified.length + drift.missing_in_bundle.length + drift.removed_from_live.length;
  if (n) warnings.push(`bundle is stale: ${n} harness file(s) differ from assets/harness (run scripts/snapshot.mjs after the change is verified)`);
  info.push(`bundle generated ${manifest.generated_at} from ${manifest.source_commit || 'n/a'}${manifest.source_dirty ? ' (dirty)' : ''}`);
}

// 7. Tests (optional, slower)
let tests = null;
if (opts.tests) {
  const t = spawnSync(process.execPath, ['--test', '.harness/tests/*.test.mjs'], { cwd: root, env, encoding: 'utf8' });
  tests = { code: t.status, summary: (t.stdout || '').trim().split(/\r?\n/).slice(-8).join('\n') };
  if (t.status !== 0) errors.push(`test suite failed (exit ${t.status})`);
}

const result = { root, ok: errors.length === 0, errors, warnings, info, drift, tests };
if (opts.json) console.log(JSON.stringify(result, null, 2));
else {
  const out = [`AWR harness check: ${root}`, `errors ${errors.length}, warnings ${warnings.length}`];
  if (errors.length) out.push('', 'Errors:', ...errors.map((e) => `  - ${e}`));
  if (warnings.length) out.push('', 'Warnings:', ...warnings.map((e) => `  - ${e}`));
  for (const [k, list] of Object.entries(drift)) if (list.length) out.push('', `Bundle drift (${k.replace(/_/g, ' ')}):`, ...list.map((f) => `  ${f}`));
  if (info.length) out.push('', 'Info:', ...info.map((e) => `  ${e}`));
  if (tests) out.push('', `tests: exit ${tests.code}`, `  ${tests.summary.replace(/\n/g, '\n  ')}`);
  console.log(out.join('\n'));
}
process.exit(errors.length ? 1 : 0);
