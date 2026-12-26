// Plain-language schedules, always in the local time of the machine that runs them.
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function checkSchedule(s) {
  if (!s || !['hour', 'day', 'weekday', 'week'].includes(s.every)) throw new Error('Choose how often this should run.');
  if (s.every === 'hour') return { every: 'hour' };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.at || '')) throw new Error('Choose a time, such as 09:00.');
  if (s.every !== 'week') return { every: s.every, at: s.at };
  const day = Number(s.day);
  if (!Number.isInteger(day) || day < 0 || day > 6) throw new Error('Choose a day of the week.');
  return { every: 'week', at: s.at, day };
}

export function nextRun(s, from) {
  const d = new Date(from);
  if (s.every === 'hour') { d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); return d.getTime(); }
  const [h, m] = s.at.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  const fits = () => d.getTime() > from
    && (s.every !== 'weekday' || (d.getDay() > 0 && d.getDay() < 6))
    && (s.every !== 'week' || d.getDay() === s.day);
  while (!fits()) { d.setDate(d.getDate() + 1); d.setHours(h, m, 0, 0); }
  return d.getTime();
}

export function describe(s) {
  if (s.every === 'hour') return 'Every hour';
  if (s.every === 'day') return `Every day at ${s.at}`;
  if (s.every === 'weekday') return `Weekdays at ${s.at}`;
  return `Every ${DAYS[s.day]} at ${s.at}`;
}
