#!/usr/bin/env node
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app.js';

const port = Number(process.env.PORT) || 4600, dir = process.env.CREWDECK_HOME || join(homedir(), '.crewdeck');
let app;
try { app = createApp({ dir }); } catch (e) {
  console.error(/locked|busy/i.test(e.message) ? `Crewdeck is already running with the data in ${dir}.` : e);
  process.exit(1);
}
app.server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try PORT=${port + 1} npm start.` : e.message); app.close(); process.exit(1); });
app.server.listen(port, '127.0.0.1', () => console.log(`Crewdeck is open at http://localhost:${port}\nYour data is in ${dir}`));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { app.close(); process.exit(0); });
