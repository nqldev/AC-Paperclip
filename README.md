# AC-Paperclip

Run a team of AI agents from one screen. You set goals, they plan and do the work, and AC-Paperclip brings you only what needs a decision.

It is a from-scratch take on the ideas in [Paperclip](https://github.com/paperclipai/paperclip), with a simpler interface. Despite the similar name, it is a separate project: it shares no code with Paperclip and is not affiliated with it.

## Start

You need Node.js 22.13 or newer. There is nothing to install.

```bash
npm start
```

Open http://localhost:4600. Your data is kept in `~/.ac-paperclip`. Set `PORT` or `AC_PAPERCLIP_HOME` to change either. Data from when the project was called Crewdeck (`~/.crewdeck`) is still used if you have it.

```bash
npm test          # rules, server and runners
npm run preview   # builds the browser-only demo into ./preview
```

## What is different from Paperclip

| Paperclip | AC-Paperclip |
| --- | --- |
| Inbox, approvals, budget alerts and blocked tasks are separate | **Today** is one list of everything waiting for you, with the evidence and the answer buttons together |
| Agents are rows and settings pages | Every agent has a face that shows if they are working, waiting for you, free or paused |
| Issues, heartbeats, adapters, board | Tasks, runs, "Runs on", you |
| Many task states | Four columns: Up next, Working, Needs you, Done |
| You choose who does a task | Write what you need; it suggests who |

Shortcuts: `N` new task, `Ctrl K` or `/` find anything, `1` to `6` pages.

## What an agent can run on

- **Practice**: acts out the work with made-up costs. No AI, no real work.
- **Claude Code**: uses the `claude` command on this computer and its sign-in. "Read and research" cannot change files; "Also change files" can edit in the chosen folder. Your own Claude Code settings still apply and can allow more.
- **Any command**: gets the task on stdin. What it prints is the result. It runs with your user's full permissions.
- **Web address**: gets a JSON `POST` with a `prompt`, and answers within four and a half minutes with text or JSON such as `{"summary": "...", "cost": 0.1}`.

To ask a question, hand over tasks or suggest a teammate, an agent ends its reply with an `ac-paperclip` block. The format is in `core/brief.js` and is included in every prompt.

## Rules it keeps

- A task has one owner and one run at a time. An agent does one task at a time.
- At a budget limit, the agent (or everyone) stops and you are asked.
- Only you can add teammates or approve checked work.
- Agents can only hand tasks to people below them in the org chart.
- A failed run is tried once more, then you are asked.
- Every command is saved completely or not at all, and recorded in History.
- After a restart, unfinished tasks are picked up again.

## Limits

- One person, one computer. It only answers on `localhost` and has no sign-in, so do not put it behind a public address.
- Budgets use the costs that runs report. Claude Code reports at the end of a run, so a run you stop early is not counted. While running it is capped at the budget that is left. Commands report no cost.
- Not included: several human users, private tasks, plugins, connected apps, a skills library, file attachments, agent chat outside tasks, git worktrees, sandboxes, and import of Paperclip companies.

## Code

- `core/` has the rules, briefing and schedules. It runs the same in Node.js and the browser.
- `server/` has the web server, SQLite storage and runners.
- `web/` has the interface: [Preact](https://preactjs.com) and [htm](https://github.com/developit/htm), copied into `web/vendor`, with no build step.
