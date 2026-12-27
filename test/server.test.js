import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { createApp } from '../server/app.js';
import { openStore } from '../server/store.js';

const dir = mkdtempSync(join(tmpdir(), 'ac-paperclip-')), fake = join(dir, 'claude');
writeFileSync(fake, `#!/usr/bin/env node
let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{
require('fs').writeFileSync(${JSON.stringify(join(dir, 'seen.json'))},JSON.stringify({args:process.argv.slice(2),prompt:s}));
const p=o=>console.log(JSON.stringify(o));
p({type:'system',subtype:'init',session_id:'sess-1'});
p({type:'assistant',message:{content:[{type:'tool_use',name:'Read',input:{file_path:'a.txt'}}]}});
if(/explode/.test(s)){p({type:'result',subtype:'error_max_budget_usd',is_error:true,total_cost_usd:0.2,session_id:'sess-1'});process.exit(1)}
p({type:'result',subtype:'success',is_error:false,result:'All done',total_cost_usd:0.25,session_id:'sess-1'})})`);
chmodSync(fake, 0o755);

let app = createApp({ dir: join(dir, 'data'), bin: fake, pace: 5, every: 50 });
await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
let base = `http://127.0.0.1:${app.server.address().port}`;
after(() => app.close());
const call = async (cmd, company, args, headers = {}) => {
  const r = await fetch(`${base}/api/do`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ cmd, company, args }) });
  return { status: r.status, ...(await r.json()) };
};
const state = (c) => fetch(`${base}/api/state?company=${c}`).then((r) => r.json());
const until = async (fn) => { for (let i = 0; i < 200; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 30)); } throw new Error('Timed out'); };
const team = async (runner, x) => { const { companyId } = await call('company.create', null, { name: 'Acme', people: [{ name: 'A', role: 'Doer', runner, ...x }] }); return { c: companyId, a: (await state(companyId)).agents[0].id }; };

test('runs Claude Code, records cost and session, and asks for a check', async () => {
  const { c, a } = await team({ type: 'claude', model: 'sonnet', access: 'edit' }, { budget: 10 });
  const { id } = await call('task.create', c, { title: 'Say hi', assigneeId: a });
  const s = await until(async () => { const v = await state(c); return v.decisions.length && v; });
  assert.equal(s.decisions[0].body, 'All done'); assert.equal(s.runs[0].cost, 0.25);
  assert.equal(s.runs[0].steps[0].text, 'Reading a.txt'); assert.equal(s.tasks.find((t) => t.id === id).session, 'sess-1');
  const seen = JSON.parse(readFileSync(join(dir, 'seen.json')));
  assert.match(seen.prompt, /Say hi/); assert.ok(seen.args.includes('acceptEdits')); assert.equal(seen.args.at(-1), '10.00');
  await call('decision.answer', c, { id: s.decisions[0].id, choice: 'changes', note: 'Louder' });
  await until(async () => (await state(c)).runs.length === 2 && (await state(c)).runs.every((r) => r.status === 'done'));
  const again = JSON.parse(readFileSync(join(dir, 'seen.json')));
  assert.equal(again.args[again.args.indexOf('--resume') + 1], 'sess-1'); assert.match(again.prompt, /Louder/);
});

test('failed runs still count their cost and end with a question to you', async () => {
  const { c, a } = await team({ type: 'claude' });
  await call('task.create', c, { title: 'explode', assigneeId: a });
  const s = await until(async () => { const v = await state(c); return v.decisions.length && v; });
  assert.equal(s.decisions[0].kind, 'problem'); assert.equal(s.runs.length, 2); assert.ok(Math.abs(s.spend.total - 0.4) < 1e-9);
});

test('runs any command, and stopping kills it', async () => {
  const { c, a } = await team({ type: 'command', command: 'cat > /dev/null; echo "Result for $AC_PAPERCLIP_TASK"' });
  await call('task.create', c, { title: 'x', assigneeId: a });
  assert.match((await until(async () => (await state(c)).decisions[0])).body, /Result for T-1/);
  const mark = join(dir, 'late');
  await call('agent.update', c, { id: a, runner: { type: 'command', command: `sleep 1; touch ${mark}` } });
  await call('task.create', c, { title: 'slow', assigneeId: a });
  await until(async () => (await state(c)).runs.some((r) => r.status === 'running'));
  await call('agent.pause', c, { id: a });
  await new Promise((r) => setTimeout(r, 1400));
  assert.throws(() => readFileSync(mark));
});

test('calls a web agent with its token', async () => {
  let got; const hook = http.createServer((q, r) => { let s = ''; q.on('data', (d) => s += d).on('end', () => { got = { auth: q.headers.authorization, ...JSON.parse(s) }; r.setHeader('content-type', 'application/json'); r.end('{"question":"Which one?","options":["A","B"],"cost":0.1}'); }); });
  await new Promise((r) => hook.listen(0, '127.0.0.1', r)); process.env.HOOK_TOKEN = 'abc';
  const { c, a } = await team({ type: 'webhook', url: `http://127.0.0.1:${hook.address().port}`, tokenEnv: 'HOOK_TOKEN' });
  await call('task.create', c, { title: 'ask', assigneeId: a });
  const d = await until(async () => (await state(c)).decisions[0]); hook.close();
  assert.deepEqual(d.options, ['A', 'B']); assert.equal(got.auth, 'Bearer abc'); assert.equal(got.task.title, 'ask');
});

test('refuses other sites, other hosts and files outside the app', async () => {
  assert.equal((await call('company.create', null, { name: 'Evil' }, { origin: 'https://evil.example' })).status, 403);
  const { port } = app.server.address();
  const raw = (path, host) => new Promise((ok) => http.get({ port, host: '127.0.0.1', path, headers: { host } }, (r) => { r.resume(); ok(r.statusCode); }));
  assert.equal(await raw('/api/state', 'evil.example'), 403);
  assert.equal(await raw('/..%2fpackage.json', 'localhost'), 404);
  assert.equal(await raw('/core/..%2f..%2fserver%2fapp.js', 'localhost'), 404);
  assert.equal(await raw('/', 'localhost'), 200);
  assert.equal((await fetch(`${base}/api/do`, { method: 'POST', body: '{}' })).status, 415);
});

test('keeps everything after a restart, and refuses a second copy', async () => {
  const { c } = await team({ type: 'practice' });
  assert.throws(() => createApp({ dir: join(dir, 'data') }), /locked/);
  app.close();
  app = createApp({ dir: join(dir, 'data'), bin: fake, pace: 5, every: 50 });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${app.server.address().port}`;
  assert.equal((await state(c)).company.name, 'Acme');
});

test('data saved under the old name, Crewdeck, still opens', () => {
  const old = mkdtempSync(join(tmpdir(), 'old-name-'));
  const db = new DatabaseSync(join(old, 'crewdeck.db'));
  db.exec("CREATE TABLE records (kind TEXT, id TEXT, company TEXT, json TEXT NOT NULL, PRIMARY KEY (kind, id)) WITHOUT ROWID; INSERT INTO records VALUES ('companies', 'c1', 'c1', '{\"id\":\"c1\",\"name\":\"Kept\"}')");
  db.close();
  const store = openStore(old);
  assert.equal(store.load().companies.c1.name, 'Kept');
  store.close();
});
