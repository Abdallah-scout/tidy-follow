// Runs page.js against a small fake Instagram page.
const fs = require('fs'), path = require('path'), vm = require('vm'), test = require('node:test'), assert = require('node:assert');
const code = fs.readFileSync(path.join(__dirname, '../extension/page.js'), 'utf8');
function page(o = {}) {
  const p = { cookie: 'ds_user_id=77', lang: 'en', label: 'Following', dialog: '', clicks: [], cur: '', ...o };
  const el = (t, f) => ({ innerText: t, click: () => { p.clicks.push(t); f?.(); } });
  const document = {
    get cookie() { return p.cookie; }, documentElement: { lang: p.lang }, body: { get innerText() { return p.cur; } }, dispatchEvent() { p.dialog = ''; },
    querySelector: () => ({ innerText: p.cur }),
    querySelectorAll: s => s.startsWith('button') ? [el(p.label, () => { p.dialog = 'menu'; })] : s === '[role=dialog]' ? (p.dialog ? [el(p.dialog)] : []) : p.dialog === 'menu' ? [el(p.confirm || 'Unfollow', () => { p.dialog = p.block ? 'Try Again Later' : ''; if (!p.block) p.label = 'Follow'; })] : []
  };
  const ctx = { document, location: { origin: 'x', get pathname() { return `/${p.cur}/`; } }, history: { pushState: (a, b, u) => { p.cur = u.slice(1, -1); p.onNav?.(p); } }, fetch: async () => p.status ? { ok: false, status: p.status } : { ok: true, status: 200, text: async () => '<title>x</title>' },
    AbortSignal: { timeout: () => null }, PopStateEvent: class {}, KeyboardEvent: class {}, dispatchEvent() {}, addEventListener() {}, postMessage() {}, setTimeout: f => setImmediate(f), encodeURIComponent, parseFloat };
  ctx.window = ctx; vm.runInNewContext(code, ctx); p.go = async () => (await ctx.__tidy.unfollow('ann', '77')).status; return p;
}
const none = p => assert.deepEqual(p.clicks, []);
test('clicks Following, then Unfollow', async () => { const p = page(); assert.equal(await p.go(), 'unfollowed'); assert.deepEqual(p.clicks, ['Following', 'Unfollow']); });
test('another account: no click', async () => { const p = page({ cookie: 'ds_user_id=99' }); assert.equal(await p.go(), 'wrong_account'); none(p); });
test('account switched while the profile loads: no click', async () => { const p = page({ onNav: p => { p.cookie = 'ds_user_id=99'; } }); assert.equal(await p.go(), 'wrong_account'); none(p); });
test('page in another language: no click', async () => { const p = page({ lang: 'fr' }); assert.equal(await p.go(), 'not_english'); none(p); });
test('unknown button labels are never clicked', async () => { const p = page({ label: 'Abonné(e)' }); assert.equal(await p.go(), 'timeout'); none(p); const q = page({ confirm: 'Restrict' }); assert.equal(await q.go(), 'no_button'); assert.deepEqual(q.clicks, ['Following']); });
test('not followed any more: no click', async () => { const p = page({ label: 'Follow Back' }); assert.equal(await p.go(), 'already'); none(p); });
test('reports a block', async () => { const p = page({ block: true }); assert.equal(await p.go(), 'block'); });
test('reports missing profiles and slow-down answers', async () => { assert.equal(await page({ status: 404 }).go(), 'gone'); assert.equal(await page({ status: 429 }).go(), 'slow_down'); });
