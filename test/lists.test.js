const test = require('node:test'), assert = require('node:assert'), zlib = require('node:zlib');
require('../extension/select.js'); require('../docs/parse.js');
const row = u => ({ title: '', string_list_data: [{ href: 'https://www.instagram.com/' + u, value: u }] });
const files = { 'connections/followers_and_following/followers_1.json': [row('ann'), row('bob')], 'connections/followers_and_following/following.json': { relationships_following: [{ title: 'Ann', string_list_data: [{ href: 'https://www.instagram.com/_u/ann' }] }, { title: 'zoe', string_list_data: [{ href: 'x' }] }] }, 'photos/a.json': {} };
function zip(entries) {
  const parts = [], dir = []; let at = 0;
  for (const [name, obj] of Object.entries(entries)) {
    const n = Buffer.from(name), d = zlib.deflateRawSync(JSON.stringify(obj)), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50); h.writeUInt16LE(8, 8); h.writeUInt16LE(n.length, 26); c.writeUInt32LE(0x02014b50); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  return new File([Buffer.concat([...parts, cd, e])], 'export.zip');
}
test('reads an export ZIP', async () => { const r = await tidyExport.read([zip(files)]); assert.deepEqual(r.notBack, ['zoe']); assert.equal(r.following.size, 2); });
test('explains a wrong file', async () => { await assert.rejects(tidyExport.read([new File(['x'], 'a.zip')]), /not a ZIP/); await assert.rejects(tidyExport.read([zip({ 'a.json': {} })]), /not found/); });
test('filters', () => {
  const fg = { ann: ['Ann', 0, 0], cafe_x: ['Hotel Restaurant', 0, 0], star: ['Star', 0, 1], shy: ['Shy', 1, 0], constructor: ['Odd', 0, 0] };
  assert.deepEqual(tidySelect(fg, { ann: [] }, { mode: 'nonfollowers', keep: ['CONSTRUCTOR'], keywords: ['restaurant'], skipVerified: true, skipPrivate: true }), []);
  assert.deepEqual(tidySelect(fg, { ann: [] }, { mode: 'nonfollowers' }), ['cafe_x', 'star', 'shy', 'constructor']);
  assert.equal(tidySelect(fg, { ann: [] }, { mode: 'everyone' }).length, 5);
});
