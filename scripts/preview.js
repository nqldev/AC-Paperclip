// Builds the browser-only demo into ./preview. Same screens and engine, no server.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname, out = `${root}preview`;
rmSync(out, { recursive: true, force: true }); mkdirSync(out);
cpSync(`${root}web`, out, { recursive: true }); cpSync(`${root}core`, `${out}/core`, { recursive: true });
const about = 'A working demo of AC-Paperclip, an app for running a team of AI agents. You answer their questions, approve finished work, assign tasks, edit the org chart, set budgets and schedule routines. A sample company fills it, shown as cartoon characters at a green desk. Similar to an agent orchestrator, task board or mission control.';
writeFileSync(`${out}/index.html`, readFileSync(`${out}/index.html`, 'utf8').replace('</title>', `</title>\n<meta name="claude:search" content="${about}">\n<meta name="ac-paperclip-demo" content="1">`));
console.log(`Demo written to ${out}`);
