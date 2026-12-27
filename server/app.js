import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Engine } from '../core/engine.js';
import { sample } from '../core/sample.js';
import { start } from './runners.js';
import { openStore } from './store.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

export function createApp({ dir, bin = 'claude', pace, every = 5000 }) {
  const store = openStore(dir), listeners = new Set(), active = new Map();
  let ping = null, kicking = false, again = false;
  const engine = new Engine({
    data: store.load(),
    onCommit(changes) {
      store.save(changes);
      ping ??= setTimeout(() => { ping = null; for (const r of listeners) r.write('data: changed\n\n'); }, 120);
      setImmediate(kick);
    },
  });
  engine.recover();

  /** Stops work the engine has ended, then starts whatever is ready. */
  function kick() {
    if (closed) return;
    if (kicking) { again = true; return; }
    kicking = true;
    try {
      for (const [id, stop] of active) if (!engine.live(id)) { active.delete(id); stop(); }
      for (const run of engine.tick()) active.set(run.id, start(engine, run.id, { dir, bin, pace }));
    } catch (e) { console.error('AC-Paperclip could not start work:', e); } finally { kicking = false; }
    if (again) { again = false; setImmediate(kick); }
  }
  let closed = false;
  const timer = setInterval(kick, every);
  setImmediate(kick);

  const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  const body = async (req) => {
    let s = '';
    for await (const c of req) { s += c; if (s.length > 2e6) throw Object.assign(new Error('That is too large.'), { code: 413 }); }
    try { return JSON.parse(s || '{}') || {}; } catch { throw Object.assign(new Error('That was not valid JSON.'), { code: 400 }); }
  };

  const server = http.createServer(async (req, res) => {
    try {
      // Agents can run programs on this computer, so other websites must never reach this API.
      const host = (req.headers.host || '').replace(/:\d+$/, '');
      if (!LOCAL.has(host)) return json(res, 403, { error: 'Open AC-Paperclip at localhost.' });
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Requests from other sites are refused.' });
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, engine.state(url.searchParams.get('company')));
        if (req.method === 'GET' && url.pathname === '/api/setup') return execFile(bin, ['--version'], { timeout: 8000 }, (e, out) => json(res, 200, { claude: e ? null : out.trim() }));
        if (req.method === 'GET' && url.pathname === '/api/live') {
          res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write(': hello\n\n');
          listeners.add(res); req.on('close', () => listeners.delete(res)); return;
        }
        if (req.method !== 'POST') return json(res, 404, { error: 'Not found.' });
        if (!(req.headers['content-type'] || '').startsWith('application/json')) return json(res, 415, { error: 'Send JSON.' });
        const b = await body(req);
        if (url.pathname === '/api/do') return json(res, 200, engine.do(String(b.cmd), b.company, b.args));
        if (url.pathname === '/api/sample') {
          const d = sample(), id = Object.keys(d.companies)[0];
          if (!engine.db.companies.has(id)) engine.transaction(() => { for (const [k, rows] of Object.entries(d)) for (const r of Object.values(rows)) engine.add(k, r); });
          return json(res, 200, { companyId: id });
        }
        return json(res, 404, { error: 'Not found.' });
      }
      const rel = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, '');
      const base = rel.startsWith(`core${sep}`) ? ROOT : join(ROOT, 'web');
      const file = join(base, rel || 'index.html');
      if (!file.startsWith(base + (base.endsWith(sep) ? '' : sep)) || !TYPES[extname(file)]) return json(res, 404, { error: 'Not found.' });
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
        'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'" });
      res.end(data);
    } catch (e) {
      if (e.code === 'ENOENT') return json(res, 404, { error: 'Not found.' });
      const known = Number.isInteger(e.code);
      if (!known) console.error(e);
      if (!res.headersSent) json(res, known ? e.code : 500, { error: known ? e.message : 'Something went wrong in AC-Paperclip. Nothing was changed.' });
    }
  });
  return {
    engine, server,
    close() { closed = true; clearInterval(timer); clearTimeout(ping); for (const stop of active.values()) stop(); for (const r of listeners) r.end(); server.close(); server.closeAllConnections(); store.close(); },
  };
}
