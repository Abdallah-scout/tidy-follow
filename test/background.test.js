// Runs background.js against a fake Chrome and a fake Instagram, with a virtual clock.
const fs = require('fs'), path = require('path'), vm = require('vm'), test = require('node:test'), assert = require('node:assert');
const code = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
const copy = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
function world(o) {
  const w = { T: new Date(2030, 0, 1, 8).getTime(), store: {}, session: {}, clicks: [], cookie: '77', user: 'me', lang: true, following: new Set(o.following), followers: new Set(o.followers), ...o.extra };
  let timers = [], alarms = {}, handlers = {}, seq = 0, gen = 0;
  const area = s => ({ get: async k => { const r = {}; for (const x of [].concat(k)) if (x in s) r[x] = copy(s[x]); return r; }, set: async v => { Object.assign(s, copy(v)); }, remove: async k => { delete s[k]; } });
  const pages = {
    whoami: () => ({ id: w.cookie, username: w.user, english: w.lang }),
    counts: () => ({ followers: { value: w.realFollowers ?? w.followers.size, exact: true }, following: { value: w.frozenCount ?? w.following.size, exact: true } }),
    list: (kind, id, cur) => { if (w.cookie !== id) return { wrongAccount: true }; const a = [...w[kind]], i = +(cur || 0); return { users: a.slice(i, i + 3).map(u => [u, u, 0, 0]), next: i + 3 < a.length ? String(i + 3) : null }; },
    unfollow: (u, id) => {
      if (w.cookie !== id) return { status: 'wrong_account' };
      if (w.blockAt != null && w.clicks.length >= w.blockAt) return { status: 'block' };
      if (!w.following.has(u)) return { status: 'already' };
      w.following.delete(u); w.clicks.push(u); w.onClick?.(w, u); return { status: 'unfollowed' };
    }
  };
  w.boot = () => {
    const mine = ++gen; timers = []; handlers = {}; const on = n => ({ addListener: f => { handlers[n] = f; } });
    const guard = f => (...a) => mine === gen ? f(...a) : new Promise(() => {}); // calls from a killed worker never return
    class D extends Date { constructor(...a) { a.length ? super(...a) : super(w.T); } static now() { return w.T; } }
    const chrome = {
      storage: { local: Object.fromEntries(Object.entries(area(w.store)).map(([k, f]) => [k, guard(f)])), session: area(w.session) }, power: { requestKeepAwake() {}, releaseKeepAwake() {} },
      action: { setBadgeText() {}, setBadgeBackgroundColor() {}, onClicked: on('click') }, alarms: { create: (n, a) => { alarms[n] = a.when ? { at: a.when } : { at: w.T + a.periodInMinutes * 6e4, every: a.periodInMinutes * 6e4 }; }, onAlarm: on('alarm') },
      tabs: { get: async id => ({ id, status: 'complete', url: 'https://www.instagram.com/' }), create: async () => ({ id: 5 }), update: async () => ({}), onRemoved: on('removed') },
      scripting: { executeScript: guard(async x => [{ result: x.args?.length ? copy(await pages[x.args[0]](...x.args[1])) : true }]) },
      runtime: { getURL: () => 'chrome-extension://x/', onMessage: on('message'), onInstalled: on('installed'), onStartup: on('startup') }
    };
    vm.runInNewContext(code, { chrome, Date: D, setTimeout: (f, ms) => timers.push({ at: w.T + ms, f, i: seq++ }), console, Math, Object, Number, Set, Promise, Array, Boolean });
    handlers.startup();
  };
  w.settle = async () => { for (let i = 0; i < 60; i++) await new Promise(r => setImmediate(r)); };
  w.send = async m => { let r; handlers.message(m, { url: 'chrome-extension://x/app.html' }, x => { r = x; }); await w.settle(); return r; };
  w.run = async ms => {
    const end = w.T + ms;
    for (;;) {
      await w.settle(); const next = Math.min(...timers.map(t => t.at), ...Object.values(alarms).map(a => a.at)); if (next > end) break; w.T = Math.max(w.T, next);
      timers.sort((a, b) => a.at - b.at || a.i - b.i); if (timers.length && timers[0].at <= w.T) { timers.shift().f(); continue; }
      for (const [n, a] of Object.entries(alarms)) if (a.at <= w.T) { if (a.every) a.at = w.T + a.every; else delete alarms[n]; handlers.alarm({ name: n }); }
    }
    w.T = end; await w.settle();
  };
  w.st = () => w.store['st:77']; w.boot(); return w;
}
const FR = ['f1', 'f2', 'f3', 'f4', 'f5'], FG = ['f1', 'a', 'b', 'f2', 'c', 'd'], MIN = 6e4, HOUR = 60 * MIN;
const scanned = async o => { const w = world(o); assert.deepEqual(copy(await w.send({ type: 'scan' })), { ok: true }); await w.run(2 * MIN); return w; };

test('scan alone clicks nothing', async () => { const w = await scanned({ following: FG, followers: FR }); await w.run(5 * HOUR); assert.equal(w.st().phase, 'ready'); assert.equal(w.clicks.length, 0); });
test('unfollows only the selected non-followers', async () => { const w = await scanned({ following: FG, followers: FR }); await w.send({ type: 'start', names: ['a', 'b', 'c', 'f1', 'stranger'] }); await w.run(HOUR); assert.deepEqual(w.clicks, ['a', 'b', 'c']); assert.equal(w.st().phase, 'done'); });
test('keep list wins even when it is changed later', async () => { const w = await scanned({ following: FG, followers: FR }); await w.send({ type: 'start', names: ['a', 'b', 'c'] }); await w.send({ type: 'save', settings: { keep: ['C'] } }); await w.run(HOUR); assert.deepEqual(w.clicks, ['a', 'b']); });
test('incomplete follower list refuses to start', async () => { const w = await scanned({ following: FG, followers: FR, extra: { realFollowers: 50 } }); assert.match(w.st().note, /returned 5 of 50/); assert.ok((await w.send({ type: 'start', names: ['a'] })).error); await w.run(HOUR); assert.equal(w.clicks.length, 0); });
test('account switch stops clicks until the right account is back', async () => { const w = await scanned({ following: FG, followers: FR, extra: { onClick: w => { if (w.clicks.length === 1) w.cookie = '99'; } } }); await w.send({ type: 'start', names: ['a', 'b', 'c'] }); await w.run(3 * HOUR); assert.deepEqual(w.clicks, ['a']); w.cookie = '77'; await w.run(HOUR); assert.deepEqual(w.clicks, ['a', 'b', 'c']); });
test('a block stops everything for 48 hours', async () => { const w = await scanned({ following: FG, followers: FR, extra: { blockAt: 2 } }); await w.send({ type: 'start', names: ['a', 'b', 'c'] }); await w.run(24 * HOUR); assert.equal(w.st().phase, 'blocked'); assert.match((await w.send({ type: 'resume' })).error, /blocked/); w.blockAt = null; await w.run(25 * HOUR); assert.equal(w.clicks.length, 2); await w.send({ type: 'resume' }); await w.run(HOUR); assert.equal(w.clicks.length, 3); });
test('a scan does not lift a block', async () => { const w = await scanned({ following: FG, followers: FR, extra: { blockAt: 0 } }); await w.send({ type: 'start', names: ['a'] }); await w.run(MIN); await w.send({ type: 'scan' }); await w.run(5 * MIN); assert.match((await w.send({ type: 'start', names: ['a'] })).error, /blocked/); });
test('daily limit continues the next day', async () => { const w = await scanned({ following: FG, followers: FR }); await w.send({ type: 'save', settings: { dailyLimit: 2 } }); await w.send({ type: 'start', names: ['a', 'b', 'c'] }); await w.run(10 * HOUR); assert.equal(w.clicks.length, 2); await w.run(8 * HOUR); assert.equal(w.clicks.length, 3); });
test('continues after the browser restarts', async () => { const w = await scanned({ following: FG, followers: FR }); await w.send({ type: 'start', names: ['a', 'b', 'c'] }); await w.run(10); w.boot(); await w.run(HOUR); assert.deepEqual(w.clicks, ['a', 'b', 'c']); assert.equal(w.store['log:77'].filter(x => x[1] === 'unfollowed').length, 3); });
test('never faster than the shortest pause', async () => { const at = []; const w = await scanned({ following: FG, followers: FR, extra: { onClick: w => at.push(w.T) } }); await w.send({ type: 'save', settings: { minSec: 1, maxSec: 1 } }); await w.send({ type: 'start', names: ['a', 'b', 'c'] }); await w.run(HOUR); assert.ok(at[1] - at[0] >= 29000 && at[2] - at[1] >= 29000); });
test('pauses when Instagram silently ignores the unfollows', async () => { const many = Array.from({ length: 60 }, (_, i) => 'n' + i); const w = await scanned({ following: many, followers: FR, extra: { frozenCount: 60 } }); await w.send({ type: 'start', names: many }); await w.run(5 * HOUR); assert.equal(w.st().phase, 'paused'); assert.equal(w.clicks.length, 40); });
test('needs English and a login', async () => { assert.match((await world({ following: [], followers: [], extra: { lang: false } }).send({ type: 'scan' })).error, /English/); assert.match((await world({ following: [], followers: [], extra: { cookie: null, user: null } }).send({ type: 'scan' })).error, /Log in/); });
