// Page world. Stateless helpers that the service worker calls one at a time.
(() => {
  if (window.__tidy) return;
  const waits = {}; let n = 0;
  window.addEventListener('message', e => {
    if (e.source !== window || !e.data || typeof e.data.tidyWake !== 'number') return;
    const f = waits[e.data.tidyWake]; delete waits[e.data.tidyWake]; if (f) f();
  });
  const sleep = ms => new Promise(done => {
    const i = ++n; waits[i] = done;
    window.postMessage({ tidySleep: i, ms }, location.origin);
    setTimeout(() => { if (waits[i]) { delete waits[i]; done(); } }, ms + 3000);
  });
  const APP = '936619743392459'; // public id of the Instagram website itself
  const BLOCK = /Try Again Later|We restrict certain activity|action (was )?blocked/i;
  const get = (url, opt = {}) => fetch(url, { ...opt, signal: AbortSignal.timeout(20000) });
  const text = el => (el.innerText || '').trim();
  const buttons = () => [...document.querySelectorAll('button,[role=button]')];
  const dialogs = () => [...document.querySelectorAll('[role=dialog]')].map(text).join(' ');
  const cookieId = () => (document.cookie.match(/(?:^|; )ds_user_id=(\d+)/) || [])[1] || null;
  const english = () => /^en/i.test(document.documentElement.lang || '');
  const pageUser = () => {
    for (const img of document.querySelectorAll('a[href] img[alt]')) {
      const m = img.alt.match(/^([\w.]+)'s profile picture$/);
      if (m && img.closest('a').getAttribute('href') === `/${m[1]}/`) return m[1];
    }
    return null;
  };
  const number = s => { const m = (s || '').match(/^([\d.,]+)([KM]?)$/i); return m ? { value: parseFloat(m[1].replace(/,/g, '')) * ({ K: 1e3, M: 1e6 }[m[2].toUpperCase()] || 1), exact: !m[2] } : null; };

  async function whoami() {
    for (let i = 0; i < 40; i++) {
      if (cookieId() && pageUser()) return { id: cookieId(), username: pageUser(), english: english() };
      await sleep(500);
    }
    return { id: cookieId(), username: null, english: english() };
  }
  async function counts(username) {
    const html = await (await get(`/${username}/`)).text();
    const d = new DOMParser().parseFromString(html, 'text/html').querySelector('meta[name=description]')?.content || '';
    const m = d.match(/([\d.,]+[KM]?) Followers, ([\d.,]+[KM]?) Following/i);
    return m ? { followers: number(m[1]), following: number(m[2]) } : { error: 'counts not found' };
  }
  async function list(kind, id, cursor) {
    if (cookieId() !== id) return { wrongAccount: true };
    const r = await get(`/api/v1/friendships/${id}/${kind}/?count=50${cursor ? '&max_id=' + encodeURIComponent(cursor) : ''}`, { headers: { 'x-ig-app-id': APP } });
    const j = await r.json().catch(() => null);
    if (!j || !Array.isArray(j.users)) return { error: `Instagram answered ${r.status}` };
    return { users: j.users.map(u => [u.username, u.full_name || '', u.is_private ? 1 : 0, u.is_verified ? 1 : 0]), next: j.next_max_id ? String(j.next_max_id) : null };
  }
  async function unfollow(username, id) {
    const mine = () => cookieId() === id;
    if (!mine()) return { status: 'wrong_account' };
    if (!english()) return { status: 'not_english' };
    if (BLOCK.test(dialogs())) return { status: 'block', detail: dialogs().slice(0, 200) };
    const r = await get(`/${username}/`).catch(() => null);
    if (!r) return { status: 'offline' };
    if (r.status === 429) return { status: 'slow_down' };
    if (r.status === 404) return { status: 'gone' };
    if (!r.ok) return { status: 'offline' };
    if (((await r.text()).match(/<title>([^<]*)/) || ['', ''])[1].trim() === 'Instagram') return { status: 'gone' };
    if (location.pathname !== `/${username}/`) { history.pushState({}, '', `/${username}/`); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }
    let button = null;
    for (let i = 0; i < 24 && !button; i++) {
      await sleep(500);
      if (/Sorry, this page isn't available/.test(document.body.innerText)) return { status: 'gone' };
      const main = document.querySelector('main')?.innerText || '';
      if (location.pathname !== `/${username}/` || !main.toLowerCase().includes(username.toLowerCase())) continue;
      await sleep(800);
      button = buttons().find(b => text(b).split('\n')[0] === 'Following');
      if (!button && buttons().some(b => /^Follow( Back)?$/.test(text(b)))) return { status: 'already' };
    }
    if (!button) return { status: 'timeout' };
    if (!mine()) return { status: 'wrong_account' };
    button.click(); await sleep(1500);
    const confirm = [...document.querySelectorAll('[role=dialog] button,[role=dialog] [role=button],[role=dialog] span,[role=dialog] div')].find(el => text(el) === 'Unfollow');
    if (!confirm) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return { status: 'no_button' }; }
    if (!mine()) return { status: 'wrong_account' };
    confirm.click(); await sleep(2500);
    if (BLOCK.test(dialogs())) return { status: 'block', detail: dialogs().slice(0, 200) };
    return { status: buttons().some(b => /^Follow( Back)?$/.test(text(b))) ? 'unfollowed' : 'unverified' };
  }
  window.__tidy = { whoami, counts, list, unfollow };
})();
