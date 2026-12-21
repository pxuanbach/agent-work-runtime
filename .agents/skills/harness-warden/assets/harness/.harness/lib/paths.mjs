// Workspace path resolution and guarded writes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export function rootDir() {
  return path.resolve(process.env.HARNESS_ROOT || path.join(here, '..', '..'));
}

export function paths(root = rootDir()) {
  const harness = path.join(root, '.harness');
  return {
    root,
    harness,
    tasks: path.join(root, 'tasks'),
    decisions: path.join(root, 'decisions'),
    lessons: path.join(root, 'lessons'),
    masterPrompts: path.join(harness, 'master-prompts'),
    wiki: path.join(harness, 'wiki'),
    index: path.join(harness, 'wiki', 'index.md'),
    log: path.join(harness, 'wiki', 'log.md'),
    events: path.join(harness, 'events', 'events.jsonl'),
    web: path.join(harness, 'web'),
  };
}

export class ProtectedPathError extends Error {}

function pathExists(file) {
  try {
    fs.lstatSync(file);
    return true;
  } catch {
    return false;
  }
}

function assertWritable(file, root, { allowCreate = false } = {}) {
  const mp = path.resolve(paths(root).masterPrompts) + path.sep;
  const target = path.resolve(file);
  if ((target + path.sep).toLowerCase().startsWith(mp.toLowerCase())) {
    if (!allowCreate || pathExists(target)) {
      throw new ProtectedPathError(`refusing to modify protected path: ${target}`);
    }
  }
}

// Every write in the harness goes through these helpers.
export function safeWrite(file, content, root = rootDir()) {
  assertWritable(file, root, { allowCreate: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, file);
}

export function safeAppend(file, content, root = rootDir()) {
  assertWritable(file, root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, content, 'utf8');
}

export function safeUnlink(file, root = rootDir()) {
  assertWritable(file, root);
  fs.unlinkSync(file);
}
