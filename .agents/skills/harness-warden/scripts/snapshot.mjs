#!/usr/bin/env node
// Refresh the bundled harness snapshot (assets/harness/) from a live AWR workspace.
// Run it as the last step of every harness change, so init always lays down the current harness.
//
// Usage: node .agents/skills/harness-warden/scripts/snapshot.mjs [--source <workspace>] [--dry-run]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  BUNDLE_DIR, BUNDLE_MANIFEST, SEED_DIR, SEED_DECISIONS, HARNESS_PATHS,
  liveRoot, listFiles, toBundleName, sha256, parseArgs,
} from './manifest.mjs';

const opts = parseArgs(process.argv.slice(2), ['dry-run', 'help']);
if (opts.help) { console.log('Usage: snapshot.mjs [--source <workspace>] [--dry-run]'); process.exit(0); }
const source = path.resolve(typeof opts.source === 'string' ? opts.source : liveRoot());

if (!fs.existsSync(path.join(source, '.harness', 'bin', 'harness.mjs'))) {
  console.error(`error: ${source} is not an AWR workspace (.harness/bin/harness.mjs missing)`);
  process.exit(4);
}

const { files, missing } = listFiles(source);
if (missing.length) {
  console.error(`error: the source workspace is missing harness paths: ${missing.join(', ')}`);
  process.exit(1);
}

const git = spawnSync('git', ['-C', source, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' });
const dirty = spawnSync('git', ['-C', source, 'status', '--porcelain', '--', ...HARNESS_PATHS], { encoding: 'utf8' });
const entries = files.map((rel) => ({ path: rel, sha256: sha256(fs.readFileSync(path.join(source, rel))) }));

if (opts['dry-run']) {
  console.log(`Would bundle ${entries.length} files from ${source}`);
  for (const e of entries) console.log(`  ${e.path}`);
  process.exit(0);
}

fs.rmSync(BUNDLE_DIR, { recursive: true, force: true });
for (const e of entries) {
  const dest = path.join(BUNDLE_DIR, toBundleName(e.path));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(source, e.path), dest);
}

// Seed decisions: copied as-is here; init rewrites their status to `review` and drops links outside the seed set.
// A workspace that has no seed decision of its own (e.g. one installed without --seed-decisions)
// keeps the seeds already bundled, so a refresh never loses them.
const seeds = [];
const decisionsDir = path.join(source, 'decisions');
const find = (dir, id) => fs.existsSync(dir) && fs.readdirSync(dir).find((n) => n.startsWith(`${id}-`) && n.endsWith('.md'));
fs.mkdirSync(SEED_DIR, { recursive: true });
for (const id of SEED_DECISIONS) {
  const name = find(decisionsDir, id);
  if (name) {
    for (const old of fs.readdirSync(SEED_DIR).filter((n) => n.startsWith(`${id}-`))) fs.rmSync(path.join(SEED_DIR, old));
    fs.copyFileSync(path.join(decisionsDir, name), path.join(SEED_DIR, name));
    seeds.push(name);
  } else if (find(SEED_DIR, id)) {
    seeds.push(find(SEED_DIR, id));
    console.warn(`note: ${id} not in ${decisionsDir}; kept the bundled seed`);
  } else console.warn(`warning: seed decision ${id} not found in ${decisionsDir} or the bundle; skipped`);
}

const manifest = {
  generated_at: new Date().toISOString(),
  source_commit: git.status === 0 ? git.stdout.trim() : null,
  source_dirty: dirty.status === 0 ? dirty.stdout.trim().length > 0 : null,
  harness_paths: HARNESS_PATHS,
  seed_decisions: seeds,
  files: entries,
};
fs.writeFileSync(BUNDLE_MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
console.log(`Bundled ${entries.length} files and ${seeds.length} seed decision(s) from ${source}`);
console.log(`source commit: ${manifest.source_commit || 'n/a'}${manifest.source_dirty ? ' (with uncommitted harness changes)' : ''}`);
