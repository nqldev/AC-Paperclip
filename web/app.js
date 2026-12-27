import { render, useCallback, useEffect, useRef, useState } from './vendor/preact.js';
import { connect } from './api.js';
import { describe } from './core/schedule.js';
import { TEAMS } from './core/teams.js';
import { AgentForm, AgentPanel, Answer, Composer, Evidence, GoalForm, Palette, people, RoutineForm, RunnerFields, Settings, TaskPanel, waiting } from './panels.js';
import { ago, byKey, clock, count, Dialog, Face, Field, html, Icon, Messages, Meter, mood, MOOD, names, Pick, store, Switch, took, usd, Who, You } from './ui.js';

const PAGES = [['today', 'Today'], ['work', 'Work'], ['team', 'Team'], ['routines', 'Routines'], ['spending', 'Spending'], ['history', 'History']];
const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const live = (s) => s.agents.filter((a) => a.status !== 'removed');
const openAsks = (s) => s.decisions.filter((d) => d.status === 'open').sort((a, b) => rank(s, a) - rank(s, b) || a.createdAt - b.createdAt);
// Whatever holds up the most work comes first.
const rank = (s, d) => (d.kind === 'hire' ? 2 : d.taskId ? (s.tasks.some((t) => t.blockedBy.includes(d.taskId)) || s.tasks.find((t) => t.id === d.taskId)?.urgent ? 0 : 1) : 1);
const headline = (s, d) => {
  const n = s.agents.find((a) => a.id === d.agentId)?.name || 'Someone';
  return { review: `${n} finished this and wants you to check it`, question: `${n} has a question`, hire: 'A new teammate?', budget: 'Paused by a budget', problem: `${n} is stuck` }[d.kind];
};

/* ---------- Today ---------- */
function Crew({ s, ui }) {
  return html`<ul class="crew" aria-label="Your team right now">${live(s).map((a) => {
    const m = mood(s, a), run = s.runs.find((r) => r.agentId === a.id && r.status === 'running'), task = run && s.tasks.find((t) => t.id === run.taskId);
    return html`<li key=${a.id}><button class=${m} onClick=${() => ui.agent(a.id)}>
      <span class="seat">${m === 'asking' && html`<i class="sign">?</i>`}<${Face} a=${a} mood=${m} size=${96}/>${m === 'working' && html`<i class="laptop"></i>`}</span>
      <b>${a.name}</b><span>${m === 'working' ? run.steps.at(-1)?.text || task?.title : a.pauseReason === 'budget' ? 'Budget used up' : MOOD[m]}</span></button></li>`;
  })}<li><button class="new" onClick=${ui.hire}><span class="seat"><i class="ghost"><${Icon} i="plus"/></i></span><b>Add</b><span>a teammate</span></button></li></ul>`;
}
function Today({ s, act, ui }) {
  const asks = openAsks(s), [picked, setPicked] = useState(null), open = asks.find((d) => d.id === picked) || asks[0];
  const busy = live(s).filter((a) => mood(s, a) === 'working').map((a) => a.name);
  const done = s.tasks.filter((t) => t.status === 'done').sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5), mine = s.tasks.filter((t) => t.assigneeId === 'you' && t.status === 'todo');
  return html`<div class="hero"><div class="top"><div><h1>${asks.length ? `${NUM[asks.length] || asks.length} ${asks.length === 1 ? 'thing needs' : 'things need'} you` : 'Nothing needs you'}</h1>
      <p>${s.company.status === 'paused' ? 'Everyone is paused.' : busy.length ? `${names(busy)} ${busy.length === 1 ? 'is' : 'are'} working.` : 'Nobody is working right now.'} ${usd(s.spend.total)}${s.company.budget !== null ? ` of ${usd(s.company.budget)}` : ''} spent this month.</p></div>
      <button class="ask-bar" onClick=${() => ui.compose()}><${Icon} i="plus"/>What do you need done?</button></div><${Crew} s=${s} ui=${ui}/></div>
  <main class="split"><section aria-label="Needs you">
    ${!asks.length && html`<div class="empty"><h2>You are all caught up</h2><p>Finished work, questions and budget stops will show up here.</p><button class="main" onClick=${() => ui.compose()}>Give someone a task</button></div>`}
    <ul class="asks">${asks.map((d) => html`<li key=${d.id} class=${d === open ? 'open' : ''}>
      <button class="askhead" aria-expanded=${d === open} onClick=${() => setPicked(d.id)}><${Who} s=${s} id=${d.agentId || 'you'} size=${d === open ? 52 : 36} name=${false}/><span><small>${headline(s, d)}, ${ago(d.createdAt)}</small><strong>${d.title}</strong></span></button>
      ${d === open && html`<div class="askbody"><${Evidence} s=${s} d=${d}/><${Answer} s=${s} d=${d} act=${act}/>${d.taskId && html`<button class="link" onClick=${() => ui.task(d.taskId)}>See the whole task</button>`}</div>`}</li>`)}</ul></section>
  <aside>
    ${mine.length > 0 && html`<section><h2>Your own list</h2><ul class="rows">${mine.map((t) => html`<li key=${t.id} class="tick"><button aria-label=${`Mark ${t.title} done`} class="box" onClick=${() => act('task.done', { id: t.id }, 'Done', () => act('task.reopen', { id: t.id }, 'Open again'))}><${Icon} i="check"/></button><button onClick=${() => ui.task(t.id)}><span>${t.title}</span></button></li>`)}</ul></section>`}
    <section><h2>Goals</h2>${s.goals.map((g) => { const ts = s.tasks.filter((t) => t.goalId === g.id && t.status !== 'cancelled'), n = ts.filter((t) => t.status === 'done').length;
      return html`<button key=${g.id} class="goal" onClick=${() => ui.goal(g.id)}><b>${g.title}</b><span class="track"><i style=${`width:${ts.length ? (n / ts.length) * 100 : 0}%`}></i></span><small>${g.status === 'done' ? 'Reached' : ts.length ? `${n} of ${count(ts.length, 'task')} done` : 'No tasks yet'}</small></button>`; })}<button class="link" onClick=${() => ui.goal()}>Add a goal</button></section>
    <section><h2>Just finished</h2>${!done.length && html`<p class="soft">Finished work will be listed here.</p>`}<ul class="rows">${done.map((t) => html`<li key=${t.id}><button onClick=${() => ui.task(t.id)}><${Who} s=${s} id=${t.assigneeId} size=${28} name=${false}/><span>${t.title}</span><small>${ago(t.updatedAt)}</small></button></li>`)}</ul></section>
  </aside></main>`;
}

/* ---------- Work ---------- */
function Card({ s, t, ui }) {
  const run = t.status === 'working' && s.runs.find((r) => r.id === t.lock), wait = waiting(s, t), a = s.agents.find((x) => x.id === t.assigneeId), d = s.decisions.find((x) => x.taskId === t.id && x.status === 'open' && x.kind !== 'hire');
  const line = run ? run.steps.at(-1)?.text || 'Starting' : t.status === 'needs' && d ? { review: 'Ready for you to check', question: 'Has a question', problem: 'Stuck' }[d.kind] : t.status === 'todo' && wait.length ? `After ${names(wait.map((w) => w.key))}` : t.status === 'todo' && a?.status === 'paused' ? `${a.name} is paused` : t.status === 'todo' && !t.assigneeId ? 'Needs someone' : '';
  return html`<li><button class=${`card ${t.status}`} onClick=${() => ui.task(t.id)}><small>${t.key}${t.urgent ? ', urgent' : ''}</small><b>${t.title}</b>${line && html`<span class="line">${line}</span>`}<${Who} s=${s} id=${t.assigneeId} size=${28}/></button></li>`;
}
const COLS = [['todo', 'Up next'], ['working', 'Working'], ['needs', 'Needs you'], ['done', 'Done']];
function Work({ s, ui }) {
  const saved = store.get('work') || {}, [q, setQ] = useState(''), [who, setWho] = useState(saved.who || ''), [goal, setGoal] = useState(saved.goal || ''), [col, setCol] = useState('needs'), [all, setAll] = useState(false);
  useEffect(() => store.set('work', { who, goal }), [who, goal]);
  const hit = s.tasks.filter((t) => (!who || t.assigneeId === who) && (!goal || t.goalId === goal) && `${t.key} ${t.title} ${t.details}`.toLowerCase().includes(q.trim().toLowerCase()));
  const order = { todo: (a, b) => b.urgent - a.urgent || !!waiting(s, a).length - !!waiting(s, b).length || byKey(b, a), done: (a, b) => b.updatedAt - a.updatedAt };
  const of = (c) => hit.filter((t) => t.status === c || (c === 'done' && all && t.status === 'cancelled')).sort(order[c] || byKey);
  return html`<${Head} title="Work"><div class="filters"><label class="sr" for="w-q">Search tasks</label><input id="w-q" type="search" placeholder="Search tasks" value=${q} onInput=${(e) => setQ(e.target.value)}/>
      <label class="sr" for="w-who">Who</label><${Pick} id="w-who" value=${who} onChange=${setWho} options=${[['', 'Everyone'], ...people(s).slice(1)]}/><label class="sr" for="w-goal">Goal</label><${Pick} id="w-goal" value=${goal} onChange=${setGoal} options=${[['', 'All goals'], ...s.goals.map((g) => [g.id, g.title])]}/></div><//>
    <main><div class="tabs">${COLS.map(([c, l]) => html`<button key=${c} aria-pressed=${c === col} onClick=${() => setCol(c)}>${l} ${of(c).length}</button>`)}</div>
    <div class="board">${COLS.map(([c, l]) => { const ts = of(c), show = c === 'done' && !all ? ts.slice(0, 12) : ts;
      return html`<section key=${c} class=${`${c} ${c === col ? 'shown' : ''}`}><h2>${l} <span>${ts.length}</span></h2><ul>${show.map((t) => html`<${Card} key=${t.id} s=${s} t=${t} ui=${ui}/>`)}</ul>
        ${!ts.length && html`<p class="soft">${{ todo: 'Nothing is queued.', working: 'Nobody is on a task right now.', needs: 'Nothing is waiting for you.', done: 'Nothing finished yet.' }[c]}</p>`}
        ${c === 'todo' && html`<button class="link" onClick=${() => ui.compose()}>Add a task</button>`}${c === 'done' && !all && (ts.length > 12 || hit.some((t) => t.status === 'cancelled')) && html`<button class="link" onClick=${() => setAll(true)}>Show everything, with cancelled tasks</button>`}</section>`; })}</div></main>`;
}

/* ---------- Team ---------- */
function Branch({ s, id, ui }) {
  const kids = live(s).filter((a) => (a.leadId || null) === id);
  return kids.length ? html`<ul>${kids.map((a) => { const m = mood(s, a), used = s.spend.byAgent[a.id] || 0, n = s.tasks.filter((t) => t.assigneeId === a.id && !['done', 'cancelled'].includes(t.status)).length;
    return html`<li key=${a.id}><button class=${`person ${m}`} onClick=${() => ui.agent(a.id)}><${Face} a=${a} mood=${m} size=${60}/><b>${a.name}</b><span>${a.role}</span><span class=${`state ${m}`}>${MOOD[m]}</span>
      <small>${count(n, 'task')}, ${usd(used)}${a.budget !== null ? ` of ${usd(a.budget)}` : ''}</small><${Meter} used=${used} limit=${a.budget} label=${`${a.name} used ${usd(used)}`}/></button><${Branch} s=${s} id=${a.id} ui=${ui}/></li>`; })}</ul>` : null;
}
const Team = ({ s, ui }) => html`<${Head} title="Team"><button class="light" onClick=${ui.hire}><${Icon} i="plus"/>Add an agent</button><//>
  <main><div class="scroll"><div class="org"><ul><li><span class="person boss"><${You} size=${60}/><b>You</b><span>Set goals, answer questions</span></span><${Branch} s=${s} id=${null} ui=${ui}/></li></ul></div></div></main>`;

/* ---------- Routines ---------- */
const Routines = ({ s, act, ui }) => html`<${Head} title="Routines"><button class="light" onClick=${() => ui.routine()}><${Icon} i="plus"/>New routine</button><//>
  <main class="narrow">${!s.routines.length ? html`<div class="empty"><h2>No routines yet</h2><p>A routine gives someone the same task on a schedule, such as a weekly summary every Friday.</p><button class="main" onClick=${() => ui.routine()}>Set one up</button></div>`
    : html`<ul class="routines">${s.routines.map((r) => { const last = s.tasks.filter((t) => t.routineId === r.id).sort(byKey)[0], still = last && !['done', 'cancelled'].includes(last.status);
      return html`<li key=${r.id} class=${r.on ? '' : 'off'}><${Who} s=${s} id=${r.agentId} size=${48} name=${false}/><button class="body" onClick=${() => ui.routine(r.id)}><b>${r.title}</b><span>${describe(r.schedule)}, ${s.agents.find((a) => a.id === r.agentId)?.name || 'nobody yet'}</span><small>${r.on ? `Next: ${new Date(r.nextAt).toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}` : 'Off'}${still ? `. ${last.key} is still open, so the next turn is skipped until it closes` : ''}</small></button>
        <button disabled=${still || !r.agentId} onClick=${() => act('routine.run', { id: r.id }, 'Started')}>Run now</button><${Switch} id=${`sw-${r.id}`} on=${r.on} onChange=${() => act('routine.toggle', { id: r.id }, r.on ? 'Turned off' : 'Turned on')}><span class="sr">${r.title}</span><//></li>`; })}</ul>`}</main>`;

/* ---------- Spending ---------- */
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function Daily({ s }) {
  const days = Array.from({ length: 30 }, (_, i) => { const d = new Date(s.now); d.setDate(d.getDate() - 29 + i); return { d, v: s.spend.daily[dayKey(d)] || 0 }; });
  const top = Math.max(1, ...days.map((x) => x.v)), step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 5000].find((x) => top / x <= 4) || top / 4, max = Math.ceil(top / step) * step;
  const [at, setAt] = useState(null), long = (d) => d.toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' });
  return html`<figure class="daily"><figcaption><h2>Each day, last 30 days</h2><p class="soft" aria-live="polite">${at !== null ? `${long(days[at].d)}: ${usd(days[at].v)}` : `Most in one day: ${usd(top)}`}</p></figcaption>
    <div class="plot" onMouseLeave=${() => setAt(null)}>${Array.from({ length: Math.round(max / step) + 1 }, (_, i) => html`<span class="grid" style=${`bottom:${(i * step / max) * 100}%`}><em>$${i * step}</em></span>`)}
      <div class="bars">${days.map((x, i) => html`<button key=${dayKey(x.d)} class=${at === i ? 'on' : ''} aria-label=${`${long(x.d)}: ${usd(x.v)}`} onMouseEnter=${() => setAt(i)} onFocus=${() => setAt(i)} onClick=${() => setAt(i)}><i style=${`height:${(x.v / max) * 100}%`}></i></button>`)}</div></div>
    <div class="days"><span>${long(days[0].d)}</span><span>${long(days[15].d)}</span><span>Today</span></div></figure>`;
}
function Limit({ a, act }) {
  const [v, set] = useState(null);
  return v === null ? html`<button class="link" onClick=${() => set(a.budget ?? '')} aria-label=${`Change ${a.name}’s budget`}>${a.budget === null ? 'No limit' : usd(a.budget)}</button>`
    : html`<form class="line" onSubmit=${async (e) => { e.preventDefault(); if (await act('agent.update', { id: a.id, budget: v }, 'Budget saved')) set(null); }}><label class="sr" for=${`b-${a.id}`}>${a.name}’s budget</label><input id=${`b-${a.id}`} type="number" min="0" step="any" autofocus value=${v} onInput=${(e) => set(e.target.value)}/><button>Save</button></form>`;
}
function Spending({ s, act, ui }) {
  const total = s.spend.total, limit = s.company.budget, now = new Date(s.now), last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(), pace = (total / Math.max(1, now.getDate())) * last;
  const rows = s.agents.filter((a) => a.status !== 'removed' || s.spend.byAgent[a.id]).map((a) => ({ a, used: s.spend.byAgent[a.id] || 0 })).sort((x, y) => y.used - x.used);
  return html`<div class="hero money"><div class="top"><div><h1>${usd(total)} this month</h1><p>${limit === null ? 'No company limit is set.' : `${usd(Math.max(0, limit - total))} left of ${usd(limit)}.`} At this pace the month ends near ${usd(Math.round(pace))}.</p></div><button class="light" onClick=${ui.settings}>Change the limit</button></div>
      ${limit !== null && html`<div class="tank" role="img" aria-label=${`${usd(total)} of ${usd(limit)}`}><i style=${`width:${Math.min(100, (total / limit) * 100)}%`}></i>${pace < limit && html`<u style=${`left:${(pace / limit) * 100}%`}><span>End of month</span></u>`}</div>`}</div>
    <main><${Daily} s=${s}/><section><h2>Who spent it</h2><p class="soft">When someone reaches their limit they pause, and you are asked.</p><div class="ledger">${rows.map(({ a, used }) => html`<div key=${a.id}><${Face} a=${a} mood=${mood(s, a)} size=${40}/><button class="link" onClick=${() => ui.agent(a.id)}>${a.name}</button><${Meter} used=${used} limit=${a.budget} label=${`${usd(used)} used`}/><b>${usd(used)}</b><span class="lim">${a.status === 'removed' ? 'Left the team' : html`of <${Limit} a=${a} act=${act}/>`}</span></div>`)}</div></section></main>`;
}

/* ---------- History ---------- */
function History({ s, ui }) {
  const [who, setWho] = useState(''), rows = s.events.filter((e) => !who || e.who === who), groups = [];
  for (const e of rows) { const d = new Date(e.at).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' }); if (groups.at(-1)?.[0] !== d) groups.push([d, []]); groups.at(-1)[1].push(e); }
  return html`<${Head} title="History"><div class="filters"><label class="sr" for="h-who">Who</label><${Pick} id="h-who" value=${who} onChange=${setWho} options=${[['', 'Everyone'], ...s.agents.map((a) => [a.id, a.name]), ['you', 'You'], ['system', 'AC-Paperclip']]}/></div><//>
    <main class="narrow">${!rows.length && html`<p class="soft">Nothing here yet.</p>`}${groups.map(([d, es]) => html`<section key=${d}><h2>${d}</h2><ul class="log">${es.map((e) => { const t = e.taskId && s.tasks.find((x) => x.id === e.taskId);
      return html`<li key=${e.id}><time>${clock(e.at)}</time>${e.who === 'system' ? html`<span class="who"><img src="icon.svg" alt="" width="28" height="28"/></span>` : html`<${Who} s=${s} id=${e.who} size=${28} name=${false}/>`}<p><b>${e.who === 'you' ? 'You' : e.who === 'system' ? 'AC-Paperclip' : s.agents.find((a) => a.id === e.who)?.name}</b> ${e.what}${t && html`${' '}<button class="link" onClick=${() => ui.task(t.id)}>${t.key} ${t.title}</button>`}</p></li>`; })}</ul></section>`)}</main>`;
}

const Head = ({ title, children }) => html`<div class="hero small"><div class="top"><h1>${title}</h1>${children}</div></div>`;

/* ---------- First run ---------- */
function Welcome({ api, act, done, cancel }) {
  const [f, set] = useState({ name: '', goal: '', team: 'product', budget: 50, runner: { type: 'practice' } }), [claude, setClaude] = useState(null), t = TEAMS.find((x) => x.id === f.team);
  useEffect(() => { api.setup().then((r) => { setClaude(r.claude); if (r.claude) set((x) => ({ ...x, runner: { type: 'claude', access: 'read' } })); }); }, []);
  const go = async (e) => { e.preventDefault(); const r = await act('company.create', { name: f.name, goal: f.goal, budget: f.budget, runner: f.runner, people: t.people }, `${t.people[0].name} is planning the first steps`); if (r) done(r.companyId); };
  return html`<div class="welcome"><div class="hero"><div class="top"><div><h1>Put a team of agents to work</h1><p>Say what you want. They plan it, do it, and come to you when something needs a decision.</p></div>${cancel && html`<button class="light" onClick=${cancel}>Back</button>`}</div>
    <ul class="crew">${t.people.map((p, i) => html`<li key=${p.name}><button type="button" class="free" tabindex="-1"><span class="seat"><${Face} a=${{ look: i }} size=${96}/></span><b>${p.name}</b><span>${p.role}</span></button></li>`)}</ul></div>
    <main class="narrow"><form onSubmit=${go}><${Field} id="s-goal" label="What do you want to reach?"><input id="s-goal" class="big" required autofocus value=${f.goal} onInput=${(e) => set({ ...f, goal: e.target.value })} placeholder="Launch our booking app by spring"/><//>
      <${Field} id="s-name" label="What is your company or project called?"><input id="s-name" required value=${f.name} onInput=${(e) => set({ ...f, name: e.target.value })}/><//>
      <fieldset><legend>Pick a team. You can change it any time.</legend><div class="teams">${TEAMS.map((x) => html`<label key=${x.id} class=${x.id === f.team ? 'on' : ''}><input type="radio" name="team" value=${x.id} checked=${x.id === f.team} onChange=${() => set({ ...f, team: x.id })}/><b>${x.name}</b><span>${x.about}</span><small>${x.people.map((p) => p.role).join(', ')}</small></label>`)}</div></fieldset>
      <${RunnerFields} r=${f.runner} set=${(runner) => set({ ...f, runner })} demo=${api.demo}/>${claude && html`<p class="soft">Found ${claude}.</p>`}
      <${Field} id="s-budget" label="Most they may spend each month, in dollars" hint="Everyone stops when this is reached."><input id="s-budget" type="number" min="1" step="any" value=${f.budget} onInput=${(e) => set({ ...f, budget: e.target.value })}/><//>
      <footer><button class="main">Start</button><button type="button" onClick=${async () => done((await api.sample()).companyId)}>Look around a sample company</button></footer></form></main></div>`;
}

/* ---------- Shell ---------- */
function App({ api }) {
  const [s, setS] = useState(null), [page, setPage] = useState(location.hash.slice(1)), [panel, setPanel] = useState(null), [toast, setToast] = useState(null), [lost, setLost] = useState(false), [fresh, setFresh] = useState(false), [, beat] = useState(0);
  const cid = useRef(store.get('company')), wipe = useRef();
  const load = useCallback(async () => {
    try { const n = await api.state(cid.current); if (!n.company && n.companies.length) { cid.current = n.companies[0].id; store.set('company', cid.current); return load(); } if (n.company) cid.current = n.company.id; setS(n); setLost(false); } catch { setLost(true); }
  }, []);
  const say = (text, bad, undo) => { clearTimeout(wipe.current); setToast({ text, bad, undo }); wipe.current = setTimeout(() => setToast(null), undo || bad ? 8000 : 3500); };
  const act = useCallback(async (cmd, args, msg, undo) => { try { const r = await api.do(cmd, cid.current, args); await load(); if (msg) say(msg, false, undo); return r; } catch (e) { say(e.message, true); return null; } }, []);
  act.say = say;
  const switchTo = (id) => { cid.current = id; store.set('company', id); setPanel(null); setFresh(false); load(); };
  useEffect(() => { api.watch(load, setLost); const h = () => setPage(location.hash.slice(1)); addEventListener('hashchange', h); const t = setInterval(() => beat((n) => n + 1), 20000); return () => { removeEventListener('hashchange', h); clearInterval(t); }; }, []);
  const go = (id) => { location.hash = id; setPanel(null); scrollTo(0, 0); };
  const show = (k) => (id, extra) => setPanel({ k, id: typeof id === 'string' ? id : null, ...extra });
  const ui = { go, pages: PAGES, task: show('task'), agent: show('agent'), hire: () => setPanel({ k: 'hire' }), routine: show('routine'), goal: show('goal'), settings: () => setPanel({ k: 'settings' }), find: () => setPanel({ k: 'find' }),
    compose: (start = {}, title) => { if (title) store.set('draft:task-title', title); setPanel({ k: 'compose', start }); }, toggle: () => act(s.company.status === 'running' ? 'company.pause' : 'company.resume', {}, s.company.status === 'running' ? 'Everyone is paused' : 'Everyone is back at work') };
  const keys = useRef(); keys.current = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && s?.company && !fresh) { e.preventDefault(); if (!panel) ui.find(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey || panel || !s?.company || fresh || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === 'n') { e.preventDefault(); ui.compose(); } if (e.key === '/') { e.preventDefault(); ui.find(); } if (/^[1-6]$/.test(e.key)) go(PAGES[e.key - 1][0]);
  };
  useEffect(() => { const k = (e) => keys.current(e); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  const at = PAGES.some((p) => p[0] === page) ? page : 'today', Page = { today: Today, work: Work, team: Team, routines: Routines, spending: Spending, history: History }[at];
  useEffect(() => { const a = document.querySelector('nav [aria-current]'); if (a) a.parentElement.scrollLeft = a.offsetLeft - a.parentElement.clientWidth / 2 + a.offsetWidth / 2; }, [at, !!s]);
  const n = s?.company ? openAsks(s).length : 0;
  useEffect(() => { if (s?.company) document.title = api.demo ? 'AC-Paperclip' : `${n ? `(${n}) ` : ''}${s.company.name}`; }, [n, s?.company?.name]);
  const toasts = html`<div class="toasts" role="status">${toast && html`<p class=${toast.bad ? 'bad' : ''}>${toast.text}${toast.undo && html`<button onClick=${() => { const u = toast.undo; setToast(null); u(); }}>Undo</button>`}<button aria-label="Dismiss" onClick=${() => setToast(null)}><${Icon} i="close"/></button></p>`}</div>`;
  const note = html`${lost && html`<p class="lost" role="alert">Not connected. Trying again. What you see may be out of date.</p>`}${!panel && toasts}`;
  if (!s) return html`<p class="boot">Opening AC-Paperclip…</p>${note}`;
  if (!s.company || fresh) return html`<${Welcome} api=${api} act=${act} done=${switchTo} cancel=${s.company && (() => setFresh(false))}/>${note}`;
  const close = () => setPanel(null), P = panel || {}, stopped = s.company.status === 'paused';
  return html`<${Messages.Provider} value=${panel ? toasts : null}><header class="bar"><a class="logo" href="#today"><img src="icon.svg" alt="" width="32" height="32"/><span>AC-Paperclip</span></a>
      <label class="sr" for="company">Company</label><select id="company" value=${s.company.id} onChange=${(e) => { if (e.target.value === '+') { e.target.value = s.company.id; setFresh(true); } else switchTo(e.target.value); }}>${s.companies.map((c) => html`<option key=${c.id} value=${c.id} selected=${c.id === s.company.id}>${c.name}${c.waiting && c.id !== s.company.id ? ` (${c.waiting})` : ''}</option>`)}<option value="+">New company…</option></select>
      <nav aria-label="Pages">${PAGES.map(([id, l]) => html`<a key=${id} href=${`#${id}`} aria-current=${id === at ? 'page' : null}>${l}${id === 'today' && n > 0 && html`<i>${n}</i>`}</a>`)}</nav>
      <div class="tools"><button class="round" aria-label="Find anything" title="Find anything (Ctrl K)" onClick=${ui.find}><${Icon} i="search"/></button><button class="round" aria-label=${stopped ? 'Start everyone' : 'Pause everyone'} title=${stopped ? 'Start everyone' : 'Pause everyone'} onClick=${ui.toggle}><${Icon} i=${stopped ? 'play' : 'pause'}/></button><button class="round" aria-label="Company settings" title="Company settings" onClick=${ui.settings}><${Icon} i="gear"/></button><button class="light" title="New task (N)" onClick=${() => ui.compose()}><${Icon} i="plus"/><span>New task</span></button></div></header>
    ${stopped && html`<p class="stopped">Everyone is paused${s.company.pauseReason === 'budget' ? ' because the company budget is used up' : ''}. <button onClick=${s.company.pauseReason === 'budget' ? ui.settings : ui.toggle}>${s.company.pauseReason === 'budget' ? 'Change the budget' : 'Start everyone'}</button></p>`}
    <div class="page" key=${s.company.id + at}><${Page} s=${s} act=${act} ui=${ui}/></div>
    ${api.demo && html`<p class="demo">Demo with a made-up company. The agents practise: no AI runs and no money is spent. Changes stay in this browser.</p>`}
    ${P.k === 'compose' && html`<${Composer} s=${s} act=${act} close=${close} start=${P.start}/>`}
    ${P.k === 'task' && html`<${TaskPanel} key=${P.id} s=${s} id=${P.id} act=${act} close=${close} open=${ui.task}/>`}
    ${P.k === 'agent' && html`<${AgentPanel} key=${P.id} s=${s} id=${P.id} act=${act} close=${close} openTask=${ui.task} compose=${ui.compose} demo=${api.demo}/>`}
    ${P.k === 'hire' && html`<${Dialog} title="Add an agent" onClose=${close}><${AgentForm} s=${s} act=${act} demo=${api.demo} done=${close}/><//>`}
    ${P.k === 'routine' && html`<${RoutineForm} s=${s} r=${s.routines.find((r) => r.id === P.id)} act=${act} close=${close}/>`}
    ${P.k === 'goal' && html`<${GoalForm} g=${s.goals.find((g) => g.id === P.id)} act=${act} close=${close}/>`}
    ${P.k === 'settings' && html`<${Settings} s=${s} act=${act} close=${close} demo=${api.demo} reset=${api.reset} switchTo=${switchTo}/>`}
    ${P.k === 'find' && html`<${Palette} s=${s} close=${close} run=${ui}/>`}${note}<//>`;
}

connect().then((api) => { const root = document.getElementById('app'); root.replaceChildren(); render(html`<${App} api=${api}/>`, root); });
