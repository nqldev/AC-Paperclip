import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseReply, prompt, brief } from '../core/brief.js';
import { Engine } from '../core/engine.js';
import { sample } from '../core/sample.js';
import { nextRun } from '../core/schedule.js';

const people = [{ name: 'Lea', role: 'Lead' }, { name: 'Dev', role: 'Engineer', lead: 'Lea', budget: 1 }];
function setup(x = {}) {
  let t = new Date(2026, 5, 10, 8, 0).getTime();
  const e = new Engine({ now: () => t });
  const c = e.do('company.create', null, { name: 'Acme', people, ...x }).companyId;
  const who = Object.fromEntries(e.list('agents', c).map((a) => [a.name, a.id]));
  return { e, c, who, later: (ms) => { t += ms; }, open: () => e.list('decisions', c, (d) => d.status === 'open'), task: (id) => e.db.tasks.get(id) };
}
const make = (s, x = {}) => s.e.do('task.create', s.c, { title: 'Build it', assigneeId: s.who.Dev, ...x }).id;

test('a task has one owner and can only be taken once', () => {
  const s = setup(), id = make(s), [run] = s.e.tick();
  assert.equal(run.taskId, id);
  assert.throws(() => s.e.claim(s.c, id, s.who.Dev), { code: 409 });
  assert.throws(() => s.e.claim(s.c, make(s), s.who.Lea), { code: 409 });
  assert.deepEqual(s.e.tick(), [], 'one run per agent at a time');
});

test('checked work waits for approval, and approval can be taken back', () => {
  const s = setup(), id = make(s), next = make(s, { title: 'Then this', blockedBy: [id] });
  s.e.finish(s.e.tick()[0].id, { summary: 'Built' });
  assert.equal(s.task(id).status, 'needs');
  assert.deepEqual(s.e.tick(), [], 'the next task waits');
  const d = s.open()[0];
  s.e.do('decision.answer', s.c, { id: d.id, choice: 'approve' });
  assert.equal(s.task(id).status, 'done');
  s.e.do('decision.undo', s.c, { id: d.id });
  assert.equal(s.task(id).status, 'needs');
  s.e.do('decision.answer', s.c, { id: d.id, choice: 'approve' });
  assert.equal(s.e.tick()[0].taskId, next);
});

test('sending work back needs a note and the agent sees it', () => {
  const s = setup(), id = make(s);
  s.e.finish(s.e.tick()[0].id, { summary: 'v1' });
  const d = s.open()[0];
  assert.throws(() => s.e.do('decision.answer', s.c, { id: d.id, choice: 'changes' }), /empty/);
  assert.equal(s.open().length, 1, 'a refused answer changes nothing');
  s.e.do('decision.answer', s.c, { id: d.id, choice: 'changes', note: 'Make it blue' });
  const [run] = s.e.tick();
  assert.equal(run.taskId, id);
  assert.match(prompt(brief(s.e, run.id)), /Make it blue/);
});

test('an agent stops at its budget and starts again when it is raised', () => {
  const s = setup(), id = make(s), [run] = s.e.tick();
  assert.equal(s.e.step(run.id, { say: 'a', cost: 0.6 }), true);
  assert.equal(s.e.step(run.id, { say: 'b', cost: 0.6 }), false);
  assert.equal(s.e.db.agents.get(s.who.Dev).status, 'paused');
  assert.equal(s.task(id).status, 'todo');
  assert.equal(s.e.finish(run.id, { summary: 'late' }), false, 'a stopped run cannot hand in work');
  assert.deepEqual(s.e.tick(), []);
  assert.throws(() => s.e.do('agent.resume', s.c, { id: s.who.Dev }), /used up/);
  const d = s.open()[0];
  assert.throws(() => s.e.do('decision.answer', s.c, { id: d.id, choice: 'raise', amount: 1.1 }), /already spent/);
  s.e.do('decision.answer', s.c, { id: d.id, choice: 'raise', amount: 5 });
  assert.equal(s.e.tick()[0].taskId, id);
});

test('the company budget pauses everyone', () => {
  const s = setup({ budget: 0.5 }); make(s); make(s, { assigneeId: s.who.Lea });
  const runs = s.e.tick(); assert.equal(runs.length, 2);
  s.e.step(runs[0].id, { cost: 0.7 });
  assert.equal(s.e.company(s.c).status, 'paused');
  assert.equal(s.e.list('runs', s.c, (r) => r.status === 'running').length, 0);
  assert.equal(s.open().length, 1);
  s.e.do('company.update', s.c, { budget: 10 });
  assert.equal(s.open().length, 0); assert.equal(s.e.tick().length, 2);
});

test('a lead can split work, only down its own team, and gets it back with results', () => {
  const s = setup(), id = make(s, { assigneeId: s.who.Lea });
  s.e.finish(s.e.tick()[0].id, { summary: 'Split', tasks: [{ title: 'One', who: 'Dev' }, { title: 'Two', who: 'Nobody', after: [1] }] });
  const [one, two] = s.e.list('tasks', s.c, (t) => t.parentId === id);
  assert.equal(one.assigneeId, s.who.Dev); assert.equal(two.assigneeId, s.who.Lea); assert.deepEqual(two.blockedBy, [one.id]);
  s.e.finish(s.e.tick()[0].id, { summary: 'One done' });
  s.e.finish(s.e.tick()[0].id, { summary: 'Two done' });
  const [run] = s.e.tick(); assert.equal(run.taskId, id);
  assert.match(prompt(brief(s.e, run.id)), /One done[\s\S]*Two done/);
  const dev = make(s); s.e.finish(s.e.tick()[0].id, { summary: 'x', tasks: [{ title: 'For my boss', who: 'Lea' }] });
  assert.equal(s.e.list('tasks', s.c, (t) => t.parentId === dev)[0].assigneeId, s.who.Dev);
});

test('questions wait for you, then the answer reaches the agent', () => {
  const s = setup(), id = make(s, { review: false });
  s.e.finish(s.e.tick()[0].id, { summary: '', question: 'Red or blue?', options: ['Red', 'Blue'] });
  assert.equal(s.task(id).status, 'needs');
  s.e.do('decision.answer', s.c, { id: s.open()[0].id, choice: 'Blue' });
  assert.match(prompt(brief(s.e, s.e.tick()[0].id)), /answer\): Blue/);
});

test('a problem is retried once, then you are asked', () => {
  const s = setup(); make(s);
  s.e.fail(s.e.tick()[0].id, 'boom'); assert.equal(s.open().length, 0);
  s.e.fail(s.e.tick()[0].id, 'boom'); assert.equal(s.open()[0].kind, 'problem');
  assert.deepEqual(s.e.tick(), []);
});

test('agents cannot add teammates without you', () => {
  const s = setup(); make(s, { review: false, assigneeId: s.who.Lea });
  s.e.finish(s.e.tick()[0].id, { summary: 'ok', hires: [{ name: 'Quinn', role: 'Tester', why: 'bugs' }] });
  assert.equal(s.e.list('agents', s.c).length, 2);
  s.e.do('decision.answer', s.c, { id: s.open()[0].id, choice: 'approve' });
  assert.equal(s.e.list('agents', s.c).find((a) => a.name === 'Quinn').leadId, s.who.Lea);
});

test('companies cannot reach each other', () => {
  const s = setup(), id = make(s), other = s.e.do('company.create', null, { name: 'Other', people }).companyId;
  assert.throws(() => s.e.do('task.cancel', other, { id }), { code: 404 });
  assert.throws(() => s.e.do('task.create', other, { title: 'x', assigneeId: s.who.Dev }), { code: 404 });
  assert.equal(s.e.state(other).tasks.length, 0);
});

test('a failed command leaves no trace', () => {
  const s = setup(), before = JSON.stringify(s.e.state(s.c));
  assert.throws(() => s.e.do('task.create', s.c, { title: 'x', assigneeId: 'nope' }));
  assert.throws(() => s.e.do('constructor', s.c, {}), { code: 404 });
  assert.equal(JSON.stringify(s.e.state(s.c)), before);
});

test('loops are refused in both tasks and the org chart', () => {
  const s = setup(), a = make(s), b = make(s, { blockedBy: [a] });
  assert.throws(() => s.e.do('task.update', s.c, { id: a, blockedBy: [b] }), /forever/);
  assert.throws(() => s.e.do('agent.update', s.c, { id: s.who.Lea, leadId: s.who.Dev }), /own team/);
});

test('removing someone hands their team and work to their lead', () => {
  const s = setup(), id = make(s); s.e.tick();
  s.e.do('agent.remove', s.c, { id: s.who.Dev });
  assert.equal(s.task(id).assigneeId, s.who.Lea); assert.equal(s.e.tick()[0].taskId, id);
});

test('routines run once per turn and do not pile up', () => {
  const s = setup();
  s.e.do('routine.save', s.c, { title: 'Report', agentId: s.who.Dev, schedule: { every: 'day', at: '09:00' } });
  assert.equal(s.e.tick().length, 0); s.later(2 * 3600e3);
  assert.equal(s.e.tick().length, 1); s.later(24 * 3600e3); s.e.tick();
  assert.equal(s.e.list('tasks', s.c).length, 1, 'yesterday’s is still open');
});

test('schedules skip weekends', () => {
  const fri = new Date(2026, 5, 12, 10, 0).getTime();
  assert.equal(new Date(nextRun({ every: 'weekday', at: '09:00' }, fri)).getDay(), 1);
  assert.equal(new Date(nextRun({ every: 'week', at: '09:00', day: 5 }, fri)).getDate(), 19);
});

test('a restart gives unfinished work back', () => {
  const s = setup(), id = make(s); s.e.tick();
  assert.equal(s.e.recover(), 1); assert.equal(s.task(id).status, 'todo'); assert.equal(s.e.tick()[0].taskId, id);
});

test('templates leave out commands and folders, and import switched off', () => {
  const s = setup();
  s.e.do('agent.update', s.c, { id: s.who.Dev, runner: { type: 'command', command: 'secret --key 1', folder: '/private' } });
  s.e.do('routine.save', s.c, { title: 'Report', agentId: s.who.Dev, schedule: { every: 'hour' } });
  const { template } = s.e.do('company.export', s.c);
  assert.doesNotMatch(JSON.stringify(template), /secret|private/);
  const n = s.e.do('company.import', null, { template }).companyId;
  assert.equal(s.e.list('agents', n).length, 2); assert.equal(s.e.list('routines', n)[0].on, false);
});

test('replies are read strictly', () => {
  assert.deepEqual(parseReply('Hi\n```ac-paperclip\n{"question":"Q"}\n```').question, 'Q');
  assert.equal(parseReply('Just text').summary, 'Just text');
  assert.throws(() => parseReply('```ac-paperclip\n{oops\n```'));
});

test('the sample company loads and keeps working', () => {
  const e = new Engine({ data: sample() });
  assert.equal(e.state('tidepool').decisions.filter((d) => d.status === 'open').length, 4);
  assert.ok(e.tick().length >= 2);
});
