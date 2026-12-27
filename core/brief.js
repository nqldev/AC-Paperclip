// What an agent is told before it starts, and how its reply is read.

export function brief(engine, runId) {
  const run = engine.db.runs.get(runId), t = engine.db.tasks.get(run.taskId), a = engine.db.agents.get(run.agentId), c = engine.db.companies.get(run.companyId);
  const parents = []; let p = t.parentId && engine.db.tasks.get(t.parentId);
  while (p && parents.length < 10) { parents.unshift(p); p = p.parentId && engine.db.tasks.get(p.parentId); }
  const name = (id) => (id === 'you' ? 'The owner' : engine.db.agents.get(id)?.name || 'Someone');
  return {
    run, task: t, agent: a, company: c, parents, goal: t.goalId ? engine.db.goals.get(t.goalId) : null,
    lead: a.leadId ? engine.db.agents.get(a.leadId) : null,
    team: [...engine.under(c.id, a.id)].map((id) => engine.db.agents.get(id)),
    thread: engine.list('comments', c.id, (m) => m.taskId === t.id).sort((x, y) => x.at - y.at).map((m) => ({ who: name(m.author), kind: m.kind, body: m.body })),
    inputs: t.blockedBy.map((id) => engine.db.tasks.get(id)).filter((x) => x?.result).map((x) => ({ key: x.key, title: x.title, by: name(x.assigneeId), result: x.result })),
    left: engine.left(c.id, a.id),
  };
}

export function prompt(b) {
  const cut = (s, n) => (s.length > n ? `${s.slice(0, n)}\n[shortened]` : s);
  const out = [`You are ${b.agent.name}, ${b.agent.role} at ${b.company.name}.`];
  if (b.company.mission) out.push(`The company's mission: ${b.company.mission}`);
  if (b.goal) out.push(`The goal this serves: ${b.goal.title}${b.goal.why ? `\nWhy it matters: ${b.goal.why}` : ''}`);
  if (b.lead) out.push(`You report to ${b.lead.name}, ${b.lead.role}.`);
  if (b.agent.instructions) out.push(`How you work:\n${b.agent.instructions}`);
  if (b.parents.length) out.push(`This is part of: ${b.parents.map((p) => p.title).join(' > ')}`);
  out.push(`Your task (${b.task.key}): ${b.task.title}${b.task.details ? `\n\n${b.task.details}` : ''}`);
  if (b.inputs.length) out.push(`Finished work you can build on:\n${b.inputs.map((i) => `--- ${i.key} ${i.title}, by ${i.by}\n${cut(i.result, 6000)}`).join('\n')}`);
  if (b.thread.length) out.push(`The conversation so far:\n${b.thread.slice(-20).map((m) => `${m.who} (${m.kind}): ${cut(m.body, 3000)}`).join('\n\n')}`);
  out.push(`Reply with the finished work itself, written for the owner to read. Say plainly what you did, what you checked and what you did not.
If you need something else to happen, end your reply with one block like the one below and leave out the parts you do not need:

\`\`\`ac-paperclip
{"question": "One question only the owner can answer", "options": ["Two to four", "short answers"]${b.team.length ? `, "tasks": [{"title": "A piece of work to hand over", "details": "What done looks like", "who": "Name", "after": [1]}]` : ''}, "hires": [{"name": "Name", "role": "Role", "why": "Why the team needs this", "instructions": "How they should work"}]}
\`\`\`
${b.team.length ? `\nYou can hand tasks to: ${b.team.map((a) => `${a.name} (${a.role})`).join(', ')}. "after" lists the positions of tasks in your list that must finish first. When they are all done, this task comes back to you with their results.` : ''}`);
  return out.join('\n\n');
}

/** Reads the last ac-paperclip block. A broken block is reported, never silently dropped. */
export function parseReply(raw) {
  const reply = String(raw ?? '').trim();
  const blocks = [...reply.matchAll(/```(?:ac-paperclip|crewdeck)\s*\n([\s\S]*?)```/g)];
  if (!blocks.length) return { summary: reply };
  const m = blocks.at(-1), summary = (reply.slice(0, m.index) + reply.slice(m.index + m[0].length)).trim();
  let j; try { j = JSON.parse(m[1]); } catch { throw new Error('The agent’s hand-over block was not valid JSON.'); }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('The agent’s hand-over block was not an object.');
  const { question, options, tasks, hires } = j;
  return { summary, question, options, tasks, hires };
}
