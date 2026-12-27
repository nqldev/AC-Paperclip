import { checkSchedule, nextRun } from './schedule.js';

export const KINDS = ['companies', 'agents', 'goals', 'tasks', 'comments', 'runs', 'decisions', 'routines', 'events'];
export const RUNNERS = ['practice', 'claude', 'command', 'webhook'];
const MAX_TRIES = 2;      // failed runs in a row before you are asked
const MAX_TURNS = 8;      // runs on one task before you are asked
const MAX_DEPTH = 3;      // how deep tasks can be split
const MAX_SPLIT = 8;      // subtasks from one run

const fail = (message, code = 400) => { throw Object.assign(new Error(message), { code }); };
const text = (v, label, max = 20000) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) fail(`${label} is empty.`);
  if (s.length > max) fail(`${label} is too long.`);
  return s;
};
const maybe = (v, max = 20000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const money = (v, label) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) fail(`${label} must be a number of dollars.`);
  return Math.round(n * 100) / 100;
};
export const monthStart = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
const usd = (n) => `$${n.toFixed(2)}`;

/**
 * Every rule about how a company runs lives here. The engine does no I/O: a host
 * (the server, or the browser preview) saves the changes and does the actual work.
 */
export class Engine {
  constructor({ data = {}, now = () => Date.now(), onCommit = () => {} } = {}) {
    this.db = Object.fromEntries(KINDS.map((k) => [k, new Map(Object.entries(data[k] || {}))]));
    this.now = now;
    this.onCommit = onCommit;
    this.before = null;
  }

  // ---- storage with rollback: a command applies completely or not at all ----
  id() { return globalThis.crypto.randomUUID().replaceAll('-', '').slice(0, 12); }
  stash(kind, id) {
    if (!this.before) throw new Error('Changes must happen inside a transaction.');
    const key = `${kind}/${id}`;
    if (!this.before.has(key)) {
      const old = this.db[kind].get(id);
      this.before.set(key, { kind, id, old: old && structuredClone(old) });
    }
  }
  edit(kind, id) { this.stash(kind, id); return this.db[kind].get(id); }
  add(kind, row) { row.id ??= this.id(); this.stash(kind, row.id); this.db[kind].set(row.id, row); return row; }
  drop(kind, id) { this.stash(kind, id); this.db[kind].delete(id); }
  transaction(fn) {
    if (this.before) return fn();
    this.before = new Map();
    try {
      const out = fn();
      const changes = [...this.before.values()].map(({ kind, id }) => ({ kind, id, row: this.db[kind].get(id) || null }));
      if (changes.length) this.onCommit(changes);
      return out;
    } catch (e) {
      for (const { kind, id, old } of this.before.values()) old ? this.db[kind].set(id, old) : this.db[kind].delete(id);
      throw e;
    } finally { this.before = null; }
  }

  // ---- reading ----
  list(kind, companyId, test) {
    return [...this.db[kind].values()].filter((r) => r.companyId === companyId && (!test || test(r)));
  }
  // Every lookup names the company, so one company can never reach another's records.
  get(kind, id, companyId) {
    const r = this.db[kind].get(id);
    if (!r || r.companyId !== companyId) fail('That no longer exists.', 404);
    return r;
  }
  company(id) { return this.db.companies.get(id) || fail('That company does not exist.', 404); }
  spent(companyId, agentId) {
    const from = monthStart(this.now());
    return this.list('runs', companyId, (r) => r.startedAt >= from && (!agentId || r.agentId === agentId)).reduce((s, r) => s + r.cost, 0);
  }
  left(companyId, agentId) {
    const c = this.company(companyId), a = this.get('agents', agentId, companyId);
    return Math.min(a.budget === null ? Infinity : a.budget - this.spent(companyId, agentId), c.budget === null ? Infinity : c.budget - this.spent(companyId));
  }
  waitingOn(task) {
    return task.blockedBy.map((id) => this.db.tasks.get(id)).filter((t) => t && t.status !== 'done' && t.status !== 'cancelled');
  }
  depth(task) { let n = 0, t = task; while (t?.parentId && n < 50) { t = this.db.tasks.get(t.parentId); n++; } return n; }
  reports(companyId, agentId) { return this.list('agents', companyId, (a) => a.leadId === agentId && a.status !== 'removed'); }
  /** Everyone below an agent in the org chart. */
  under(companyId, agentId, seen = new Set()) {
    for (const a of this.reports(companyId, agentId)) if (!seen.has(a.id)) { seen.add(a.id); this.under(companyId, a.id, seen); }
    return seen;
  }
  state(companyId) {
    const companies = [...this.db.companies.values()].sort((a, b) => a.createdAt - b.createdAt)
      .map(({ id, name }) => ({ id, name, waiting: this.list('decisions', id, (d) => d.status === 'open').length }));
    const c = this.db.companies.get(companyId);
    if (!c) return { companies, company: null, now: this.now() };
    const recent = (kind, n, at) => this.list(kind, c.id).sort((a, b) => b[at] - a[at]).slice(0, n);
    const from = monthStart(this.now()), daily = {}, byAgent = {};
    for (const r of this.list('runs', c.id)) {
      const d = new Date(r.startedAt), k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      daily[k] = (daily[k] || 0) + r.cost;
      if (r.startedAt >= from) byAgent[r.agentId] = (byAgent[r.agentId] || 0) + r.cost;
    }
    return structuredClone({
      companies, company: c, now: this.now(), spend: { daily, byAgent, total: Object.values(byAgent).reduce((s, n) => s + n, 0) },
      agents: this.list('agents', c.id), goals: this.list('goals', c.id), tasks: this.list('tasks', c.id),
      comments: this.list('comments', c.id).sort((a, b) => a.at - b.at), runs: recent('runs', 200, 'startedAt'),
      decisions: recent('decisions', 200, 'createdAt'), routines: this.list('routines', c.id), events: recent('events', 400, 'at'),
    });
  }

  // ---- writing ----
  log(companyId, who, what, ref = {}) { this.add('events', { companyId, at: this.now(), who, what, ...ref }); }
  note(task, author, body, kind = 'note') { return this.add('comments', { companyId: task.companyId, taskId: task.id, author, body, kind, at: this.now() }); }
  ask(companyId, d) { return this.add('decisions', { companyId, status: 'open', createdAt: this.now(), ...d }); }
  closeAsks(companyId, test, answer) {
    for (const d of this.list('decisions', companyId, (x) => x.status === 'open' && test(x))) Object.assign(this.edit('decisions', d.id), { status: 'closed', answer, answeredAt: this.now() });
  }
  person(companyId, id) {
    if (id === 'you' || id === null || id === undefined || id === '') return id || null;
    const a = this.get('agents', id, companyId);
    if (a.status === 'removed') fail(`${a.name} is no longer on the team.`);
    return a.id;
  }
  runner(r = {}, old = {}) {
    const type = r.type || old.type || 'practice';
    if (!RUNNERS.includes(type)) fail('Choose how this agent runs.');
    const out = { type };
    if (type === 'claude') { out.model = maybe(r.model ?? old.model, 80); out.access = (r.access ?? old.access) === 'edit' ? 'edit' : 'read'; }
    if (type === 'command') out.command = text(r.command ?? old.command, 'The command', 2000);
    if (type === 'webhook') {
      out.url = text(r.url ?? old.url, 'The web address', 2000);
      let u; try { u = new URL(out.url); } catch { fail('That is not a web address.'); }
      if (!['http:', 'https:'].includes(u.protocol)) fail('The web address must start with http or https.');
      out.tokenEnv = maybe(r.tokenEnv ?? old.tokenEnv, 80);
      if (out.tokenEnv && !/^[A-Za-z_]\w*$/.test(out.tokenEnv)) fail('The token setting takes the name of an environment variable, not the token itself.');
    }
    if (type === 'claude' || type === 'command') out.folder = maybe(r.folder ?? old.folder, 1000);
    return out;
  }
  hire(companyId, a) {
    const name = text(a.name, 'The name', 60);
    if (this.list('agents', companyId, (x) => x.status !== 'removed' && x.name.toLowerCase() === name.toLowerCase()).length) fail(`There is already someone called ${name}.`);
    return this.add('agents', {
      companyId, name, role: text(a.role, 'The role', 80), leadId: a.leadId ? this.person(companyId, a.leadId) : null,
      instructions: maybe(a.instructions), runner: this.runner(a.runner), budget: money(a.budget, 'The budget'),
      status: 'active', look: this.list('agents', companyId).length, createdAt: this.now(),
    });
  }
  newTask(companyId, t, by) {
    const c = this.edit('companies', companyId);
    const blockedBy = [...new Set(t.blockedBy || [])].map((id) => this.get('tasks', id, companyId).id);
    return this.add('tasks', {
      companyId, key: `T-${++c.lastKey}`, title: text(t.title, 'The task', 300), details: maybe(t.details),
      goalId: t.goalId ? this.get('goals', t.goalId, companyId).id : null, assigneeId: this.person(companyId, t.assigneeId),
      parentId: t.parentId ? this.get('tasks', t.parentId, companyId).id : null, routineId: t.routineId || null,
      status: 'todo', urgent: !!t.urgent, review: t.review !== false, blockedBy, lock: null, tries: 0, turns: 0, session: null, result: null,
      by, createdAt: this.now(), updatedAt: this.now(),
    });
  }
  setTask(id, patch) { return Object.assign(this.edit('tasks', id), patch, { updatedAt: this.now() }); }
  endRun(run, status, note) {
    Object.assign(this.edit('runs', run.id), { status, note: note || null, endedAt: this.now() });
    const t = this.db.tasks.get(run.taskId);
    if (t?.lock === run.id) this.setTask(t.id, { lock: null });
  }
  stopRuns(companyId, test, why) {
    for (const r of this.list('runs', companyId, (x) => x.status === 'running' && test(x))) {
      this.endRun(r, 'stopped', why);
      const t = this.db.tasks.get(r.taskId);
      if (t?.status === 'working') this.setTask(t.id, { status: 'todo' });
    }
  }
  pauseForBudget(companyId, agent) {
    const c = this.company(companyId);
    const whole = c.budget !== null && this.spent(companyId) >= c.budget;
    if (!whole && !(agent.budget !== null && this.spent(companyId, agent.id) >= agent.budget)) return false;
    const scope = whole ? 'company' : agent.id;
    if (whole) {
      if (c.status !== 'paused') Object.assign(this.edit('companies', companyId), { status: 'paused', pauseReason: 'budget' });
      this.stopRuns(companyId, () => true, 'Company budget reached');
    } else {
      Object.assign(this.edit('agents', agent.id), { status: 'paused', pauseReason: 'budget' });
      this.stopRuns(companyId, (r) => r.agentId === agent.id, 'Monthly budget reached');
    }
    if (!this.list('decisions', companyId, (d) => d.status === 'open' && d.kind === 'budget' && d.scope === scope).length) {
      const limit = whole ? c.budget : agent.budget;
      this.ask(companyId, { kind: 'budget', scope, agentId: whole ? null : agent.id, limit, title: whole ? `The company reached its ${usd(limit)} monthly budget` : `${agent.name} reached the ${usd(limit)} monthly budget` });
      this.log(companyId, 'system', whole ? 'paused everyone: company budget reached' : `paused ${agent.name}: monthly budget reached`, { agentId: whole ? null : agent.id });
    }
    return true;
  }

  /** A person (or the CLI) asks for something. Unknown commands and bad input change nothing. */
  do(cmd, companyId, args = {}) {
    if (!Object.hasOwn(COMMANDS, cmd)) fail('Unknown command.', 404);
    return this.transaction(() => {
      if (cmd !== 'company.create' && cmd !== 'company.import') this.company(companyId);
      return COMMANDS[cmd](this, companyId, args || {}) ?? { ok: true };
    });
  }

  // ---- called by the host ----
  /** Starts due routines and hands ready tasks to free agents. Returns the runs to carry out. */
  tick() {
    return this.transaction(() => {
      const started = [];
      for (const c of [...this.db.companies.values()]) {
        if (c.status !== 'running') continue;
        for (const r of this.list('routines', c.id, (x) => x.on && x.nextAt <= this.now())) this.fire(r);
        const ready = this.list('tasks', c.id, (t) => t.status === 'todo' && !t.lock && !this.waitingOn(t).length)
          .sort((a, b) => b.urgent - a.urgent || a.createdAt - b.createdAt || a.key.localeCompare(b.key, 'en', { numeric: true }));
        for (const a of this.list('agents', c.id, (x) => x.status === 'active')) {
          if (this.company(c.id).status !== 'running') break;
          if (this.list('runs', c.id, (r) => r.agentId === a.id && r.status === 'running').length) continue;
          const task = ready.find((t) => t.assigneeId === a.id);
          if (!task || this.pauseForBudget(c.id, a)) continue;
          started.push(this.claim(c.id, task.id, a.id));
        }
      }
      return started;
    });
  }
  fire(r) {
    const row = this.edit('routines', r.id);
    row.nextAt = nextRun(row.schedule, this.now());
    // If the last one is still open, skip this turn instead of piling up copies.
    if (this.list('tasks', r.companyId, (t) => t.routineId === r.id && !['done', 'cancelled'].includes(t.status)).length) return null;
    const who = this.db.agents.get(r.agentId);
    const t = this.newTask(r.companyId, { ...r, assigneeId: who && who.status !== 'removed' ? who.id : null, routineId: r.id, review: r.review }, 'routine');
    row.lastAt = this.now();
    this.log(r.companyId, 'system', `started the routine “${r.title}”`, { taskId: t.id });
    return t;
  }
  claim(companyId, taskId, agentId) {
    return this.transaction(() => {
      const t = this.get('tasks', taskId, companyId), a = this.get('agents', agentId, companyId);
      if (t.lock || t.status !== 'todo') fail(`${t.key} is already taken.`, 409);
      if (t.assigneeId !== a.id) fail(`${t.key} belongs to someone else.`, 409);
      const run = this.add('runs', { companyId, taskId, agentId, status: 'running', startedAt: this.now(), endedAt: null, cost: 0, steps: [], runner: a.runner.type });
      this.setTask(t.id, { lock: run.id, status: 'working', turns: t.turns + 1 });
      this.log(companyId, a.id, 'started', { taskId });
      return run;
    });
  }
  live(runId) { const r = this.db.runs.get(runId); return r?.status === 'running' ? r : null; }
  /** Returns false when the host should stop the run. */
  step(runId, { say, cost = 0, session } = {}) {
    return this.transaction(() => {
      const run = this.live(runId);
      if (!run) return false;
      const row = this.edit('runs', runId);
      if (say) { row.steps.push({ at: this.now(), text: String(say).slice(0, 600) }); if (row.steps.length > 200) row.steps.shift(); }
      if (Number.isFinite(cost) && cost > 0) row.cost += cost;
      if (session) this.setTask(run.taskId, { session });
      return cost > 0 ? !this.pauseForBudget(run.companyId, this.db.agents.get(run.agentId)) : true;
    });
  }
  /** Applies what the agent handed back. */
  finish(runId, out = {}) {
    return this.transaction(() => {
      const run = this.live(runId);
      if (!run) return false;
      const { companyId } = run, a = this.db.agents.get(run.agentId), t = this.db.tasks.get(run.taskId);
      if (Number.isFinite(out.cost) && out.cost > 0) this.edit('runs', runId).cost += out.cost;
      this.endRun(run, 'done');
      const body = maybe(out.summary) || 'Finished without a written result.';
      this.setTask(t.id, { tries: 0, ...(out.session ? { session: out.session } : {}) });
      if (this.depth(t) < MAX_DEPTH && t.turns < MAX_TURNS && Array.isArray(out.tasks) && out.tasks.length) {
        const team = [...this.under(companyId, a.id)].map((id) => this.db.agents.get(id));
        const made = [];
        for (const s of out.tasks.slice(0, MAX_SPLIT)) {
          if (!maybe(s?.title)) continue;
          const want = maybe(s.who).toLowerCase();
          const who = team.find((x) => want && x.name.toLowerCase() === want) || team.find((x) => want && x.role.toLowerCase() === want) || a;
          const after = (Array.isArray(s.after) ? s.after : []).map((n) => made[n - 1]?.id).filter(Boolean);
          made.push(this.newTask(companyId, { title: maybe(s.title, 300), details: s.details, goalId: t.goalId, assigneeId: who.id, parentId: t.id, review: false, blockedBy: after }, a.id));
        }
        if (made.length) {
          this.note(t, a.id, body, 'result');
          this.setTask(t.id, { status: 'todo', blockedBy: [...t.blockedBy, ...made.map((m) => m.id)] });
          this.log(companyId, a.id, `split this into ${made.length} ${made.length === 1 ? 'task' : 'tasks'}`, { taskId: t.id });
          this.hires(companyId, a, t, out.hires);
          this.pauseForBudget(companyId, a);
          return true;
        }
      }
      this.hires(companyId, a, t, out.hires);
      if (maybe(out.question)) {
        const options = (Array.isArray(out.options) ? out.options : []).map((o) => maybe(o, 120)).filter(Boolean).slice(0, 4);
        this.setTask(t.id, { status: 'needs' });
        this.note(t, a.id, maybe(out.question), 'question');
        this.ask(companyId, { kind: 'question', taskId: t.id, agentId: a.id, title: maybe(out.question, 500), context: maybe(out.summary), options });
        this.log(companyId, a.id, 'asked you a question', { taskId: t.id });
      } else {
        this.note(t, a.id, body, 'result');
        this.setTask(t.id, { result: body, status: t.review ? 'needs' : 'done' });
        if (t.review) this.ask(companyId, { kind: 'review', taskId: t.id, agentId: a.id, runId, title: t.title, body });
        this.log(companyId, a.id, t.review ? 'finished and asked you to check' : 'finished', { taskId: t.id });
      }
      this.pauseForBudget(companyId, a);
      return true;
    });
  }
  hires(companyId, a, t, list) {
    for (const h of (Array.isArray(list) ? list : []).slice(0, 2)) {
      if (!maybe(h?.role)) continue;
      const role = maybe(h.role, 80);
      if (this.list('decisions', companyId, (d) => d.status === 'open' && d.kind === 'hire' && d.offer.role === role).length) continue;
      this.ask(companyId, { kind: 'hire', agentId: a.id, taskId: t.id, title: `${a.name} wants to add a ${role.toLowerCase()}`, body: maybe(h.why, 2000),
        offer: { name: maybe(h.name, 60) || role, role, instructions: maybe(h.instructions, 4000), leadId: a.id, budget: a.budget === null ? null : Math.round(a.budget / 2) } });
      this.log(companyId, a.id, `asked to add a ${role.toLowerCase()}`, { taskId: t.id });
    }
  }
  fail(runId, why) {
    return this.transaction(() => {
      const run = this.live(runId);
      if (!run) return false;
      const t = this.db.tasks.get(run.taskId), a = this.db.agents.get(run.agentId), note = maybe(why, 2000) || 'The run stopped without saying why.';
      this.endRun(run, 'failed', note);
      const tries = t.tries + 1;
      this.log(run.companyId, a.id, 'hit a problem', { taskId: t.id });
      if (tries < MAX_TRIES && t.turns < MAX_TURNS) this.setTask(t.id, { status: 'todo', tries, session: null });
      else {
        this.setTask(t.id, { status: 'needs', tries, session: null });
        this.ask(run.companyId, { kind: 'problem', taskId: t.id, agentId: a.id, title: `${a.name} could not finish “${t.title}”`, body: note });
      }
      return true;
    });
  }
  /** After a restart: nothing is really running, so give every task back. */
  recover() {
    return this.transaction(() => {
      const lost = [...this.db.runs.values()].filter((r) => r.status === 'running');
      for (const r of lost) { this.stopRuns(r.companyId, (x) => x.id === r.id, 'AC-Paperclip restarted'); this.log(r.companyId, 'system', 'picked this up again after a restart', { taskId: r.taskId }); }
      return lost.length;
    });
  }
}

const COMMANDS = {
  'company.create'(e, _, x) {
    const c = e.add('companies', { name: text(x.name, 'The company name', 80), mission: maybe(x.mission, 1000), budget: money(x.budget, 'The budget'), status: 'running', pauseReason: null, lastKey: 0, createdAt: e.now() });
    const ids = {};
    for (const p of x.people || []) { const a = e.hire(c.id, { ...p, leadId: ids[p.lead], runner: p.runner || x.runner }); ids[p.name] = a.id; }
    let goal = null;
    if (maybe(x.goal)) goal = e.add('goals', { companyId: c.id, title: text(x.goal, 'The goal', 300), why: '', status: 'active', createdAt: e.now() });
    e.log(c.id, 'you', `created ${c.name}`);
    const lead = Object.values(ids)[0];
    if (goal && lead) {
      const t = e.newTask(c.id, { title: `Plan how we will: ${goal.title}`.slice(0, 300), details: 'Propose the first few tasks and who should do each one.', goalId: goal.id, assigneeId: lead, review: true }, 'you');
      e.log(c.id, 'you', 'asked for this', { taskId: t.id });
    }
    return { companyId: c.id };
  },
  'company.update'(e, id, x) {
    const c = e.edit('companies', id);
    if ('name' in x) c.name = text(x.name, 'The company name', 80);
    if ('mission' in x) c.mission = maybe(x.mission, 1000);
    if ('budget' in x) {
      c.budget = money(x.budget, 'The budget');
      if (c.pauseReason === 'budget' && (c.budget === null || e.spent(id) < c.budget)) { Object.assign(c, { status: 'running', pauseReason: null }); e.closeAsks(id, (d) => d.kind === 'budget' && d.scope === 'company', 'Budget changed'); }
    }
    e.log(id, 'you', 'changed the company settings');
  },
  'company.pause'(e, id) {
    Object.assign(e.edit('companies', id), { status: 'paused', pauseReason: 'you' });
    e.stopRuns(id, () => true, 'You paused everyone');
    e.log(id, 'you', 'paused everyone');
  },
  'company.resume'(e, id) {
    const c = e.company(id);
    if (c.budget !== null && e.spent(id) >= c.budget) fail(`The ${usd(c.budget)} monthly budget is used up. Raise it first.`);
    Object.assign(e.edit('companies', id), { status: 'running', pauseReason: null });
    e.log(id, 'you', 'started everyone again');
  },
  'company.delete'(e, id, x) {
    if (x.confirm !== e.company(id).name) fail('Type the company name to delete it.');
    for (const k of KINDS) if (k !== 'companies') for (const r of e.list(k, id)) e.drop(k, r.id);
    e.drop('companies', id);
  },
  // Templates carry the setup, never history, spending, folders, commands or addresses.
  'company.export'(e, id) {
    const c = e.company(id), agents = e.list('agents', id, (a) => a.status !== 'removed'), name = (i) => agents.find((a) => a.id === i)?.name;
    const people = [], todo = [...agents], done = new Set([null]);
    while (todo.length) { const i = Math.max(0, todo.findIndex((a) => done.has(a.leadId))); const [a] = todo.splice(i, 1); done.add(a.id); people.push({ name: a.name, role: a.role, lead: name(a.leadId), instructions: a.instructions, budget: a.budget }); }
    return { template: { 'ac-paperclip': 1, name: c.name, mission: c.mission, budget: c.budget, people, goals: e.list('goals', id).map(({ title, why }) => ({ title, why })),
      routines: e.list('routines', id).map((r) => ({ title: r.title, details: r.details, who: name(r.agentId), schedule: r.schedule, review: r.review })) } };
  },
  'company.import'(e, _, x) {
    const t = x.template;
    if ((t?.['ac-paperclip'] ?? t?.crewdeck) !== 1 || !Array.isArray(t.people)) fail('That is not an AC-Paperclip template.');
    const { companyId } = COMMANDS['company.create'](e, null, { name: t.name, mission: t.mission, budget: t.budget, people: t.people.map(({ name, role, lead, instructions, budget }) => ({ name, role, lead, instructions, budget })) });
    for (const g of t.goals || []) COMMANDS['goal.save'](e, companyId, g);
    // Routines arrive switched off, so an import never starts work by itself.
    for (const r of t.routines || []) { const who = e.list('agents', companyId).find((a) => a.name === r.who); COMMANDS['routine.save'](e, companyId, { ...r, agentId: who?.id, on: false }); }
    return { companyId };
  },

  'goal.save'(e, c, x) {
    const row = { title: text(x.title, 'The goal', 300), why: maybe(x.why, 2000) };
    if (x.id) { e.get('goals', x.id, c); Object.assign(e.edit('goals', x.id), row, x.status ? { status: x.status === 'done' ? 'done' : 'active' } : {}); return { id: x.id }; }
    const g = e.add('goals', { companyId: c, ...row, status: 'active', createdAt: e.now() });
    e.log(c, 'you', `set a goal: ${g.title}`);
    return { id: g.id };
  },
  'goal.remove'(e, c, x) {
    const g = e.get('goals', x.id, c);
    for (const t of e.list('tasks', c, (r) => r.goalId === g.id)) e.setTask(t.id, { goalId: null });
    for (const r of e.list('routines', c, (r) => r.goalId === g.id)) e.edit('routines', r.id).goalId = null;
    e.drop('goals', g.id); e.log(c, 'you', `removed the goal “${g.title}”`);
  },

  'task.create'(e, c, x) { const t = e.newTask(c, { ...x, routineId: null }, 'you'); e.log(c, 'you', 'asked for this', { taskId: t.id }); return { id: t.id, key: t.key }; },
  'task.update'(e, c, x) {
    const t = e.get('tasks', x.id, c), p = {};
    if ('title' in x) p.title = text(x.title, 'The task', 300);
    if ('details' in x) p.details = maybe(x.details);
    if ('urgent' in x) p.urgent = !!x.urgent;
    if ('review' in x) p.review = !!x.review;
    if ('goalId' in x) p.goalId = x.goalId ? e.get('goals', x.goalId, c).id : null;
    if ('blockedBy' in x) {
      p.blockedBy = [...new Set(x.blockedBy)].map((id) => e.get('tasks', id, c).id);
      const loops = (id, seen = new Set()) => id === t.id || (!seen.has(id) && seen.add(id) && e.db.tasks.get(id)?.blockedBy.some((b) => loops(b, seen)));
      if (p.blockedBy.some((id) => loops(id))) fail('Those tasks would wait for each other forever.');
    }
    if ('assigneeId' in x) {
      p.assigneeId = e.person(c, x.assigneeId);
      if (p.assigneeId !== t.assigneeId) {
        // A new owner starts their own session; the old run cannot keep working on it.
        e.stopRuns(c, (r) => r.taskId === t.id, 'Given to someone else');
        p.session = null;
        const who = p.assigneeId === 'you' ? 'you' : e.db.agents.get(p.assigneeId)?.name;
        e.log(c, 'you', who ? `gave this to ${who}` : 'took this off everyone’s list', { taskId: t.id });
      }
    }
    e.setTask(t.id, p);
  },
  'task.comment'(e, c, x) {
    const t = e.get('tasks', x.id, c);
    e.note(t, 'you', text(x.body, 'The message'));
    if (x.reopen && ['done', 'cancelled'].includes(t.status)) COMMANDS['task.reopen'](e, c, { id: t.id });
  },
  'task.done'(e, c, x) {
    const t = e.get('tasks', x.id, c);
    e.stopRuns(c, (r) => r.taskId === t.id, 'You marked this done');
    e.closeAsks(c, (d) => d.taskId === t.id && d.kind !== 'hire', 'Marked done');
    e.setTask(t.id, { status: 'done' }); e.log(c, 'you', 'marked this done', { taskId: t.id });
  },
  'task.cancel'(e, c, x) {
    const t = e.get('tasks', x.id, c);
    if (['done', 'cancelled'].includes(t.status)) fail('This task is already closed.');
    e.stopRuns(c, (r) => r.taskId === t.id, 'You cancelled this');
    e.closeAsks(c, (d) => d.taskId === t.id && d.kind !== 'hire', 'Cancelled');
    e.setTask(t.id, { status: 'cancelled' }); e.log(c, 'you', 'cancelled this', { taskId: t.id });
  },
  'task.reopen'(e, c, x) {
    const t = e.get('tasks', x.id, c);
    if (!['done', 'cancelled'].includes(t.status)) fail('This task is still open.');
    e.setTask(t.id, { status: 'todo', tries: 0, turns: 0 }); e.log(c, 'you', 'opened this again', { taskId: t.id });
  },

  'agent.hire'(e, c, x) { const a = e.hire(c, x); e.log(c, 'you', `added ${a.name}, ${a.role.toLowerCase()}`, { agentId: a.id }); return { id: a.id }; },
  'agent.update'(e, c, x) {
    const a = e.get('agents', x.id, c), row = e.edit('agents', a.id);
    if ('name' in x) {
      const n = text(x.name, 'The name', 60);
      if (e.list('agents', c, (o) => o.id !== a.id && o.status !== 'removed' && o.name.toLowerCase() === n.toLowerCase()).length) fail(`There is already someone called ${n}.`);
      row.name = n;
    }
    if ('role' in x) row.role = text(x.role, 'The role', 80);
    if ('instructions' in x) row.instructions = maybe(x.instructions);
    if ('runner' in x) row.runner = e.runner(x.runner, a.runner);
    if ('leadId' in x) {
      const lead = x.leadId ? e.person(c, x.leadId) : null;
      if (lead === 'you') row.leadId = null;
      else if (lead && (lead === a.id || e.under(c, a.id).has(lead))) fail('Someone cannot report to a person on their own team.');
      else row.leadId = lead;
    }
    if ('budget' in x) {
      row.budget = money(x.budget, 'The budget');
      if (row.pauseReason === 'budget' && (row.budget === null || e.spent(c, a.id) < row.budget)) { Object.assign(row, { status: 'active', pauseReason: null }); e.closeAsks(c, (d) => d.kind === 'budget' && d.scope === a.id, 'Budget changed'); }
    }
    e.log(c, 'you', `changed ${row.name}’s setup`, { agentId: a.id });
  },
  'agent.pause'(e, c, x) {
    const a = e.get('agents', x.id, c);
    if (a.status !== 'active') fail(`${a.name} is not active.`);
    Object.assign(e.edit('agents', a.id), { status: 'paused', pauseReason: 'you' });
    e.stopRuns(c, (r) => r.agentId === a.id, 'You paused this agent');
    e.log(c, 'you', `paused ${a.name}`, { agentId: a.id });
  },
  'agent.resume'(e, c, x) {
    const a = e.get('agents', x.id, c);
    if (a.status !== 'paused') fail(`${a.name} is not paused.`);
    if (a.budget !== null && e.spent(c, a.id) >= a.budget) fail(`${a.name}’s ${usd(a.budget)} monthly budget is used up. Raise it first.`);
    Object.assign(e.edit('agents', a.id), { status: 'active', pauseReason: null });
    e.log(c, 'you', `started ${a.name} again`, { agentId: a.id });
  },
  'agent.remove'(e, c, x) {
    const a = e.get('agents', x.id, c);
    if (a.status === 'removed') fail(`${a.name} has already left.`);
    e.stopRuns(c, (r) => r.agentId === a.id, 'Agent removed');
    for (const r of e.reports(c, a.id)) e.edit('agents', r.id).leadId = a.leadId;
    for (const t of e.list('tasks', c, (t) => t.assigneeId === a.id && !['done', 'cancelled'].includes(t.status))) e.setTask(t.id, { assigneeId: a.leadId, session: null });
    for (const r of e.list('routines', c, (r) => r.agentId === a.id)) Object.assign(e.edit('routines', r.id), { agentId: a.leadId, on: r.on && !!a.leadId });
    e.closeAsks(c, (d) => d.kind === 'budget' && d.scope === a.id, 'Removed');
    Object.assign(e.edit('agents', a.id), { status: 'removed', pauseReason: null });
    e.log(c, 'you', `removed ${a.name}`, { agentId: a.id });
  },

  'decision.answer'(e, c, x) {
    const d = e.get('decisions', x.id, c), t = d.taskId ? e.db.tasks.get(d.taskId) : null, a = d.agentId ? e.db.agents.get(d.agentId) : null;
    if (d.status !== 'open') fail('This was already answered.', 409);
    const note = maybe(x.note, 5000), pick = x.choice;
    let answer;
    if (d.kind === 'review') {
      if (pick === 'approve') { if (note) e.note(t, 'you', note); e.setTask(t.id, { status: 'done' }); answer = 'Approved'; e.log(c, 'you', 'approved this', { taskId: t.id }); }
      else if (pick === 'changes') { e.note(t, 'you', text(note, 'Your note'), 'changes'); e.setTask(t.id, { status: 'todo', turns: 0 }); answer = 'Sent back'; e.log(c, 'you', 'asked for changes', { taskId: t.id }); }
    } else if (d.kind === 'question') {
      answer = text(note || pick, 'Your answer', 5000);
      e.note(t, 'you', answer, 'answer'); e.setTask(t.id, { status: 'todo', turns: 0 }); e.log(c, 'you', 'answered the question', { taskId: t.id });
    } else if (d.kind === 'hire') {
      if (pick === 'approve') {
        const lead = d.offer.leadId && e.db.agents.get(d.offer.leadId);
        const n = e.hire(c, { ...d.offer, name: maybe(x.name, 60) || d.offer.name, leadId: lead?.status === 'removed' ? null : d.offer.leadId, runner: lead?.runner });
        answer = 'Added'; e.log(c, 'you', `added ${n.name}, ${n.role.toLowerCase()}`, { agentId: n.id });
      } else if (pick === 'decline') { answer = 'Declined'; if (note && t) e.note(t, 'you', note); e.log(c, 'you', `declined adding a ${d.offer.role.toLowerCase()}`); }
    } else if (d.kind === 'budget') {
      if (pick === 'raise') {
        const to = money(x.amount, 'The budget'), used = e.spent(c, a?.id);
        if (to !== null && to <= used) fail(`${usd(used)} is already spent this month. Choose a higher amount.`);
        const row = a ? e.edit('agents', a.id) : e.edit('companies', c);
        row.budget = to; if (row.status === 'paused') Object.assign(row, { status: a ? 'active' : 'running', pauseReason: null });
        answer = to === null ? 'Limit removed' : `Raised to ${usd(to)}`; e.log(c, 'you', `raised ${a ? `${a.name}’s` : 'the company'} budget to ${to === null ? 'no limit' : usd(to)}`, { agentId: a?.id });
      } else if (pick === 'keep') answer = 'Kept paused';
    } else if (d.kind === 'problem') {
      if (pick === 'retry') { if (note) e.note(t, 'you', note); e.setTask(t.id, { status: 'todo', tries: 0, turns: 0 }); answer = 'Try again'; e.log(c, 'you', 'asked to try again', { taskId: t.id }); }
      else if (pick === 'cancel') { e.setTask(t.id, { status: 'cancelled' }); answer = 'Cancelled'; e.log(c, 'you', 'cancelled this', { taskId: t.id }); }
    }
    if (!answer) fail('Choose one of the answers.');
    Object.assign(e.edit('decisions', d.id), { status: 'answered', choice: pick || null, answer, answeredAt: e.now() });
  },
  'decision.undo'(e, c, x) {
    const d = e.get('decisions', x.id, c), t = d.taskId && e.db.tasks.get(d.taskId);
    if (d.status !== 'answered' || d.kind !== 'review' || d.choice !== 'approve' || t?.status !== 'done') fail('This can no longer be undone.');
    Object.assign(e.edit('decisions', d.id), { status: 'open', choice: null, answer: null, answeredAt: null });
    e.setTask(t.id, { status: 'needs' }); e.log(c, 'you', 'took back the approval', { taskId: t.id });
  },

  'routine.save'(e, c, x) {
    const schedule = checkSchedule(x.schedule), on = x.on !== false, agentId = e.person(c, x.agentId);
    if (on && (!agentId || agentId === 'you')) fail('Choose who should do this.');
    const row = { title: text(x.title, 'The routine', 300), details: maybe(x.details), agentId, goalId: x.goalId ? e.get('goals', x.goalId, c).id : null, review: !!x.review, schedule, on, nextAt: nextRun(schedule, e.now()) };
    if (x.id) { e.get('routines', x.id, c); Object.assign(e.edit('routines', x.id), row); e.log(c, 'you', `changed the routine “${row.title}”`); return { id: x.id }; }
    const r = e.add('routines', { companyId: c, ...row, lastAt: null, createdAt: e.now() });
    e.log(c, 'you', `set up the routine “${r.title}”`);
    return { id: r.id };
  },
  'routine.toggle'(e, c, x) {
    const r = e.get('routines', x.id, c);
    if (!r.on && !r.agentId) fail('Choose who should do this first.');
    Object.assign(e.edit('routines', r.id), { on: !r.on, nextAt: nextRun(r.schedule, e.now()) });
    e.log(c, 'you', `turned ${r.on ? 'on' : 'off'} the routine “${r.title}”`);
  },
  'routine.run'(e, c, x) { const next = e.get('routines', x.id, c).nextAt, t = e.fire(e.db.routines.get(x.id)); e.edit('routines', x.id).nextAt = next; if (!t) fail('The last one is still open.', 409); return { id: t.id }; },
  'routine.remove'(e, c, x) { const r = e.get('routines', x.id, c); e.drop('routines', r.id); e.log(c, 'you', `removed the routine “${r.title}”`); },
};
