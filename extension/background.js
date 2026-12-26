// Service worker: owns all state (chrome.storage.local, one set per Instagram account id)
// and does one small step at a time, so it survives reloads and browser restarts.
const START = 'https://www.instagram.com/?hl=en';
const HOUR = 3600e3, SCAN_MAX_AGE = 72 * HOUR, COOLDOWN = 48 * HOUR;
const DEFAULTS = { mode: 'nonfollowers', keep: [], keywords: [], skipVerified: false, skipPrivate: false, dailyLimit: 100, minSec: 45, maxSec: 90, keepAwake: false };
const LIMITS = { dailyLimit: [1, 500], minSec: [30, 600], maxSec: [30, 900] };

const local = chrome.storage.local;
const read = async (key, fallback) => (await local.get(key))[key] ?? fallback;
const write = (key, value) => local.set({ [key]: value });
const pause = ms => new Promise(r => setTimeout(r, ms));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const activeId = () => read('active', null);
const state = id => read('st:' + id, null);
const settings = async id => ({ ...DEFAULTS, ...(await read('cfg:' + id, {})) });
async function patch(id, change) { const s = { ...(await state(id)), ...change }; await write('st:' + id, s); badge(s); return s; }

function badge(s) {
  const [t, c] = !s ? ['', '#777'] : ({ scanning: ['...', '#e08a00'], running: ['on', '#2563eb'], paused: ['||', '#777'], blocked: ['!', '#d00000'], done: ['ok', '#0a8f3c'] }[s.phase] || ['', '#777']);
  chrome.action.setBadgeText({ text: t }); chrome.action.setBadgeBackgroundColor({ color: c });
}

// ---- worker tab ----
const tabId = async () => (await chrome.storage.session.get('tab')).tab;
const inPage = async (id, func, args = []) => (await chrome.scripting.executeScript({ target: { tabId: id }, world: 'MAIN', func, args }))[0].result;
async function workerTab() {
  let id = await tabId(), t = id != null ? await chrome.tabs.get(id).catch(() => null) : null;
  if (t && t.url && !t.url.startsWith('https://www.instagram.com/')) t = null; // the user took this tab
  if (!t) {
    t = await chrome.tabs.create({ url: START, active: false, pinned: true });
    await chrome.storage.session.set({ tab: t.id });
    await chrome.tabs.update(t.id, { autoDiscardable: false });
  }
  for (let i = 0; i < 60 && (t = await chrome.tabs.get(t.id)).status !== 'complete'; i++) await pause(500);
  if (!(await inPage(t.id, () => !!window.__tidy))) {
    await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['bridge.js'] });
    await chrome.scripting.executeScript({ target: { tabId: t.id }, world: 'MAIN', files: ['page.js'] });
  }
  return t.id;
}
async function call(name, ...args) {
  try { return (await inPage(await workerTab(), (n, a) => window.__tidy[n](...a), [name, args])) || { error: 'the page reloaded' }; }
  catch (e) { return { error: e.message }; }
}
const reopen = async () => { const id = await tabId(); if (id != null) await chrome.tabs.update(id, { url: START }).catch(() => {}); };

// ---- commands from the app page ----
async function connect() {
  let me = await call('whoami');
  if (me.id && !me.username) { await reopen(); me = await call('whoami'); }
  if (!me.id || !me.username) return { error: 'Log in to Instagram in this browser first, then try again.' };
  if (!me.english) return { error: 'Set your Instagram language to English first. TidyFollow only reads English buttons, so it never clicks a wrong one.' };
  await write('active', me.id);
  await patch(me.id, { id: me.id, username: me.username, phase: (await state(me.id))?.phase || 'idle' });
  return { ok: true };
}
async function startScan() {
  const c = await connect(); if (c.error) return c;
  const id = await activeId(), s = await state(id);
  if (s.phase === 'running') return { error: 'Pause first.' };
  const n = await call('counts', s.username);
  await local.set({ ['followers:' + id]: {}, ['following:' + id]: {}, ['queue:' + id]: [] });
  await patch(id, { phase: 'scanning', prev: s.phase === 'blocked' ? 'blocked' : null, scan: { kind: 'followers', cursor: null, fails: 0 }, counts: n.error ? null : n, note: 'Reading your lists', scannedAt: null, inflight: null });
  tick(); return { ok: true };
}
async function start(names) {
  const id = await activeId(), s = id && await state(id);
  if (!s || !s.scannedAt) return { error: 'Scan first.' };
  if (Date.now() - s.scannedAt > SCAN_MAX_AGE) return { error: 'The scan is more than 3 days old. Scan again so nobody who follows you now is removed.' };
  if (s.cooldownUntil > Date.now()) return { error: 'Instagram blocked unfollowing. Wait until ' + new Date(s.cooldownUntil).toLocaleString() + '.' };
  if (s.phase === 'running') return { error: 'Already running.' };
  const following = await read('following:' + id, {}), queue = [...new Set(names)].filter(u => Object.hasOwn(following, u));
  if (!queue.length) return { error: 'Nobody is selected.' };
  await write('queue:' + id, queue);
  await patch(id, { phase: 'running', note: 'Unfollowing', nextAt: 0, unclear: 0, inflight: null, audit: null, cooldownUntil: 0 });
  tick(); return { ok: true };
}
async function resume() {
  const id = await activeId(), s = id && await state(id);
  if (!s || !(await read('queue:' + id, [])).length) return { error: 'Nothing to resume.' };
  if (s.phase !== 'paused' && s.phase !== 'blocked') return { error: 'Nothing to resume.' };
  return start(await read('queue:' + id, []));
}
async function stop(note = 'Paused') {
  const id = await activeId(), s = id && await state(id);
  if (s && s.phase === 'running') await patch(id, { phase: 'paused', note });
  if (s && s.phase === 'scanning') await patch(id, { phase: s.prev || 'idle', note: 'Scan stopped' });
  chrome.power.releaseKeepAwake(); return { ok: true };
}
async function save(cfg) {
  const id = await activeId(); if (!id) return { error: 'Connect first.' };
  const c = { ...(await settings(id)) };
  for (const k of Object.keys(DEFAULTS)) if (k in cfg) c[k] = cfg[k];
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) c[k] = Math.min(hi, Math.max(lo, Math.round(Number(c[k])) || DEFAULTS[k]));
  c.maxSec = Math.max(c.maxSec, c.minSec);
  await write('cfg:' + id, c); return { ok: true, settings: c };
}

// ---- steps ----
let busy = false;
async function tick() {
  if (busy) return; busy = true;
  try {
    const id = await activeId(), s = id && await state(id); badge(s);
    if (s?.phase === 'scanning') await scan(id);
    else if (s?.phase === 'running') await run(id);
    else chrome.power.releaseKeepAwake();
  } catch (e) { console.warn('TidyFollow', e); } finally { busy = false; }
}
async function scan(id) {
  for (;;) {
    const s = await state(id); if (s.phase !== 'scanning') return;
    const { kind, cursor, fails } = s.scan, r = await call('list', kind, id, cursor);
    if ((await state(id)).phase !== 'scanning') return;
    if (r.wrongAccount) { await patch(id, { phase: s.prev || 'idle', note: 'Scan stopped: another Instagram account is logged in.' }); return; }
    if (r.error) {
      if (fails >= 4) { await patch(id, { phase: s.prev || 'idle', note: 'Scan stopped: ' + r.error + '. Try again in a few hours.' }); return; }
      await patch(id, { scan: { kind, cursor, fails: fails + 1 }, note: 'Instagram is not answering, trying again soon' });
      await pause(25000); continue;
    }
    const key = `${kind}:${id}`, m = await read(key, {});
    for (const [u, ...info] of r.users) m[u] = info;
    await write(key, m);
    const n = Object.keys(m).length;
    if (r.next) { await patch(id, { scan: { kind, cursor: r.next, fails: 0 }, note: `Reading ${kind}: ${n}` }); await pause(1800 + Math.random() * 1500); continue; }
    if (kind === 'followers') {
      const want = s.counts?.followers?.value;
      if (want == null || n < want * 0.95) { await patch(id, { phase: s.prev || 'idle', note: `Scan stopped: Instagram returned ${n} of ${want ?? 'an unknown number of'} followers. Starting now could remove people who follow you, so scan again later.` }); return; }
      await patch(id, { scan: { kind: 'following', cursor: null, fails: 0 } }); continue;
    }
    await patch(id, { phase: s.prev || 'ready', scannedAt: Date.now(), note: 'Scan finished. Choose who to unfollow.' }); return;
  }
}
const CLICKED = ['unfollowed', 'unverified'], UNCLEAR = ['unverified', 'timeout', 'no_button', 'error'];
async function run(id) {
  const cfg = await settings(id); let s = await state(id);
  if (cfg.keepAwake) chrome.power.requestKeepAwake('system');
  if (s.today?.d !== today()) s = await patch(id, { today: { d: today(), n: 0 } });
  if (Date.now() < (s.nextAt || 0) - 500) return;
  if (s.today.n >= cfg.dailyLimit) { await patch(id, { note: `Daily limit of ${cfg.dailyLimit} reached. Continues tomorrow.` }); return; }
  const followers = await read('followers:' + id, {}), keep = new Set(cfg.keep.map(x => x.toLowerCase()));
  let queue = await read('queue:' + id, []);
  const log = await read('log:' + id, []);
  while (queue.length && (keep.has(queue[0].toLowerCase()) || (cfg.mode === 'nonfollowers' && Object.hasOwn(followers, queue[0])))) { log.push([queue[0], 'kept', Date.now()]); queue = queue.slice(1); }
  await local.set({ ['queue:' + id]: queue, ['log:' + id]: log });
  if (!queue.length) { await patch(id, { phase: 'done', note: 'Finished' }); chrome.power.releaseKeepAwake(); return; }

  if (!s.audit) { const c = await call('counts', s.username); s = await patch(id, { audit: { base: c.following?.exact ? c.following.value : null, n: 0 } }); }
  const u = queue[0], again = s.inflight === u;
  await patch(id, { inflight: u, note: 'Unfollowing' });
  const r = await call('unfollow', u, id);
  let status = r.status || 'error';
  const later = async (min, note, reload) => { if (reload) await reopen(); await patch(id, { inflight: null, nextAt: Date.now() + min * 60e3, note }); arm(min * 60e3); };
  if (status === 'wrong_account') return later(1, `Waiting: log back in as ${s.username}`, true);
  if (status === 'offline') return later(5, 'Waiting for the connection');
  if (status === 'slow_down') return later(60, 'Instagram asked to slow down. Waiting an hour.');
  if (status === 'not_english') { await patch(id, { phase: 'paused', inflight: null, note: 'Set your Instagram language to English, then resume.' }); return; }
  if (status === 'block') { await patch(id, { phase: 'blocked', inflight: null, cooldownUntil: Date.now() + COOLDOWN, note: 'Instagram blocked unfollowing for now. TidyFollow waits at least 48 hours.' }); chrome.power.releaseKeepAwake(); return; }
  if (status === 'already' && again) status = 'unfollowed'; // the browser stopped right after the click

  const clicked = CLICKED.includes(status), unclear = UNCLEAR.includes(status) ? (s.unclear || 0) + 1 : 0;
  await local.set({ ['log:' + id]: [...log, [u, status, Date.now()]], ['queue:' + id]: queue.slice(1) });
  const wait = clicked ? (cfg.minSec + Math.random() * (cfg.maxSec - cfg.minSec)) * 1000 : 30000;
  const audit = { ...s.audit, n: s.audit.n + (clicked ? 1 : 0) };
  s = await patch(id, { inflight: null, unclear, audit, today: { d: s.today.d, n: s.today.n + (clicked ? 1 : 0) }, nextAt: Date.now() + wait });
  if (unclear >= 6) { await patch(id, { phase: 'paused', note: 'Paused: 6 unclear results in a row. Check Instagram before you resume.' }); return; }
  if (audit.base != null && audit.n && audit.n % 40 === 0) {
    const c = await call('counts', s.username);
    if (c.following?.exact && audit.base - c.following.value < audit.n * 0.5) { await patch(id, { phase: 'paused', note: `Paused: ${audit.n} unfollows were clicked, but your Instagram count did not go down to match.` }); return; }
  }
  arm(wait);
}
const arm = ms => chrome.alarms.create('next', { when: Date.now() + Math.max(30000, ms) });

// ---- events ----
const COMMANDS = { connect, scan: startScan, start: m => start(m.names), resume, stop: () => stop(), save: m => save(m.settings) };
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m.type === 'sleep') { setTimeout(() => reply(true), Math.min(Number(m.ms) || 0, 20000)); return true; }
  if (sender.tab && !sender.url?.startsWith(chrome.runtime.getURL(''))) return; // commands only from the app page
  const f = Object.hasOwn(COMMANDS, m.type) && COMMANDS[m.type];
  if (f) { f(m).then(reply, e => reply({ error: e.message })); return true; }
});
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: 'app.html' }));
chrome.alarms.onAlarm.addListener(tick);
chrome.tabs.onRemoved.addListener(async (id, info) => {
  if (id !== await tabId()) return;
  await chrome.storage.session.remove('tab');
  if (!info.isWindowClosing) stop('Paused because the TidyFollow tab was closed');
});
const boot = () => { chrome.alarms.create('watch', { periodInMinutes: 1 }); tick(); };
chrome.runtime.onInstalled.addListener(boot);
chrome.runtime.onStartup.addListener(boot);
