import { brief } from './brief.js';
import { rehearse } from './practice.js';

/** Plays a practice run at a readable pace. */
export function practice(engine, runId, { pace = 2600, changed = () => {} } = {}) {
  const { steps, out } = rehearse(brief(engine, runId));
  let i = 0, timer;
  const next = () => {
    if (!engine.live(runId)) return;
    if (i < steps.length) { if (engine.step(runId, steps[i++])) timer = setTimeout(next, pace); } else engine.finish(runId, out);
    changed();
  };
  timer = setTimeout(next, pace / 3);
  return () => clearTimeout(timer);
}
