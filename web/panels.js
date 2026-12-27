import { useEffect, useMemo, useRef, useState } from './vendor/preact.js';
import { DAYS } from './core/schedule.js';
import { TEAMS } from './core/teams.js';
import { ago, clock, count, Dialog, Face, Field, html, Icon, Meter, mood, MOOD, Pick, Prose, Switch, took, usd, useDraft, Who } from './ui.js';

const team = (s) => s.agents.filter((a) => a.status !== 'removed');
export const people = (s, none = 'Nobody yet') => [['', none], ...team(s).map((a) => [a.id, `${a.name}, ${a.role.toLowerCase()}`]), ['you', 'You']];
const goals = (s) => [['', 'No goal'], ...s.goals.filter((g) => g.status === 'active').map((g) => [g.id, g.title])];
const STATUS = { todo: 'Up next', working: 'Working', needs: 'Needs you', done: 'Done', cancelled: 'Cancelled' };
export const waiting = (s, t) => t.blockedBy.map((id) => s.tasks.find((x) => x.id === id)).filter((x) => x && !['done', 'cancelled'].includes(x.status));

const SKILLS = [[/engineer|develop|program/i, /\b(fix|bug|build|code|app|api|deploy|test|install|crash|speed)/i], [/design/i, /\b(design|draw|screen|logo|layout|icon|colou?r|mock)/i],
  [/market|writ|editor|content/i, /\b(write|email|post|copy|launch|blog|page|announce|newsletter|draft)/i], [/research|analy/i, /\b(compare|research|find|interview|source|survey|look into)/i],
  [/support|success/i, /\b(refund|customer|reply|answer|ticket|complaint)/i], [/lead|chief|ceo|manager/i, /\b(plan|goal|organi[sz]e|decide|split|coordinate)/i]];
/** Guesses who should do it from the words used. You can always change it. */
export function suggest(s, words) {
  const all = team(s), free = all.filter((a) => a.status === 'active');
  if (!words.trim()) return null;
  const named = all.find((a) => new RegExp(`\\b${a.name.replace(/[^\p{L}\p{N} ]/gu, '')}\\b`, 'iu').test(words));
  if (named) return named;
  for (const [role, re] of SKILLS) if (re.test(words)) { const a = free.find((x) => role.test(x.role)); if (a) return a; }
  return free.find((a) => !a.leadId) || free[0] || null;
}

export function Composer({ s, act, close, start = {} }) {
  const [title, setTitle] = useDraft('task-title', ''), [details, setDetails] = useDraft('task-details', '');
  const [who, setWho] = useState(start.assigneeId ?? null), [goalId, setGoal] = useState(start.goalId ?? s.goals.find((g) => g.status === 'active')?.id ?? '');
  const [review, setReview] = useState(true), [urgent, setUrgent] = useState(false), [after, setAfter] = useState('');
  const guess = useMemo(() => suggest(s, `${title} ${details}`), [title, details, s.agents]);
  const assigneeId = who ?? guess?.id ?? '', a = s.agents.find((x) => x.id === assigneeId);
  const send = async (e) => {
    e.preventDefault();
    const r = await act('task.create', { title, details, assigneeId, goalId, review: assigneeId === 'you' ? false : review, urgent, blockedBy: after ? [after] : [] }, a ? `${a.name} has it` : 'Task added');
    if (r) { setTitle(''); setDetails(''); close(); }
  };
  return html`<${Dialog} title="New task" onClose=${close}><form onSubmit=${send}>
    <${Field} id="t-title" label="What do you need done?"><input id="t-title" class="big" autofocus autocomplete="off" maxlength="300" value=${title} onInput=${(e) => setTitle(e.target.value)} placeholder="Fix the login page on phones"/><//>
    <${Field} id="t-details" label="Anything they should know?"><textarea id="t-details" rows="4" value=${details} onInput=${(e) => setDetails(e.target.value)} placeholder="Links, limits, what done looks like"></textarea><//>
    <div class="two"><${Field} id="t-who" label="Who" hint=${who === null && guess ? 'Suggested from what you wrote' : ''}><${Pick} id="t-who" value=${assigneeId} onChange=${setWho} options=${people(s)}/><//>
    <${Field} id="t-goal" label="Goal"><${Pick} id="t-goal" value=${goalId} onChange=${setGoal} options=${goals(s)}/><//></div>
    <details class="more"><summary>More options</summary><${Field} id="t-after" label="Start after"><${Pick} id="t-after" value=${after} onChange=${setAfter} options=${[['', 'Right away'], ...s.tasks.filter((t) => !['done', 'cancelled'].includes(t.status)).map((t) => [t.id, `${t.key} ${t.title}`])]}/><//>
      <${Switch} id="t-urgent" on=${urgent} onChange=${setUrgent}>Do this before other tasks<//></details>
    ${assigneeId !== 'you' && html`<${Switch} id="t-review" on=${review} onChange=${setReview}>Check with me before it counts as done<//>`}
    <footer><button class="main" disabled=${!title.trim()}>${a ? `Give to ${a.name}` : 'Add task'}</button></footer>
  </form><//>`;
}

/** The answer controls for anything that waits for you. Used on Today and inside a task. */
export function Answer({ s, d, act }) {
  const [note, setNote] = useDraft(`note-${d.id}`, ''), [writing, setWriting] = useState(!!note), box = useRef();
  const a = s.agents.find((x) => x.id === d.agentId), who = a?.name || 'the agent';
  const go = async (args, msg, undo) => { const r = await act('decision.answer', { id: d.id, ...args }, msg, undo); if (r) setNote(''); };
  const write = () => { setWriting(true); setTimeout(() => box.current?.focus()); };
  if (d.kind === 'review') return html`<div class="answer">
    ${writing && html`<label class="sr" for=${`n-${d.id}`}>What should change?</label><textarea id=${`n-${d.id}`} ref=${box} rows="3" value=${note} onInput=${(e) => setNote(e.target.value)} placeholder="What should change?"></textarea>`}
    <div class="row">${writing ? html`<button class="main" disabled=${!note.trim()} onClick=${() => go({ choice: 'changes', note }, `Sent back to ${who}`)}>Send back to ${who}</button><button class="plain" onClick=${() => { setWriting(false); setNote(''); }}>Never mind</button>`
      : html`<button class="main" onClick=${() => go({ choice: 'approve' }, 'Approved', () => act('decision.undo', { id: d.id }, 'Approval taken back'))}><${Icon} i="check"/>Approve</button><button onClick=${write}>Ask for changes</button>`}</div></div>`;
  if (d.kind === 'question') return html`<div class="answer"><div class="row">${d.options.map((o, i) => html`<button key=${o} class=${i ? '' : 'main'} onClick=${() => go({ choice: o }, `${who} has your answer`)}>${o}</button>`)}</div>
    <form class="line" onSubmit=${(e) => { e.preventDefault(); go({ note }, `${who} has your answer`); }}><label class="sr" for=${`n-${d.id}`}>Your answer</label><input id=${`n-${d.id}`} value=${note} onInput=${(e) => setNote(e.target.value)} placeholder=${d.options.length ? 'Or write your own' : 'Your answer'}/><button disabled=${!note.trim()}>Send</button></form></div>`;
  if (d.kind === 'hire') return html`<div class="answer"><div class="row"><button class="main" onClick=${() => go({ choice: 'approve' }, `${d.offer.name} joined the team`)}>Add ${d.offer.name}</button><button onClick=${() => go({ choice: 'decline' }, 'Declined')}>Not now</button></div></div>`;
  if (d.kind === 'problem') return html`<div class="answer"><label class="sr" for=${`n-${d.id}`}>A hint</label><input id=${`n-${d.id}`} value=${note} onInput=${(e) => setNote(e.target.value)} placeholder="Add a hint, if you have one"/>
    <div class="row"><button class="main" onClick=${() => go({ choice: 'retry', note }, `${who} is trying again`)}>Try again</button><button onClick=${() => go({ choice: 'cancel' }, 'Task cancelled')}>Cancel the task</button></div></div>`;
  const next = Math.ceil((Math.max(d.limit, a ? s.spend.byAgent[a.id] || 0 : s.spend.total) * 1.5) / 5) * 5 || 5;
  return html`<div class="answer"><form class="row" onSubmit=${(e) => { e.preventDefault(); go({ choice: 'raise', amount: e.target.amount.value }, 'Budget raised'); }}>
    <label class="dollars" for=${`n-${d.id}`}><span class="sr">New monthly budget</span>$<input id=${`n-${d.id}`} name="amount" type="number" min="1" step="any" defaultValue=${next} required/></label>
    <button class="main">Raise the budget</button><button type="button" onClick=${() => go({ choice: 'keep' }, 'Kept paused')}>Keep paused</button></form></div>`;
}
export function Evidence({ s, d }) {
  const a = s.agents.find((x) => x.id === d.agentId), run = d.runId && s.runs.find((r) => r.id === d.runId) || (d.kind === 'review' && s.runs.find((r) => r.taskId === d.taskId));
  if (d.kind === 'question') return d.context ? html`<${Prose} text=${d.context}/>` : null;
  if (d.kind === 'hire') return html`<${Prose} text=${d.body}/><p class="soft">${d.offer.name}, ${d.offer.role.toLowerCase()}. ${d.offer.budget === null ? 'No monthly limit.' : `Up to ${usd(d.offer.budget)} a month.`}</p>`;
  if (d.kind === 'budget') { const used = a ? s.spend.byAgent[a.id] || 0 : s.spend.total, left = s.tasks.filter((t) => t.status === 'todo' && (!a || t.assigneeId === a.id)).length;
    return html`<p>${a ? `${a.name} is` : 'Everyone is'} paused. ${count(left, 'task')} ${left === 1 ? 'is' : 'are'} waiting.</p><${Meter} used=${used} limit=${d.limit} label=${`${usd(used)} used`}/><p class="soft">${usd(used)} spent this month.</p>`; }
  return html`<div class="work"><${Prose} text=${d.body}/></div>${run && html`<p class="soft">${took(run)}, ${usd(run.cost)}</p>`}`;
}

export function TaskPanel({ s, id, act, close, open }) {
  const t = s.tasks.find((x) => x.id === id), [editing, setEditing] = useState(false), [msg, setMsg] = useDraft(`msg-${id}`, ''), [f, setF] = useState({});
  if (!t) return null;
  const runs = s.runs.filter((r) => r.taskId === id), live = runs.find((r) => r.status === 'running'), a = s.agents.find((x) => x.id === t.assigneeId);
  const asks = s.decisions.filter((d) => d.taskId === id && d.status === 'open' && d.kind !== 'hire'), thread = s.comments.filter((m) => m.taskId === id);
  const wait = waiting(s, t), parts = s.tasks.filter((x) => x.parentId === id), parent = s.tasks.find((x) => x.id === t.parentId), over = ['done', 'cancelled'].includes(t.status);
  const nameOf = (x) => (x === 'you' ? 'You' : s.agents.find((y) => y.id === x)?.name || 'Someone');
  const KIND = { result: 'handed this in', question: 'asked', changes: 'asked for changes', answer: 'answered', note: 'wrote' };
  return html`<${Dialog} side title=${t.key} keep=${editing} onClose=${close}>
    ${parent && html`<button class="link" onClick=${() => open(parent.id)}>Part of ${parent.key} ${parent.title}</button>`}
    ${editing ? html`<form onSubmit=${async (e) => { e.preventDefault(); if (await act('task.update', { id, ...f }, 'Saved')) setEditing(false); }}>
        <${Field} id="e-title" label="Task"><input id="e-title" value=${f.title} onInput=${(e) => setF({ ...f, title: e.target.value })}/><//>
        <${Field} id="e-details" label="Details"><textarea id="e-details" rows="6" value=${f.details} onInput=${(e) => setF({ ...f, details: e.target.value })}></textarea><//>
        <fieldset><legend>Start after</legend><div class="checks">${s.tasks.filter((x) => x.id !== id && (!['done', 'cancelled'].includes(x.status) || t.blockedBy.includes(x.id))).map((x) => html`<label key=${x.id}><input type="checkbox" checked=${f.blockedBy.includes(x.id)} onChange=${(e) => setF({ ...f, blockedBy: e.target.checked ? [...f.blockedBy, x.id] : f.blockedBy.filter((b) => b !== x.id) })}/>${x.key} ${x.title}</label>`)}</div></fieldset>
        <${Switch} id="e-review" on=${f.review} onChange=${(review) => setF({ ...f, review })}>Check with me before it counts as done<//><${Switch} id="e-urgent" on=${f.urgent} onChange=${(urgent) => setF({ ...f, urgent })}>Do this before other tasks<//>
        <div class="row"><button class="main">Save</button><button type="button" class="plain" onClick=${() => setEditing(false)}>Cancel</button></div></form>`
      : html`<h3 class="tasktitle">${t.title}</h3><p class="soft"><span class=${`tag ${t.status}`}>${STATUS[t.status]}</span> ${t.urgent ? 'Urgent. ' : ''}Added ${ago(t.createdAt)}</p>${t.details && html`<${Prose} text=${t.details}/>`}`}
    ${asks.map((d) => html`<section class="ask" key=${d.id}><h4>${d.kind === 'review' ? `${a?.name || 'They'} finished this. Is it right?` : d.title}</h4><${Evidence} s=${s} d=${d}/><${Answer} s=${s} d=${d} act=${act}/></section>`)}
    ${live && html`<section class="live"><h4><${Face} a=${a} mood="working" size=${36}/>${a?.name} is on it</h4><ol>${live.steps.slice(-5).map((x, i) => html`<li key=${x.at + i}>${x.text}</li>`)}</ol><p class="soft">${took(live)}, ${usd(live.cost)} so far</p></section>`}
    ${!over && wait.length > 0 && html`<p class="note">Starts when ${wait.map((w, i) => html`${i > 0 && ', '}<button class="link" onClick=${() => open(w.id)}>${w.key} ${w.title}</button>`)} ${wait.length === 1 ? 'is' : 'are'} done.</p>`}
    ${!over && t.status === 'todo' && a?.status === 'paused' && html`<p class="note">${a.name} is paused, so this is not moving.</p>`}
    <div class="two"><${Field} id="p-who" label="Who"><${Pick} id="p-who" value=${t.assigneeId} disabled=${over} onChange=${(v) => act('task.update', { id, assigneeId: v }, 'Moved')} options=${people(s)}/><//>
      <${Field} id="p-goal" label="Goal"><${Pick} id="p-goal" value=${t.goalId} onChange=${(v) => act('task.update', { id, goalId: v }, 'Saved')} options=${goals(s)}/><//></div>
    ${parts.length > 0 && html`<section><h4>${parts.filter((p) => p.status === 'done').length} of ${count(parts.length, 'part')} done</h4><ul class="rows">${parts.map((p) => html`<li key=${p.id}><button onClick=${() => open(p.id)}><${Who} s=${s} id=${p.assigneeId} name=${false}/><span>${p.title}</span><small>${STATUS[p.status]}</small></button></li>`)}</ul></section>`}
    <section><h4>Conversation</h4>${!thread.length && html`<p class="soft">Nothing yet. ${a ? `${a.name} reads your messages at the start of each run.` : ''}</p>`}
      <ul class="thread">${thread.map((m) => html`<li key=${m.id} class=${m.author === 'you' ? 'mine' : ''}><p class="soft"><${Who} s=${s} id=${m.author} name=${false}/><span><b>${nameOf(m.author)}</b> ${KIND[m.kind]}, ${ago(m.at)}</span></p><${Prose} text=${m.body}/></li>`)}</ul>
      <form class="line" onSubmit=${async (e) => { e.preventDefault(); if (await act('task.comment', { id, body: msg, reopen: over }, over ? 'Opened again with your message' : 'Message added')) setMsg(''); }}><label class="sr" for="p-msg">Message</label><input id="p-msg" value=${msg} onInput=${(e) => setMsg(e.target.value)} placeholder=${over ? 'Reply and open again' : 'Write a message'}/><button disabled=${!msg.trim()}>Send</button></form></section>
    ${runs.length > 0 && html`<details class="more"><summary>${count(runs.length, 'run')}, ${usd(runs.reduce((n, r) => n + r.cost, 0))}</summary><ul class="runs">${runs.map((r) => html`<li key=${r.id}><p><b>${nameOf(r.agentId)}</b> ${{ running: 'is working', done: 'finished', failed: 'hit a problem', stopped: 'was stopped' }[r.status]}, ${ago(r.startedAt)}, ${took(r)}, ${usd(r.cost)}</p>${r.note && html`<p class="soft">${r.note}</p>`}<ol>${r.steps.map((x) => html`<li>${clock(x.at)} ${x.text}</li>`)}</ol></li>`)}</ul></details>`}
    <footer>${!editing && !over && html`<button onClick=${() => { setF({ title: t.title, details: t.details, review: t.review, urgent: t.urgent, blockedBy: t.blockedBy }); setEditing(true); }}>Edit</button>`}
      ${!over && html`<button onClick=${() => act('task.done', { id }, 'Marked done', () => act('task.reopen', { id }, 'Open again'))}>Mark done</button><button class="bad" onClick=${() => act('task.cancel', { id }, 'Cancelled', () => act('task.reopen', { id }, 'Open again'))}>Cancel task</button>`}
      ${over && html`<button onClick=${() => act('task.reopen', { id }, 'Open again')}>Open again</button>`}</footer>
  <//>`;
}

const RUNS = [['practice', 'Practice, no real work'], ['claude', 'Claude Code on this computer'], ['command', 'Any command on this computer'], ['webhook', 'An agent at a web address']];
export function RunnerFields({ r, set, demo }) {
  const on = (k) => (e) => set({ ...r, [k]: e.target.value });
  return html`<${Field} id="r-type" label="Runs on" hint=${demo && r.type !== 'practice' ? 'Saved, but this demo only ever practises. Install AC-Paperclip to run it for real.' : r.type === 'practice' ? 'Acts out the work with made-up costs, so you can learn the app.' : ''}><${Pick} id="r-type" value=${r.type} onChange=${(type) => set({ ...r, type })} options=${RUNS}/><//>
    ${r.type === 'claude' && html`<div class="two"><${Field} id="r-model" label="Model" hint="Empty uses your default"><input id="r-model" value=${r.model || ''} onInput=${on('model')} placeholder="sonnet"/><//><${Field} id="r-access" label="May"><${Pick} id="r-access" value=${r.access || 'read'} onChange=${(access) => set({ ...r, access })} options=${[['read', 'Read and research'], ['edit', 'Also change files']]}/><//></div>`}
    ${r.type === 'command' && html`<${Field} id="r-command" label="Command" hint="Gets the task as text. Whatever it prints is the result."><input id="r-command" class="code" value=${r.command || ''} onInput=${on('command')} placeholder="my-agent --stdin"/><//>`}
    ${r.type === 'webhook' && html`<${Field} id="r-url" label="Web address"><input id="r-url" type="url" value=${r.url || ''} onInput=${on('url')} placeholder="https://agent.example.com/run"/><//><${Field} id="r-token" label="Token variable" hint="The name of an environment variable. The token itself is never stored here."><input id="r-token" class="code" value=${r.tokenEnv || ''} onInput=${on('tokenEnv')} placeholder="MY_AGENT_TOKEN"/><//>`}
    ${(r.type === 'claude' || r.type === 'command') && html`<${Field} id="r-folder" label="Folder" hint="Empty gives this agent its own folder"><input id="r-folder" class="code" value=${r.folder || ''} onInput=${on('folder')} placeholder="/home/me/project"/><//>`}`;
}

const ROLES = [...new Map(TEAMS.flatMap((t) => t.people).map((p) => [p.role, p])).values()];
export function AgentForm({ s, act, a, start = {}, demo, done, cancel }) {
  const [f, set] = useState(() => ({ name: a?.name || '', role: a?.role || '', instructions: a?.instructions || '', leadId: a ? a.leadId : start.leadId ?? team(s).find((x) => !x.leadId)?.id ?? null, budget: a ? a.budget : 30, runner: a?.runner || team(s)[0]?.runner || { type: 'practice' } }));
  const on = (k) => (e) => set({ ...f, [k]: e.target.value });
  const save = async (e) => { e.preventDefault(); const r = await act(a ? 'agent.update' : 'agent.hire', { ...(a ? { id: a.id } : {}), ...f }, a ? 'Saved' : `${f.name} joined the team`); if (r) done(); };
  return html`<form onSubmit=${save}>
    ${!a && html`<div class="chips" aria-label="Start from a role">${ROLES.map((p) => html`<button type="button" key=${p.role} aria-pressed=${f.role === p.role} onClick=${() => set({ ...f, role: p.role, instructions: p.instructions, name: f.name || (team(s).some((x) => x.name === p.name) ? '' : p.name) })}>${p.role}</button>`)}</div>`}
    <div class="two"><${Field} id="a-name" label="Name"><input id="a-name" required maxlength="60" value=${f.name} onInput=${on('name')}/><//><${Field} id="a-role" label="Role"><input id="a-role" required maxlength="80" value=${f.role} onInput=${on('role')}/><//></div>
    <${Field} id="a-how" label="How they should work"><textarea id="a-how" rows="4" value=${f.instructions} onInput=${on('instructions')}></textarea><//>
    <div class="two"><${Field} id="a-lead" label="Reports to"><${Pick} id="a-lead" value=${f.leadId} onChange=${(v) => set({ ...f, leadId: v || null })} options=${[['', 'You'], ...team(s).filter((x) => x.id !== a?.id).map((x) => [x.id, x.name])]}/><//>
      <${Field} id="a-budget" label="Monthly budget, in dollars" hint="Empty means no limit"><input id="a-budget" type="number" min="0" step="any" value=${f.budget ?? ''} onInput=${on('budget')}/><//></div>
    <${RunnerFields} r=${f.runner} set=${(runner) => set({ ...f, runner })} demo=${demo}/>
    <footer><button class="main">${a ? 'Save' : 'Add to the team'}</button>${cancel && html`<button type="button" class="plain" onClick=${cancel}>Cancel</button>`}</footer></form>`;
}
export function AgentPanel({ s, id, act, close, openTask, compose, demo }) {
  const a = s.agents.find((x) => x.id === id), [editing, setEditing] = useState(false), [sure, setSure] = useState(false);
  if (!a || a.status === 'removed') return null;
  const m = mood(s, a), used = s.spend.byAgent[a.id] || 0, mine = s.tasks.filter((t) => t.assigneeId === id), openTasks = mine.filter((t) => !['done', 'cancelled'].includes(t.status)), lead = s.agents.find((x) => x.id === a.leadId);
  return html`<${Dialog} side title=${a.name} keep=${editing} onClose=${close}>
    <div class="hello"><${Face} a=${a} mood=${m} size=${88}/><div><p>${a.role}, reports to ${lead?.name || 'you'}</p><p class="soft">${MOOD[m]}${a.pauseReason === 'budget' ? ', budget used up' : ''}</p></div></div>
    ${editing ? html`<${AgentForm} s=${s} act=${act} a=${a} demo=${demo} done=${() => setEditing(false)} cancel=${() => setEditing(false)}/>` : html`
    <div class="row"><button class="main" onClick=${() => compose({ assigneeId: id })}>Give a task</button><button onClick=${() => setEditing(true)}>Edit</button>
      ${a.status === 'paused' ? html`<button onClick=${() => act('agent.resume', { id }, `${a.name} is back`)}><${Icon} i="play"/>Start again</button>` : html`<button onClick=${() => act('agent.pause', { id }, `${a.name} is paused`, () => act('agent.resume', { id }, `${a.name} is back`))}><${Icon} i="pause"/>Pause</button>`}</div>
    <section><h4>This month</h4><p>${usd(used)}${a.budget !== null ? ` of ${usd(a.budget)}` : ', no limit'}</p>${a.budget !== null && html`<${Meter} used=${used} limit=${a.budget} label=${`${usd(used)} of ${usd(a.budget)}`}/>`}</section>
    <section><h4>${count(openTasks.length, 'open task')}</h4><ul class="rows">${openTasks.map((t) => html`<li key=${t.id}><button onClick=${() => openTask(t.id)}><span>${t.title}</span><small>${waiting(s, t).length && t.status === 'todo' ? 'Waiting' : STATUS[t.status]}</small></button></li>`)}</ul></section>
    <section><h4>How ${a.name} works</h4>${a.instructions ? html`<${Prose} text=${a.instructions}/>` : html`<p class="soft">No instructions yet.</p>`}<p class="soft">Runs on: ${RUNS.find((r) => r[0] === a.runner.type)[1]}</p></section>
    <footer>${sure ? html`<p>Open tasks go to ${lead?.name || 'nobody'}. History stays.</p><button class="bad" onClick=${async () => { if (await act('agent.remove', { id }, `${a.name} was removed`)) close(); }}>Remove ${a.name}</button><button class="plain" onClick=${() => setSure(false)}>Keep</button>` : html`<button class="bad" onClick=${() => setSure(true)}>Remove from team</button>`}</footer>`}
  <//>`;
}

export function RoutineForm({ s, r, act, close }) {
  const [f, set] = useState(() => ({ title: r?.title || '', details: r?.details || '', agentId: r?.agentId || team(s)[0]?.id || '', goalId: r?.goalId || '', review: r?.review ?? false, on: r?.on ?? true, schedule: { at: '09:00', day: 1, ...(r?.schedule || { every: 'weekday' }) } }));
  const sch = (p) => set({ ...f, schedule: { ...f.schedule, ...p } });
  return html`<${Dialog} title=${r ? 'Edit routine' : 'New routine'} onClose=${close}><form onSubmit=${async (e) => { e.preventDefault(); if (await act('routine.save', { ...(r ? { id: r.id } : {}), ...f }, 'Saved')) close(); }}>
    <${Field} id="u-title" label="What should happen?"><input id="u-title" class="big" required value=${f.title} onInput=${(e) => set({ ...f, title: e.target.value })} placeholder="Send me a weekly summary"/><//>
    <div class="three"><${Field} id="u-every" label="How often"><${Pick} id="u-every" value=${f.schedule.every} onChange=${(every) => sch({ every })} options=${[['hour', 'Every hour'], ['day', 'Every day'], ['weekday', 'Weekdays'], ['week', 'Once a week']]}/><//>
      ${f.schedule.every === 'week' && html`<${Field} id="u-day" label="Day"><${Pick} id="u-day" value=${String(f.schedule.day)} onChange=${(d) => sch({ day: Number(d) })} options=${DAYS.map((d, i) => [String(i), d])}/><//>`}
      ${f.schedule.every !== 'hour' && html`<${Field} id="u-at" label="Time"><input id="u-at" type="time" required value=${f.schedule.at} onInput=${(e) => sch({ at: e.target.value })}/><//>`}</div>
    <div class="two"><${Field} id="u-who" label="Who"><${Pick} id="u-who" value=${f.agentId} onChange=${(agentId) => set({ ...f, agentId })} options=${people(s).slice(1, -1)}/><//><${Field} id="u-goal" label="Goal"><${Pick} id="u-goal" value=${f.goalId} onChange=${(goalId) => set({ ...f, goalId })} options=${goals(s)}/><//></div>
    <${Field} id="u-details" label="Details"><textarea id="u-details" rows="3" value=${f.details} onInput=${(e) => set({ ...f, details: e.target.value })}></textarea><//>
    <${Switch} id="u-review" on=${f.review} onChange=${(review) => set({ ...f, review })}>Check with me each time<//>
    <footer><button class="main">Save</button>${r && html`<button type="button" class="bad" onClick=${async () => { if (await act('routine.remove', { id: r.id }, 'Routine removed')) close(); }}>Remove</button>`}</footer></form><//>`;
}
export function GoalForm({ g, act, close }) {
  const [title, setTitle] = useState(g?.title || ''), [why, setWhy] = useState(g?.why || '');
  return html`<${Dialog} title=${g ? 'Edit goal' : 'New goal'} onClose=${close}><form onSubmit=${async (e) => { e.preventDefault(); if (await act('goal.save', { ...(g ? { id: g.id } : {}), title, why }, 'Saved')) close(); }}>
    <${Field} id="g-title" label="What do you want to reach?"><input id="g-title" class="big" required value=${title} onInput=${(e) => setTitle(e.target.value)} placeholder="Reach 1,000 subscribers"/><//>
    <${Field} id="g-why" label="Why does it matter?" hint="Agents read this with every task."><textarea id="g-why" rows="3" value=${why} onInput=${(e) => setWhy(e.target.value)}></textarea><//>
    <footer><button class="main">Save</button>${g && html`<button type="button" onClick=${async () => { if (await act('goal.save', { id: g.id, title, why, status: g.status === 'done' ? 'active' : 'done' }, g.status === 'done' ? 'Goal is active again' : 'Goal reached')) close(); }}>${g.status === 'done' ? 'Make active again' : 'Mark as reached'}</button><button type="button" class="bad" onClick=${async () => { if (await act('goal.remove', { id: g.id }, 'Goal removed. Its tasks stay.')) close(); }}>Remove</button>`}</footer></form><//>`;
}
export function Settings({ s, act, close, demo, reset, switchTo }) {
  const c = s.company, [f, set] = useState({ name: c.name, mission: c.mission, budget: c.budget }), [paste, setPaste] = useState(''), [sure, setSure] = useState(''), [copy, setCopy] = useState('');
  const on = (k) => (e) => set({ ...f, [k]: e.target.value });
  return html`<${Dialog} title="Company settings" onClose=${close}><form onSubmit=${async (e) => { e.preventDefault(); if (await act('company.update', f, 'Saved')) close(); }}>
    <${Field} id="c-name" label="Name"><input id="c-name" required value=${f.name} onInput=${on('name')}/><//><${Field} id="c-mission" label="Mission" hint="Every agent reads this."><textarea id="c-mission" rows="2" value=${f.mission} onInput=${on('mission')}></textarea><//>
    <${Field} id="c-budget" label="Monthly budget for everyone, in dollars" hint="All work stops when this is reached. Empty means no limit."><input id="c-budget" type="number" min="0" step="any" value=${f.budget ?? ''} onInput=${on('budget')}/><//><footer><button class="main">Save</button></footer></form>
    <details class="more"><summary>Copy this setup to another company</summary><p class="soft">Includes the team, goals and routines. Leaves out history, commands, folders and web addresses.</p>
      <button onClick=${async () => { const r = await act('company.export', {}); if (r) { const t = JSON.stringify(r.template, null, 2); setCopy(t); try { await navigator.clipboard.writeText(t); act.say('Template copied'); } catch { act.say('Select the text and copy it'); } } }}>Copy template</button>
      ${copy && html`<label class="sr" for="c-copy">Template</label><textarea id="c-copy" class="code" rows="4" readonly value=${copy} onFocus=${(e) => e.target.select()}></textarea>`}
      <${Field} id="c-paste" label="Or paste one to create a new company"><textarea id="c-paste" class="code" rows="3" value=${paste} onInput=${(e) => setPaste(e.target.value)}></textarea><//>
      <button disabled=${!paste.trim()} onClick=${async () => { let template; try { template = JSON.parse(paste); } catch { return act.say('That is not a template.', true); } const r = await act('company.import', { template }, 'Company created. Routines are off until you turn them on.'); if (r) { switchTo(r.companyId); close(); } }}>Create company</button></details>
    <details class="more"><summary>Delete ${c.name}</summary><${Field} id="c-sure" label=${`Type “${c.name}” to delete everything in it. This cannot be undone.`}><input id="c-sure" autocomplete="off" value=${sure} onInput=${(e) => setSure(e.target.value)}/><//><button class="bad" disabled=${sure !== c.name} onClick=${async () => { if (await act('company.delete', { confirm: sure }, 'Deleted')) { switchTo(null); close(); } }}>Delete for good</button></details>
    ${demo && html`<details class="more"><summary>Reset the demo</summary><p class="soft">Puts the sample company back the way it was.</p><button onClick=${reset}>Reset</button></details>`}<//>`;
}

export function Palette({ s, close, run }) {
  const [q, setQ] = useState(''), [at, setAt] = useState(0), list = useRef();
  const all = [['New task', 'Create', () => run.compose()], ['Add an agent', 'Create', () => run.hire()], ['New routine', 'Create', () => run.routine()], ['New goal', 'Create', () => run.goal()], [s.company.status === 'running' ? 'Pause everyone' : 'Start everyone', 'Do', run.toggle],
    ...run.pages.map(([id, l]) => [l, 'Go to', () => run.go(id)]), ...team(s).map((a) => [`${a.name}, ${a.role.toLowerCase()}`, 'Agent', () => run.agent(a.id)]), ...[...s.tasks].reverse().map((t) => [`${t.key} ${t.title}`, STATUS[t.status], () => run.task(t.id)])];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), hits = all.filter(([l]) => words.every((w) => l.toLowerCase().includes(w))).slice(0, 30);
  if (words.length) hits.push([`Create task “${q.trim()}”`, 'Create', () => run.compose({}, q.trim())]);
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [at]);
  const pick = (h) => { close(); h?.[2](); };
  return html`<${Dialog} title="Find anything" onClose=${close}><input id="find" class="big" autofocus autocomplete="off" role="combobox" aria-expanded="true" aria-controls="hits" aria-activedescendant=${`hit-${at}`} aria-label="Find a task, agent or page" placeholder="A task, an agent, a page" value=${q} onInput=${(e) => { setQ(e.target.value); setAt(0); }}
    onKeyDown=${(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(at + 1, hits.length - 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(at - 1, 0)); } else if (e.key === 'Enter') { e.preventDefault(); pick(hits[at]); } }}/>
    <ul id="hits" class="hits" role="listbox" ref=${list}>${hits.map((h, i) => html`<li key=${h[0]} id=${`hit-${i}`} role="option" aria-selected=${i === at} onClick=${() => pick(h)} onMouseMove=${() => at !== i && setAt(i)}><span>${h[0]}</span><small>${h[1]}</small></li>`)}</ul><//>`;
}
