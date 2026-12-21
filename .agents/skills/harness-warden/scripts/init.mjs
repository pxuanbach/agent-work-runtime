#!/usr/bin/env node
// Lay down the AWR harness in a workspace from the bundled snapshot (assets/harness/).
// Never overwrites project data, CLI-owned files, or existing master prompts.
//
// Usage:
//   node <skill>/scripts/init.mjs --target <dir> [--seed-decisions] [--force] [--run-tests] [--dry-run] [--json]
//
//   --seed-decisions  also add D-0001/D-0002 (how tasks/decisions are managed) in `review` status
//   --force           overwrite harness files that differ from the bundle (upgrade). Never touches
//                     tasks/, decisions/, lessons/, events, wiki index/log, or existing master prompts.
//   --run-tests       run the harness test suite in the target after init
//   --dry-run         print the plan, write nothing
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  SKILL_DIR, SKILL_NAME, BUNDLE_DIR, BUNDLE_MANIFEST, SEED_DIR, GITIGNORE_LINES,
  liveRoot, fromBundleName, toBundleName, readJson, sha256, parseArgs,
} from './manifest.mjs';

const opts = parseArgs(process.argv.slice(2), ['seed-decisions', 'force', 'run-tests', 'dry-run', 'json', 'help']);
if (opts.help || typeof opts.target !== 'string') {
  console.log('Usage: init.mjs --target <dir> [--seed-decisions] [--force] [--run-tests] [--dry-run] [--json]');
  process.exit(opts.help ? 0 : 2);
}

const target = path.resolve(opts.target);
const dry = !!opts['dry-run'];
const force = !!opts.force;
const report = { target, dry_run: dry, created: [], updated: [], unchanged: [], conflicts: [], protected: [], notes: [], checks: {} };
const rel = (p) => path.relative(target, p).split(path.sep).join('/');

const manifest = readJson(BUNDLE_MANIFEST);
if (!manifest) {
  console.error(`error: bundle missing (${BUNDLE_MANIFEST}). Run scripts/snapshot.mjs in a workspace that has the harness.`);
  process.exit(4);
}
const same = (a, b) => { try { return fs.realpathSync(a) === fs.realpathSync(b); } catch { return false; } };
if (same(target, liveRoot()) && fs.existsSync(path.join(target, '.harness', 'bin', 'harness.mjs'))) {
  console.error(`error: ${target} is the workspace this skill is bundled from. Use check.mjs to inspect it; init is for other workspaces.`);
  process.exit(3);
}

function write(dest, buf, kind) {
  if (!dry) { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, buf); }
  report[kind].push(rel(dest));
}

// Copy one bundled file to dest following the overwrite rules.
function place(src, dest) {
  const buf = fs.readFileSync(src);
  if (!fs.existsSync(dest)) return write(dest, buf, 'created');
  if (sha256(fs.readFileSync(dest)) === sha256(buf)) return report.unchanged.push(rel(dest));
  if (force) return write(dest, buf, 'updated');
  report.conflicts.push(rel(dest));
}

const AWR_BEGIN = '<!-- awr:begin (managed by harness-warden) -->';
const AWR_END = '<!-- awr:end -->';

for (const { path: p } of manifest.files) {
  const src = path.join(BUNDLE_DIR, toBundleName(p));
  const dest = path.join(target, fromBundleName(p));

  if (p.startsWith('.harness/master-prompts/') && fs.existsSync(dest)) {
    // Existing master prompts are immutable, even under --force.
    if (sha256(fs.readFileSync(dest)) === sha256(fs.readFileSync(src))) report.unchanged.push(p);
    else report.protected.push(p);
    continue;
  }

  if (p === 'AGENTS.md' && fs.existsSync(dest)) {
    // Merge into the project's own AGENTS.md inside a marked block instead of replacing it.
    const mine = fs.readFileSync(dest, 'utf8');
    const block = `${AWR_BEGIN}\n${fs.readFileSync(src, 'utf8').trimEnd()}\n${AWR_END}\n`;
    if (mine.includes(block)) { report.unchanged.push(p); continue; }
    const start = mine.indexOf(AWR_BEGIN);
    if (start === -1) {
      if (/Workspace Work Runtime|harness\.mjs/.test(mine)) { report.conflicts.push(`${p} (has harness text outside the awr block; merge by hand)`); continue; }
      write(dest, `${mine.trimEnd()}\n\n${block}`, 'updated');
      report.notes.push('AGENTS.md existed: the harness boot protocol was appended inside an awr block.');
    } else if (force) {
      const end = mine.indexOf(AWR_END, start);
      write(dest, mine.slice(0, start) + block.trimEnd() + mine.slice(end + AWR_END.length), 'updated');
    } else report.conflicts.push(`${p} (awr block differs)`);
    continue;
  }

  if (p === 'README.md' && fs.existsSync(dest) && sha256(fs.readFileSync(dest)) !== sha256(fs.readFileSync(src))) {
    // Keep the project's README; the harness README goes next to the harness.
    place(src, path.join(target, '.harness', 'README.md'));
    report.notes.push('README.md belongs to the project: harness README written to .harness/README.md.');
    continue;
  }

  place(src, dest);
}

// This skill itself, so the new workspace can manage (and init) harnesses too.
const selfDest = path.join(target, '.agents', 'skills', SKILL_NAME);
if (!same(SKILL_DIR, selfDest)) {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !(dir === SKILL_DIR && e.name === 'evals')).flatMap((e) => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
  for (const f of walk(SKILL_DIR)) place(f, path.join(selfDest, path.relative(SKILL_DIR, f)));
}

// Empty project data and CLI-owned files.
for (const keep of ['tasks/.gitkeep', 'decisions/.gitkeep', 'lessons/.gitkeep', '.harness/events/events.jsonl']) {
  const f = path.join(target, keep);
  if (!fs.existsSync(f)) write(f, '', 'created');
}

// .gitignore entries.
{
  const f = path.join(target, '.gitignore');
  const cur = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  const have = new Set(cur.split(/\r?\n/).map((l) => l.trim()));
  const add = GITIGNORE_LINES.filter((l) => !have.has(l));
  if (add.length) write(f, `${cur}${cur && !cur.endsWith('\n') ? '\n' : ''}${add.join('\n')}\n`, cur ? 'updated' : 'created');
}

// .claude -> .agents, so every agent sees the same skills.
{
  const claude = path.join(target, '.claude');
  const agents = path.join(target, '.agents');
  // Relative symlink first, so the link survives in other clones. Windows without symlink rights
  // falls back to a junction, which stores an absolute path: recreate it after moving the folder.
  const link = (from, to) => {
    if (dry) return true;
    try { fs.symlinkSync(path.relative(path.dirname(from), to), from, 'dir'); return true; }
    catch (e) {
      if (process.platform === 'win32') {
        try { fs.symlinkSync(to, from, 'junction'); report.notes.push(`${rel(from)} is a junction (absolute path; symlinks need Developer Mode). Recreate it after moving or cloning the workspace.`); return true; }
        catch (e2) { e = e2; }
      }
      report.notes.push(`could not link ${rel(from)} -> ${rel(to)}: ${e.message}`); return false;
    }
  };
  let st = null;
  try { st = fs.lstatSync(claude); } catch {}
  if (!st) { if (link(claude, agents)) report.created.push('.claude -> .agents'); }
  else if (same(claude, agents)) report.unchanged.push('.claude -> .agents');
  else {
    // A real .claude folder (project settings) exists: link only the skills folder.
    const skills = path.join(claude, 'skills');
    if (!fs.existsSync(skills)) { if (link(skills, path.join(agents, 'skills'))) report.created.push('.claude/skills -> .agents/skills'); }
    else if (same(skills, path.join(agents, 'skills'))) report.unchanged.push('.claude/skills -> .agents/skills');
    else report.conflicts.push('.claude/skills (a real folder; agents reading .claude will not see the awr skills; merge or relink by hand)');
  }
}

// Seed decisions, always in `review`: a human approves them in the web control plane.
if (opts['seed-decisions']) {
  const seeds = fs.existsSync(SEED_DIR) ? fs.readdirSync(SEED_DIR).filter((n) => n.endsWith('.md')) : [];
  const decisionsDir = path.join(target, 'decisions');
  const existing = fs.existsSync(decisionsDir) ? fs.readdirSync(decisionsDir) : [];
  const seedIds = seeds.map((n) => n.slice(0, 6));
  const now = new Date();
  const off = -now.getTimezoneOffset();
  const pad = (n) => String(Math.abs(n)).padStart(2, '0');
  const iso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}${off >= 0 ? '+' : '-'}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
  for (const name of seeds) {
    const id = name.slice(0, 6);
    if (existing.some((n) => n.startsWith(`${id}-`))) { report.notes.push(`seed ${id} skipped: ${id} already exists in decisions/`); continue; }
    let text = fs.readFileSync(path.join(SEED_DIR, name), 'utf8');
    text = text.replace(/^status: .*$/m, 'status: review')
      .replace(/^created_at: .*$/m, `created_at: ${iso}`)
      .replace(/^updated_at: .*$/m, `updated_at: ${iso}`)
      .replace(/^links: \[(.*)\]$/m, (_, l) => `links: [${l.split(',').map((s) => s.trim()).filter((x) => seedIds.includes(x)).join(', ')}]`)
      .replace(/^depends_on: \[.*\]$/m, 'depends_on: []');
    write(path.join(decisionsDir, name), text, 'created');
  }
  report.notes.push('Seed decisions are in `review`: approve or deprecate them in the web control plane (node .harness/server.mjs).');
}

// Post-checks: regenerate the wiki, validate, optionally run the suite.
if (!dry) {
  const env = { ...process.env };
  delete env.HARNESS_ROOT;
  delete env.HARNESS_SESSION;
  const cli = (...args) => spawnSync(process.execPath, [path.join(target, '.harness', 'bin', 'harness.mjs'), ...args], { cwd: target, env, encoding: 'utf8' });
  const r = cli('reindex');
  report.checks.reindex = { code: r.status, out: (r.stdout || r.stderr).trim() };
  const v = cli('validate');
  report.checks.validate = { code: v.status, out: (v.stdout || v.stderr).trim() };
  const b = cli('boot', '--json');
  report.checks.boot = { code: b.status };
  if (opts['run-tests']) {
    const t = spawnSync(process.execPath, ['--test', '.harness/tests/*.test.mjs'], { cwd: target, env, encoding: 'utf8' });
    const tail = (t.stdout || '').trim().split(/\r?\n/).slice(-8).join('\n');
    report.checks.tests = { code: t.status, summary: tail };
  }
}

const failed = Object.values(report.checks).some((c) => c.code !== 0);
if (opts.json) console.log(JSON.stringify(report, null, 2));
else {
  const out = [`AWR harness init -> ${target}${dry ? ' (dry run)' : ''}`];
  out.push(`created ${report.created.length}, updated ${report.updated.length}, unchanged ${report.unchanged.length}`);
  if (report.conflicts.length) out.push('', 'Conflicts (left untouched; review, then re-run with --force or merge by hand):', ...report.conflicts.map((c) => `  ${c}`));
  if (report.protected.length) out.push('', 'Existing master prompts differ from the bundle (immutable, left as is):', ...report.protected.map((c) => `  ${c}`));
  if (report.notes.length) out.push('', 'Notes:', ...report.notes.map((n) => `  ${n}`));
  for (const [k, c] of Object.entries(report.checks)) out.push('', `${k}: exit ${c.code}${c.out ? `\n  ${c.out.replace(/\n/g, '\n  ')}` : ''}${c.summary ? `\n  ${c.summary.replace(/\n/g, '\n  ')}` : ''}`);
  console.log(out.join('\n'));
}
process.exit(failed ? 1 : report.conflicts.length ? 3 : 0);
