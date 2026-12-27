#!/usr/bin/env node
import { homedir } from 'node:os';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from './app.js';

const port = Number(process.env.PORT) || 4600;
// The project used to be called Crewdeck. Keep using that folder if it is the only one.
const now = join(homedir(), '.ac-paperclip'), before = join(homedir(), '.crewdeck');
const dir = process.env.AC_PAPERCLIP_HOME || (!existsSync(now) && existsSync(before) ? before : now);
let app;
try { app = createApp({ dir }); } catch (e) {
  console.error(/locked|busy/i.test(e.message) ? `AC-Paperclip is already running with the data in ${dir}.` : e);
  process.exit(1);
}
app.server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try PORT=${port + 1} npm start.` : e.message); app.close(); process.exit(1); });
app.server.listen(port, '127.0.0.1', () => console.log(`AC-Paperclip is open at http://localhost:${port}\nYour data is in ${dir}`));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { app.close(); process.exit(0); });
