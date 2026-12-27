import { spawn } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { brief, parseReply, prompt } from '../core/brief.js';
import { practice } from '../core/host.js';

const LIMIT = 30 * 60e3;       // a local run may take half an hour
const WEB_LIMIT = 4.5 * 60e3;  // a web agent must answer within this

function folderFor(b, dir) {
  if (b.agent.runner.folder) {
    const f = resolve(b.agent.runner.folder);
    let ok = false; try { ok = statSync(f).isDirectory(); } catch {}
    if (!ok) throw new Error(`The folder ${f} does not exist.`);
    return f;
  }
  const f = join(dir, 'work', b.company.id, b.agent.id);
  mkdirSync(f, { recursive: true });
  return f;
}

/** Runs a program with the prompt on stdin. Returns a stop function. */
function program(cmd, args, { cwd, input, env, shell, onLine, onErr, onEnd }) {
  const p = spawn(cmd, args, { cwd, shell, env: { ...process.env, ...env }, stdio: 'pipe', detached: process.platform !== 'win32' });
  const kill = () => {
    if (p.exitCode !== null || p.signalCode) return;
    const send = (s) => { try { process.platform === 'win32' ? p.kill(s) : process.kill(-p.pid, s); } catch {} };
    send('SIGTERM'); setTimeout(() => { if (p.exitCode === null && !p.signalCode) send('SIGKILL'); }, 5000).unref();
  };
  let ended = false, late = false, err = '';
  const end = (code, problem) => { if (!ended) { ended = true; clearTimeout(timer); onEnd(code, late ? 'Stopped after 30 minutes.' : problem || err.trim().slice(-1500)); } };
  const timer = setTimeout(() => { late = true; kill(); }, LIMIT);
  createInterface({ input: p.stdout }).on('line', onLine);
  createInterface({ input: p.stderr }).on('line', (l) => { err = `${err}${l}\n`.slice(-4000); onErr?.(l); });
  p.on('error', (e) => end(1, e.code === 'ENOENT' ? `“${cmd}” is not installed, or not on the PATH.` : e.message));
  p.on('close', (code) => end(code ?? 1));
  p.stdin.on('error', () => {});
  p.stdin.end(input);
  return kill;
}

const doing = (c, cwd) => {
  const i = c.input || {}, what = i.file_path || i.path || i.pattern || i.query || i.url || i.description || '';
  const short = String(what).replace(`${cwd}/`, '');
  return `${({ Read: 'Reading', Edit: 'Editing', Write: 'Writing', Glob: 'Looking for', Grep: 'Searching for', WebSearch: 'Searching the web for', WebFetch: 'Opening', Bash: 'Running' })[c.name] || `Using ${c.name}`} ${short}`.trim();
};

export function claudeArgs(b) {
  const r = b.agent.runner, args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', r.access === 'edit' ? 'acceptEdits' : 'default', '--allowedTools=Read,Glob,Grep,WebSearch,WebFetch'];
  if (r.model) args.push('--model', r.model);
  if (b.task.session) args.push('--resume', b.task.session);
  if (Number.isFinite(b.left)) args.push('--max-budget-usd', Math.max(0.01, b.left).toFixed(2));
  return args;
}

function claude(engine, id, b, { dir, bin }) {
  let result = null, session;
  const cwd = folderFor(b, dir);
  return program(bin, claudeArgs(b), {
    cwd, input: prompt(b),
    onLine(line) {
      let m; try { m = JSON.parse(line); } catch { return; }
      if (m.session_id) session = m.session_id;
      if (m.type === 'assistant') for (const c of m.message?.content || []) {
        if (c.type === 'text' && c.text.trim()) engine.step(id, { say: c.text.trim().split('\n')[0] });
        if (c.type === 'tool_use') engine.step(id, { say: doing(c, cwd) });
      }
      if (m.type === 'result') result = m;
    },
    onEnd(code, err) {
      const cost = Number(result?.total_cost_usd) || 0;
      if (result && !result.is_error && result.subtype === 'success') {
        try { engine.finish(id, { ...parseReply(result.result), cost, session }); return; } catch (e) { err = e.message; }
      }
      // Failed work still costs money, so record it before reporting the problem.
      if (cost) engine.step(id, { cost });
      engine.fail(id, err || (typeof result?.result === 'string' && result.result) || result?.subtype || `Claude Code stopped with code ${code}.`);
    },
  });
}

function command(engine, id, b, { dir }) {
  let out = '';
  return program(b.agent.runner.command, [], {
    shell: true, cwd: folderFor(b, dir), input: prompt(b),
    env: { AC_PAPERCLIP_TASK: b.task.key, AC_PAPERCLIP_TITLE: b.task.title, AC_PAPERCLIP_AGENT: b.agent.name },
    onLine(l) { if (out.length < 200000) out += `${l}\n`; },
    onErr(l) { if (l.trim()) engine.step(id, { say: l.trim() }); },
    onEnd(code, err) {
      if (code !== 0) return engine.fail(id, err || `The command stopped with code ${code}.`);
      try { engine.finish(id, parseReply(out)); } catch (e) { engine.fail(id, e.message); }
    },
  });
}

function webhook(engine, id, b) {
  const r = b.agent.runner, stop = new AbortController(), timer = setTimeout(() => stop.abort(new Error('No answer within four and a half minutes.')), WEB_LIMIT);
  (async () => {
    const token = r.tokenEnv && process.env[r.tokenEnv];
    if (r.tokenEnv && !token) throw new Error(`The environment variable ${r.tokenEnv} is not set.`);
    engine.step(id, { say: `Sent to ${new URL(r.url).host}` });
    // No redirects: the token must only reach the address you entered.
    const res = await fetch(r.url, { method: 'POST', redirect: 'error', signal: stop.signal, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ prompt: prompt(b), run: id, session: b.task.session, agent: { name: b.agent.name, role: b.agent.role }, task: { key: b.task.key, title: b.task.title, details: b.task.details } }) });
    const body = await res.text();
    if (!res.ok) throw new Error(`The address answered ${res.status}. ${body.slice(0, 300)}`);
    if (!(res.headers.get('content-type') || '').includes('json')) return engine.finish(id, parseReply(body));
    const j = JSON.parse(body);
    engine.finish(id, { summary: j.summary, question: j.question, options: j.options, tasks: j.tasks, hires: j.hires, cost: Number(j.cost) || 0, session: typeof j.session === 'string' ? j.session : undefined });
  })().catch((e) => engine.fail(id, e.cause?.message || e.message)).finally(() => clearTimeout(timer));
  return () => stop.abort(new Error('Stopped.'));
}

/** Starts the real work for a run. Any setup problem becomes a failed run, never a crash. */
export function start(engine, id, opts) {
  try {
    const b = brief(engine, id), type = b.agent.runner.type;
    if (type === 'claude') return claude(engine, id, b, opts);
    if (type === 'command') return command(engine, id, b, opts);
    if (type === 'webhook') return webhook(engine, id, b);
    return practice(engine, id, { pace: opts.pace });
  } catch (e) { engine.fail(id, e.message); return () => {}; }
}
