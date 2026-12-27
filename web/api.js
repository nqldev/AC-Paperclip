// The same screens talk to the AC-Paperclip server, or to an in-browser engine in the demo.
// Move what this browser saved under the project's old name.
try { for (const k of Object.keys(localStorage)) if (/^crewdeck[:-]/.test(k)) { const to = k.replace('crewdeck', 'ac-paperclip'); if (localStorage.getItem(to) === null) localStorage.setItem(to, localStorage.getItem(k)); localStorage.removeItem(k); } } catch {}
const post = async (path, body) => {
  let r; try { r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('AC-Paperclip is not answering. Is it still running?'); }
  const j = await r.json().catch(() => ({ error: 'AC-Paperclip gave an answer that could not be read.' }));
  if (!r.ok) throw new Error(j.error);
  return j;
};

const remote = () => ({
  demo: false,
  async state(id) { const r = await fetch(`api/state?company=${encodeURIComponent(id || '')}`); if (!r.ok) throw new Error((await r.json()).error); return r.json(); },
  do: (cmd, company, args) => post('api/do', { cmd, company, args }),
  sample: () => post('api/sample', {}),
  setup: () => fetch('api/setup').then((r) => r.json()).catch(() => ({ claude: null })),
  watch(fn, lost) { const es = new EventSource('api/live'); es.onmessage = () => fn(); es.onopen = () => { lost(false); fn(); }; es.onerror = () => lost(true); },
});

async function local() {
  const [{ Engine, KINDS }, { sample }, { practice }] = await Promise.all([import('./core/engine.js'), import('./core/sample.js'), import('./core/host.js')]);
  const KEY = 'ac-paperclip-demo-1';
  let saved; try { saved = JSON.parse(localStorage.getItem(KEY)); } catch {}
  let listeners = [], timer, saving, off = false;
  const engine = new Engine({
    data: saved || sample(),
    onCommit() {
      timer ??= setTimeout(() => { timer = null; listeners.forEach((f) => f()); }, 60);
      saving ??= setTimeout(() => { saving = null; if (!off) try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(KINDS.map((k) => [k, Object.fromEntries(engine.db[k])])))); } catch {} }, 800);
      setTimeout(kick);
    },
  });
  engine.recover();
  function kick() { for (const r of engine.tick()) practice(engine, r.id); };
  setTimeout(kick, 1500); setInterval(kick, 5000);
  return {
    demo: true,
    state: async (id) => engine.state(id || [...engine.db.companies.keys()][0]),
    do: async (cmd, company, args) => engine.do(cmd, company, args),
    async sample() { const d = sample(), id = Object.keys(d.companies)[0]; if (!engine.db.companies.has(id)) engine.transaction(() => { for (const [k, rows] of Object.entries(d)) for (const r of Object.values(rows)) engine.add(k, r); }); return { companyId: id }; },
    setup: async () => ({ claude: null }),
    watch(fn) { listeners.push(fn); fn(); },
    reset() { off = true; try { localStorage.removeItem(KEY); } catch {} location.reload(); },
  };
}

export const connect = () => (document.querySelector('meta[name="ac-paperclip-demo"]') ? local() : Promise.resolve(remote()));
