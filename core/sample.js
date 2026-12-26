// A made-up company in the middle of a working week, for the demo.
import { nextRun } from './schedule.js';

export function sample(now = Date.now()) {
  const H = 3600e3, D = 24 * H, c = 'tidepool', data = { companies: {}, agents: {}, goals: {}, tasks: {}, comments: {}, runs: {}, decisions: {}, routines: {}, events: {} };
  let n = 0;
  const put = (k, row) => { row.id ??= `s${++n}`; data[k][row.id] = { companyId: c, ...row }; return row.id; };
  data.companies[c] = { id: c, name: 'Tidepool', mission: 'Help surfers and sailors read the sea at a glance.', budget: 400, status: 'running', pauseReason: null, lastKey: 31, createdAt: now - 40 * D };
  const who = [
    ['mara', 'Mara', 'Team lead', null, 60, 'Break goals into small, clear tasks. Hand each one to the right teammate, then check that the pieces fit together.'],
    ['otto', 'Otto', 'Engineer', 'mara', 90, 'Write simple, tested code. Say what you changed and how you checked it.'],
    ['ines', 'Ines', 'Designer', 'mara', 60, 'Design for first-time users. Explain each choice in one sentence.'],
    ['bram', 'Bram', 'Marketer', 'mara', 45, 'Write plainly. Never claim something the product does not do.'],
    ['pell', 'Pell', 'Researcher', 'bram', 30, 'Find primary sources and link every one. Flag anything you could not confirm.'],
    ['juno', 'Juno', 'Support', 'mara', 30, 'Be kind, brief and accurate. Ask when you are not sure.'],
  ];
  who.forEach(([id, name, role, leadId, budget, instructions], look) => put('agents', { id, name, role, leadId, budget, instructions, look, runner: { type: 'practice' }, status: id === 'pell' ? 'paused' : 'active', ...(id === 'pell' ? { pauseReason: 'budget' } : {}), createdAt: now - 39 * D }));
  const g1 = put('goals', { title: 'Reach 1,000 paying subscribers', why: 'Enough to cover running costs and one more hire.', status: 'active', createdAt: now - 38 * D });
  const g2 = put('goals', { title: 'Launch tide alerts on Android', why: 'Half of the waiting list is on Android.', status: 'active', createdAt: now - 20 * D });
  const T = (num, title, assigneeId, status, x = {}) => put('tasks', { id: `t${num}`, key: `T-${num}`, title, assigneeId, status, details: '', goalId: g1, parentId: null, routineId: null, urgent: false, review: true, blockedBy: [], lock: null, tries: 0, turns: status === 'todo' ? 0 : 1, session: null, result: null, by: 'mara', createdAt: now - (33 - num) * 0.6 * D, updatedAt: now - (32 - num) * 2 * H, ...x });
  const say = (taskId, author, body, kind, ago) => put('comments', { taskId, author, body, kind, at: now - ago });
  const run = (taskId, agentId, ago, mins, cost, steps = [], status = 'done') => put('runs', { taskId, agentId, status, startedAt: now - ago, endedAt: now - ago + mins * 60e3, cost, steps: steps.map((text, i) => ({ at: now - ago + (i + 1) * mins * 6e4 / (steps.length + 1), text })), runner: 'practice' });

  const pricing = `Free
See today’s tide and wind for one spot.

Tidepool Plus, $4 a month
Seven-day forecasts for as many spots as you like, and an alert when your spot turns good. Cancel any time.

I left out the “most accurate” claim from the old page. We have no comparison to back it up.`;
  T(18, 'Move forecast data to hourly updates', 'otto', 'done', { goalId: g2, result: 'Forecasts now refresh every hour. I compared 48 hours of the new feed with the old one for three spots, and the times matched.' });
  T(20, 'Interview five Android waiting-list members', 'pell', 'done', { goalId: g2, result: 'Four of five want alerts for one home spot. Only one asked for a map.' });
  T(22, 'Draw the alert settings screen', 'ines', 'done', { goalId: g2, result: 'One screen: pick a spot, pick what “good” means, pick quiet hours.' });
  T(24, 'Rewrite the pricing page', 'bram', 'needs', { details: 'Two plans, plain words, under 80 words.', result: pricing });
  T(25, 'Send alerts when a spot turns good', 'otto', 'needs', { goalId: g2, urgent: true, details: 'Use the settings from T-22.', blockedBy: ['t22'] });
  T(26, 'Draw the Android home screen', 'ines', 'todo', { goalId: g2, details: 'Four of five people we asked only need one home spot. Start there.' });
  T(27, 'Answer this week’s refund requests', 'juno', 'todo', { review: false });
  T(28, 'Write the Android launch email', 'bram', 'todo', { goalId: g2, blockedBy: ['t25'] });
  T(29, 'Compare prices of five tide apps', 'pell', 'todo', {});
  T(30, 'Plan the launch week', 'mara', 'todo', { goalId: g2, blockedBy: ['t25', 't26'] });
  T(31, 'Send Ines the logo files', 'you', 'todo', { by: 'ines', review: false, goalId: g2 });
  say('t18', 'otto', data.tasks.t18.result, 'result', 4 * D);
  say('t24', 'mara', 'Keep it honest and short. No “best” or “most”.', 'note', 26 * H);
  say('t24', 'bram', pricing, 'result', 2 * H);
  say('t25', 'otto', 'If a spot turns good at 3 am, should we wake people up?', 'question', 1.2 * H);

  // Six weeks of spending, so the charts have something to show.
  const each = { mara: 0.9, otto: 2.6, ines: 1.3, bram: 1.0, pell: 1.1, juno: 0.5 };
  for (let d = 34; d >= 1; d--) {
    const at = new Date(now - d * D), rest = at.getDay() % 6 === 0;
    for (const [id, base] of Object.entries(each)) if (!(rest && id !== 'juno')) run('t18', id, d * D, 14, Math.round(base * (0.6 + ((d * 7 + id.length * 3 + id.charCodeAt(1)) % 9) / 10) * 100) / 100);
  }
  run('t24', 'bram', 2.4 * H, 22, 0.84, ['Reading the old pricing page', 'Listing what each plan really includes', 'Writing a first draft', 'Cutting it to 60 words', 'Checking every claim']);
  run('t25', 'otto', 1.6 * H, 24, 1.92, ['Reading the settings from T-22', 'Checking when each spot turns good', 'Sending test alerts to one phone', 'Found a case that needs your call']);
  const month = new Date(now); const from = new Date(month.getFullYear(), month.getMonth(), 1).getTime();
  const used = (id) => Object.values(data.runs).filter((r) => r.agentId === id && r.startedAt >= from).reduce((s, r) => s + r.cost, 0);
  // Pell's limit sits right at what has been spent, whatever today's date is.
  data.agents.pell.budget = Math.max(1, Math.floor(used('pell')));
  if (used('pell') < data.agents.pell.budget) run('t20', 'pell', 5 * H, 10, data.agents.pell.budget - used('pell') + 0.12);

  put('decisions', { kind: 'question', status: 'open', taskId: 't25', agentId: 'otto', createdAt: now - 1.2 * H, title: 'If a spot turns good at 3 am, should we wake people up?', context: 'Alerts work. The only thing left is what happens at night. The settings screen already has quiet hours, but they are off for new users.', options: ['Hold until 7 am', 'Send it right away', 'Ask each user on day one'] });
  put('decisions', { kind: 'review', status: 'open', taskId: 't24', agentId: 'bram', createdAt: now - 2 * H, title: 'Rewrite the pricing page', body: pricing });
  put('decisions', { kind: 'budget', status: 'open', scope: 'pell', agentId: 'pell', limit: data.agents.pell.budget, createdAt: now - 4.8 * H, title: `Pell reached the $${data.agents.pell.budget.toFixed(2)} monthly budget` });
  put('decisions', { kind: 'hire', status: 'open', agentId: 'mara', taskId: 't30', createdAt: now - 7 * H, title: 'Mara wants to add a tester', body: 'Otto writes and checks his own code. Before the Android launch, someone else should try each alert on a real phone.', offer: { name: 'Remy', role: 'Tester', leadId: 'mara', budget: 30, instructions: 'Try things the way a first-time user would. Report what you did, what you expected and what happened.' } });

  const R = (title, agentId, schedule, x) => put('routines', { title, agentId, schedule, details: '', goalId: null, review: false, on: true, nextAt: nextRun(schedule, now), lastAt: null, createdAt: now - 25 * D, ...x });
  R('Answer new support emails', 'juno', { every: 'weekday', at: '09:00' }, { details: 'Anything about refunds over $20 comes to me first.' });
  R('Send me a weekly summary', 'mara', { every: 'week', at: '16:00', day: 5 }, { details: 'What got done, what is stuck, what it cost. One page.', goalId: g1 });
  R('Check that forecasts are fresh', 'otto', { every: 'hour' }, { on: false });

  const ev = (whoId, what, ago, x = {}) => put('events', { who: whoId, what, at: now - ago, ...x });
  ev('you', 'created Tidepool', 40 * D); ev('you', 'set a goal: Launch tide alerts on Android', 20 * D);
  ev('otto', 'finished and asked you to check', 4 * D, { taskId: 't18' }); ev('you', 'approved this', 3.9 * D, { taskId: 't18' });
  ev('pell', 'finished', 2 * D, { taskId: 't20' }); ev('ines', 'finished', 9 * H, { taskId: 't22' }); ev('mara', 'asked to add a tester', 7 * H, { taskId: 't30' });
  ev('system', 'paused Pell: monthly budget reached', 4.8 * H, { agentId: 'pell' }); ev('bram', 'started', 2.4 * H, { taskId: 't24' });
  ev('bram', 'finished and asked you to check', 2 * H, { taskId: 't24' }); ev('otto', 'asked you a question', 1.2 * H, { taskId: 't25' });
  return data;
}
