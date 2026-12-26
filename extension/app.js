const $ = id => document.getElementById(id), form = $('cfg');
const DEFAULTS = { mode: 'nonfollowers', keep: [], keywords: [], skipVerified: false, skipPrivate: false, dailyLimit: 100, minSec: 45, maxSec: 90, keepAwake: false };
const PHASES = { idle: 'Idle', scanning: 'Scanning', ready: 'Ready', running: 'Running', paused: 'Paused', blocked: 'Blocked by Instagram', done: 'Finished' };
const lines = s => s.split(/[\n,]/).map(x => x.trim().replace(/^@/, '')).filter(Boolean);
const send = async m => { $('msg').textContent = ''; const r = await chrome.runtime.sendMessage(m); if (r?.error) $('msg').textContent = r.error; return r; };
let id = null, st = null, following = {}, followers = {}, chosen = [], off = new Set(), loadedScan = null, shown = 0;

function readForm() {
  const f = new FormData(form);
  return { mode: f.get('mode'), keep: lines(f.get('keep')), keywords: lines(f.get('keywords')), skipVerified: f.has('skipVerified'), skipPrivate: f.has('skipPrivate'), keepAwake: f.has('keepAwake'), dailyLimit: +f.get('dailyLimit'), minSec: +f.get('minSec'), maxSec: +f.get('maxSec') };
}
function fillForm(c) {
  for (const [k, v] of Object.entries(c)) { const el = form.elements[k]; if (!el) continue; if (el.type === 'checkbox') el.checked = v; else el.value = Array.isArray(v) ? v.join('\n') : v; }
}
function preview() {
  chosen = tidySelect(following, followers, readForm());
  const q = $('search').value.trim().toLowerCase(), hits = chosen.filter(u => !q || (u + ' ' + following[u][0]).toLowerCase().includes(q));
  $('list').replaceChildren(...hits.slice(0, 300).map(u => {
    const li = document.createElement('li'), l = document.createElement('label'), c = document.createElement('input'), s = document.createElement('span');
    c.type = 'checkbox'; c.checked = !off.has(u); c.onchange = () => { c.checked ? off.delete(u) : off.add(u); total(); };
    s.textContent = following[u][0] ? `${u} (${following[u][0]})` : u; l.append(c, s); li.append(l); return li;
  }));
  shown = hits.length; total();
}
function total() {
  const n = chosen.filter(u => !off.has(u)).length, ready = st?.scannedAt;
  if (ready) $('count').textContent = `${n} selected of ${Object.keys(following).length} you follow. Untick anyone you want to keep.${shown > 300 ? ' Showing the first 300, use search for the rest.' : ''}`;
  $('start').disabled = !ready || !n || ['running', 'scanning'].includes(st.phase); $('start').textContent = n ? `Unfollow ${n} accounts` : 'Start';
}
async function refresh() {
  id = (await chrome.storage.local.get('active')).active ?? null; if (!id) return;
  const k = x => `${x}:${id}`, d = await chrome.storage.local.get([k('st'), k('queue'), k('log')]);
  st = d[k('st')]; if (!st) return;
  const log = d[k('log')] || [];
  $('who').textContent = '@' + st.username; $('phase').textContent = PHASES[st.phase] || st.phase; $('note').textContent = st.note || '';
  $('today').textContent = st.today?.n || 0; $('left').textContent = (d[k('queue')] || []).length; $('total').textContent = log.filter(x => x[1] === 'unfollowed').length;
  $('stop').hidden = !['running', 'scanning'].includes(st.phase); $('scan').hidden = !$('stop').hidden; $('resume').hidden = !(['paused', 'blocked'].includes(st.phase) && (d[k('queue')] || []).length);
  if (st.scannedAt && st.scannedAt !== loadedScan) {
    const l = await chrome.storage.local.get([k('following'), k('followers')]); following = l[k('following')] || {}; followers = l[k('followers')] || {}; loadedScan = st.scannedAt; off.clear(); preview();
  } else total();
}
$('scan').onclick = () => send({ type: 'scan' });
$('stop').onclick = () => send({ type: 'stop' });
$('resume').onclick = () => send({ type: 'resume' });
$('start').onclick = async () => {
  const names = chosen.filter(u => !off.has(u)); await send({ type: 'save', settings: readForm() });
  if (confirm(`Unfollow ${names.length} accounts from @${st.username}? This can't be undone in one click.`)) send({ type: 'start', names });
};
form.onsubmit = async e => { e.preventDefault(); const r = await send({ type: 'save', settings: readForm() }); if (r?.settings) { fillForm(r.settings); preview(); } };
form.onchange = preview; $('search').oninput = preview;
$('csv').onclick = async () => {
  if (!id) return; const log = (await chrome.storage.local.get('log:' + id))['log:' + id] || [];
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['username,result,date\n' + log.map(([u, r, t]) => `${u},${r},${new Date(t).toISOString()}`).join('\n')], { type: 'text/csv' })); a.download = 'tidyfollow-log.csv'; a.click();
};
chrome.storage.onChanged.addListener(refresh);
(async () => { await refresh(); fillForm({ ...DEFAULTS, ...(id ? (await chrome.storage.local.get('cfg:' + id))['cfg:' + id] : {}) }); if (loadedScan) preview(); })();
