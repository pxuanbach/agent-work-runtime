// Local human control plane: static web UI + JSON API over tasks/ and decisions/.
// Start: node .harness/server.mjs [--port N]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { loadAll, meta, taskCadence } from './lib/store.mjs';
import { validate } from './lib/validate.mjs';
import { metrics } from './lib/metrics.mjs';
import { reindex } from './lib/wiki.mjs';
import { readEvents } from './lib/events.mjs';
import { EXIT, HarnessError, createTask, archiveTask, approveDecision, deprecateDecision, approveLesson, deprecateLesson, promoteLesson } from './lib/lifecycle.mjs';
import { rootDir, paths } from './lib/paths.mjs';
import { buildGoal } from './lib/goal.mjs';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const HTTP_FOR = { [EXIT.USAGE]: 400, [EXIT.GATE]: 409, [EXIT.NOT_FOUND]: 404, [EXIT.INVALID]: 422 };
const IMG_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif' };
const ID_PARAM = /^(T|D|L)-\d{4}$/;
const WEB_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'web');

function send(res, status, body, type = 'application/json; charset=utf-8') {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 1e6) { reject(new HarnessError(EXIT.USAGE, 'body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new HarnessError(EXIT.USAGE, 'invalid JSON body')); }
    });
    req.on('error', reject);
  });
}

function serveStatic(res, webDir, urlPath) {
  const rel = decodeURIComponent(urlPath === '/' ? '/index.html' : urlPath);
  const file = path.resolve(webDir, '.' + rel);
  if (!file.startsWith(path.resolve(webDir) + path.sep)) return send(res, 403, { error: 'forbidden' });
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { error: 'not found' });
  send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
}

// Read-only, task-scoped image files: /api/tasks/<T-ID>/files/<path relative to tasks/<T-ID>/>.
// The raw URL is checked first because new URL() silently collapses ".." segments.
function serveTaskFile(req, res, root, id, rawRest) {
  const bad = (m = 'forbidden') => send(res, 403, { error: m });
  if (/\.\.|%2e|%2f|%5c|%00|\\/i.test(rawRest)) return bad();
  let rel;
  try { rel = decodeURIComponent(rawRest.split('?')[0]); } catch { return bad(); }
  if (!rel || rel.includes('\0') || rel.includes('\\') || rel.split('/').some((p) => p === '..' || p === '')) return bad();
  const mime = IMG_MIME[path.extname(rel).toLowerCase()];
  if (!mime) return bad('file type not served');
  const dir = path.join(paths(root).tasks, id);
  const file = path.resolve(dir, rel);
  const inside = (base, f) => { const r = path.relative(base, f); return r && !r.startsWith('..') && !path.isAbsolute(r); };
  if (!inside(dir, file)) return bad();
  let real, realDir;
  try { realDir = fs.realpathSync(dir); real = fs.realpathSync(file); } catch { return send(res, 404, { error: 'not found' }); }
  if (!inside(realDir, real)) return bad();
  if (!fs.statSync(real).isFile()) return send(res, 404, { error: 'not found' });
  res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
  res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(real));
}

export function createServer({ root = rootDir() } = {}) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const host = String(req.headers.host || '').replace(/:\d+$/, '');
      if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return send(res, 403, { error: 'local access only' });

      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method not allowed' });
        return serveStatic(res, WEB_DIR, url.pathname);
      }

      const fm = req.url.match(/^\/api\/tasks\/(T-\d{4})\/files\/(.*)$/);
      if (fm) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method not allowed' });
        return serveTaskFile(req, res, root, fm[1], fm[2]);
      }
      if (/^\/api\/tasks\/[^/]+\/files(\/|$)/i.test(req.url)) return send(res, 403, { error: 'forbidden' });

      if (req.method === 'POST' && !String(req.headers['content-type'] || '').includes('application/json')) {
        return send(res, 415, { error: 'POST requires Content-Type: application/json' });
      }

      if (req.method === 'GET' && url.pathname === '/api/state') {
        const state = loadAll(root);
        const v = validate(root, state);
        return send(res, 200, { tasks: state.tasks.map(meta), decisions: state.decisions.map(meta), lessons: state.lessons.map(meta), validation: v });
      }
      if (req.method === 'GET' && url.pathname === '/api/metrics') return send(res, 200, metrics(root));
      if (req.method === 'GET' && url.pathname === '/api/events') {
        const ev = readEvents(root); return send(res, 200, { events: ev.slice(-50).reverse() });
      }
      let m;
      if (req.method === 'GET' && (m = url.pathname.match(/^\/api\/item\/([^/]+)$/))) {
        if (!ID_PARAM.test(m[1])) return send(res, 400, { error: 'invalid id' });
        const state = loadAll(root);
        const it = state.byId.get(m[1]);
        if (!it) return send(res, 404, { error: `no item ${m[1]}` });
        let runs;
        if (it.type === 'task' && taskCadence(it) === 'daily') {
          const runsDir = path.join(it._dir, 'runs');
          if (fs.existsSync(runsDir)) {
            runs = fs.readdirSync(runsDir)
              .filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f))
              .sort()
              .reverse()
              .slice(0, 14)
              .map((f) => ({ date: f.slice(0, 10), file: `tasks/${it.id}/runs/${f}`, content: fs.readFileSync(path.join(runsDir, f), 'utf8') }));
          }
        }
        return send(res, 200, { ...meta(it), ...(it.type === 'task' ? { cadence: taskCadence(it) } : {}), body: it._body, file: it._rel, ...(it.type === 'task' ? { goal: buildGoal(it, state) } : {}), ...(runs?.length ? { runs } : {}) });
      }
      if (req.method === 'POST' && url.pathname === '/api/tasks') {
        const b = await readJson(req);
        return send(res, 201, createTask({ ...b, actor: 'web' }, root));
      }
      // Closing a task that will not be finished is a human-only action; the CLI refuses it.
      if (req.method === 'POST' && (m = url.pathname.match(/^\/api\/tasks\/([^/]+)\/archive$/))) {
        if (!/^T-\d{4}$/.test(m[1])) return send(res, 400, { error: 'invalid id' });
        const b = await readJson(req);
        return send(res, 200, archiveTask(m[1], { reason: b?.reason, actor: 'web' }, root));
      }
      if (req.method === 'POST' && (m = url.pathname.match(/^\/api\/decisions\/([^/]+)\/(approve|deprecate)$/))) {
        if (!ID_PARAM.test(m[1])) return send(res, 400, { error: 'invalid id' });
        const fn = m[2] === 'approve' ? approveDecision : deprecateDecision;
        return send(res, 200, fn(m[1], { actor: 'web' }, root));
      }
      // Lessons are advisory knowledge; approving, retiring or promoting one is a human-only action, like decisions.
      if (req.method === 'POST' && (m = url.pathname.match(/^\/api\/lessons\/([^/]+)\/(approve|deprecate|promote)$/))) {
        if (!ID_PARAM.test(m[1])) return send(res, 400, { error: 'invalid id' });
        const fn = { approve: approveLesson, deprecate: deprecateLesson, promote: promoteLesson }[m[2]];
        return send(res, 200, fn(m[1], { actor: 'web' }, root));
      }
      if (req.method === 'POST' && url.pathname === '/api/reindex') {
        const r = reindex(root); return send(res, 200, { ...r, validation: validate(root) });
      }
      return send(res, 404, { error: 'unknown endpoint' });
    } catch (e) {
      if (e instanceof HarnessError) return send(res, HTTP_FOR[e.code] || 400, { error: e.message, details: e.details });
      return send(res, 500, { error: String(e && e.message || e) });
    }
  });
}

export function start({ port = Number(process.env.HARNESS_PORT) || 4317, host = '127.0.0.1', root = rootDir(), quiet = false } = {}) {
  reindex(root);
  const server = createServer({ root });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      if (!quiet) process.stdout.write(`Control plane running at http://localhost:${addr.port}/  (workspace: ${root})\n`);
      resolve(server);
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const i = process.argv.indexOf('--port');
  start({ port: i > -1 ? Number(process.argv[i + 1]) : undefined }).catch((e) => { process.stderr.write(`error: ${e.message}\n`); process.exitCode = 1; });
}
