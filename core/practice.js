// Practice agents act out a run so you can learn the app. They do no real work and use no AI.
const KIND = [
  [/plan|goal|strategy|roadmap/i, ['Reading the goal', 'Listing what has to be true first', 'Putting the steps in order']],
  [/fix|bug|build|code|test|ship|api|page/i, ['Reading the task', 'Finding the right place to change', 'Making the change', 'Checking it works']],
  [/write|draft|post|copy|email|article|newsletter/i, ['Reading the notes', 'Writing a first draft', 'Cutting it down', 'Checking names and claims']],
  [/research|compare|find|review/i, ['Listing the sources', 'Reading them', 'Comparing what they say', 'Writing it up']],
];
const ANY = ['Reading the task', 'Working through it', 'Checking the result'];

export function rehearse(b) {
  const says = (KIND.find(([re]) => re.test(b.task.title)) || [0, ANY])[1];
  const back = b.thread.some((m) => m.kind === 'changes' || m.kind === 'answer');
  const steps = [...(back ? ['Reading your note'] : []), ...(b.inputs.length ? ['Reading what the team handed over'] : []), ...says].map((say, i) => ({ say, cost: 0.04 + ((b.task.title.length + i * 7) % 9) / 100 }));
  const direct = b.team.filter((a) => a.leadId === b.agent.id);
  if (/plan/i.test(b.task.title) && direct.length && !b.inputs.length && !b.task.parentId) {
    const tasks = direct.slice(0, 3).map((a, i) => ({ who: a.name, title: `${a.role}: first piece of “${(b.goal?.title || b.task.title).slice(0, 90)}”`, details: 'Do the smallest useful piece first.', after: i === 2 ? [1] : [] }));
    return { steps, out: { summary: `I split this between ${direct.slice(0, 3).map((a) => a.name).join(', ')}. When they finish, I will pull it together for you.`, tasks } };
  }
  const built = b.inputs.length ? `\n\nBuilt on:\n${b.inputs.map((i) => `- ${i.key} from ${i.by}: ${i.title}`).join('\n')}` : '';
  return { steps, out: { summary: `Practice run. No real work was done on “${b.task.title}”.\n\nA real agent’s finished work would appear here for you to check. To switch, open ${b.agent.name} on the Team page and change “Runs on”.${built}` } };
}
