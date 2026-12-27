import { createContext, html, useContext, useLayoutEffect, useRef, useState } from './vendor/preact.js';
export { html };

export const usd = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n >= 100 && n % 1 === 0 ? 0 : 2, minimumFractionDigits: n % 1 === 0 ? 0 : 2 }).format(n);
export const ago = (t, now = Date.now()) => {
  const m = Math.floor((now - t) / 60e3);
  if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60); if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24); return d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(t).toLocaleDateString('en', { day: 'numeric', month: 'short' });
};
export const took = (r) => { const m = Math.round(((r.endedAt || Date.now()) - r.startedAt) / 60e3); return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
export const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const byKey = (a, b) => b.key.localeCompare(a.key, 'en', { numeric: true });
export const names = (l) => (l.length < 2 ? l.join('') : l.length > 3 ? `${l.slice(0, 2).join(', ')} and ${l.length - 2} others` : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);

const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(`ac-paperclip:${k}`)); } catch { return null; } }, set: (k, v) => { try { v === null ? localStorage.removeItem(`ac-paperclip:${k}`) : localStorage.setItem(`ac-paperclip:${k}`, JSON.stringify(v)); } catch {} } };
export { store };
/** Unsent text survives a reload. */
export function useDraft(key, start = '') {
  const [v, set] = useState(() => store.get(`draft:${key}`) ?? start);
  return [v, (x) => { set(x); store.set(`draft:${key}`, x === start ? null : x); }];
}

const TONES = ['#ffd166', '#8ecae6', '#f7a8c4', '#c5b3f6', '#ffb68f', '#a5dcc9', '#f3efe2', '#bfe06a'];
const BODIES = ['M10 70V34a22 22 0 0 1 44 0v36z', 'M8 70V24q0-10 10-10h28q10 0 10 10v46z', 'M6 70Q4 12 32 12t26 58z', 'M12 70V30L32 10l20 20v40z', 'M9 70V38q0-9 8-12 3-14 15-14t15 14q8 3 8 12v32z'];
const TOPS = ['M32 12V4M32 4h.01', 'M20 14l-4-9M44 14l4-9', 'M26 12q6-10 12 0', '', 'M24 12q0-7 8-7t8 7'];
/** Each agent has a face, so you recognise who is who before you read a name. */
export function Face({ a, mood = 'free', size = 40 }) {
  if (!a) return html`<svg class="face" width=${size} height=${size} viewBox="0 8 64 64" aria-hidden="true"><circle cx="32" cy="40" r="26" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="6 6" opacity=".5"/></svg>`;
  const n = a.look || 0, asleep = mood === 'paused', eye = 40, look = mood === 'working' ? 3 : 0;
  return html`<svg class=${`face ${mood}`} width=${size} height=${size} viewBox="0 6 64 64" aria-hidden="true">
    <g class="bob"><path d=${TOPS[n % 5]} fill="none" stroke=${TONES[n % 8]} stroke-width="5" stroke-linecap="round"/>
    <path d=${BODIES[n % 5]} fill=${TONES[n % 8]}/>
    ${asleep ? html`<path d="M19 ${eye}q4 4 8 0M37 ${eye}q4 4 8 0" fill="none" stroke="#12302a" stroke-width="3" stroke-linecap="round"/>`
      : html`<g class="eyes"><circle cx="23" cy=${eye} r="6" fill="#fff"/><circle cx="41" cy=${eye} r="6" fill="#fff"/><circle cx="23" cy=${eye + look} r="3" fill="#12302a"/><circle cx="41" cy=${eye + look} r="3" fill="#12302a"/></g>`}
    <path d=${mood === 'asking' ? 'M29 53h6' : 'M26 52q6 5 12 0'} fill="none" stroke="#12302a" stroke-width="2.6" stroke-linecap="round"/></g></svg>`;
}
export const You = ({ size = 40 }) => html`<span class="you" style=${`width:${size}px;height:${size}px;font-size:${Math.max(11, size * 0.32)}px`}>You</span>`;
export const Who = ({ s, id, size = 24, name = true }) => {
  if (id === 'you') return html`<span class="who"><${You} size=${size}/>${name && size > 30 && 'You'}</span>`;
  const a = s.agents.find((x) => x.id === id);
  return html`<span class="who"><${Face} a=${a} size=${size} mood=${a ? mood(s, a) : ''}/>${name && (a?.name || 'Nobody yet')}</span>`;
};
export function mood(s, a) {
  if (a.status === 'paused') return 'paused';
  if (s.runs.some((r) => r.agentId === a.id && r.status === 'running')) return 'working';
  return s.decisions.some((d) => d.agentId === a.id && d.status === 'open') ? 'asking' : 'free';
}
export const MOOD = { paused: 'Paused', working: 'Working', asking: 'Waiting for you', free: 'Free' };

const PATHS = { plus: 'M12 5v14M5 12h14', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5', close: 'M6 6l12 12M18 6L6 18', pause: 'M8 5v14M16 5v14', play: 'M7 5l12 7-12 7z', check: 'M4 12l5 6L20 6', gear: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4v6M8 14v6' };
export const Icon = ({ i }) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d=${PATHS[i]}/></svg>`;

/** An open dialog covers the page, so messages have to appear inside it. */
export const Messages = createContext(null);
export function Dialog({ title, side, onClose, keep, children }) {
  const r = useRef(), messages = useContext(Messages);
  useLayoutEffect(() => { const d = r.current; d.showModal(); return () => d.close(); }, []);
  return html`<dialog ref=${r} class=${side ? 'side' : 'box'} aria-label=${title}
    onCancel=${(e) => { if (e.target === r.current) { e.preventDefault(); onClose(); } }} onMouseDown=${(e) => side && !keep && e.target === r.current && onClose()}>
    <div class="sheet"><header><h2>${title}</h2><button class="plain round" aria-label="Close" onClick=${onClose}><${Icon} i="close"/></button></header>${children}</div>${messages}</dialog>`;
}
export const Field = ({ id, label, hint, children }) => html`<div class="field"><label for=${id}>${label}</label>${children}${hint && html`<small>${hint}</small>`}</div>`;
export const Pick = ({ id, value, onChange, options, ...rest }) => html`<select id=${id} value=${value ?? ''} onChange=${(e) => onChange(e.target.value)} ...${rest}>${options.map(([v, l]) => html`<option key=${v} value=${v} selected=${v === (value ?? '')}>${l}</option>`)}</select>`;
export const Switch = ({ id, on, onChange, children }) => html`<label class="switch"><input id=${id} type="checkbox" role="switch" checked=${on} onChange=${(e) => onChange(e.target.checked)}/><span>${children}</span></label>`;
export const Meter = ({ used, limit, label }) => html`<div class=${`meter ${limit !== null && used >= limit ? 'full' : limit !== null && used >= limit * 0.8 ? 'near' : ''}`} role="img" aria-label=${label}><i style=${`width:${limit ? Math.min(100, (used / limit) * 100) : 0}%`}></i></div>`;

/** Plain text with paragraphs, simple lists and code. Never treats an agent's words as markup. */
export function Prose({ text }) {
  return html`<div class="prose">${String(text || '').split(/(```[\s\S]*?```)/g).map((b) => {
    if (b.startsWith('```')) return html`<pre><code>${b.replace(/^```\w*\n?|```$/g, '')}</code></pre>`;
    return b.split(/\n{2,}/).filter((p) => p.trim()).map((p) => {
      const l = p.trim().split('\n');
      return l.every((x) => /^[-*] /.test(x)) ? html`<ul>${l.map((x) => html`<li>${x.slice(2)}</li>`)}</ul>` : html`<p>${p.trim()}</p>`;
    });
  })}</div>`;
}
