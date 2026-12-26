// Reads an Instagram data export (ZIP or JSON files) inside the browser. Nothing is uploaded.
(() => {
  const clean = s => (s || '').trim().replace(/^@/, '').toLowerCase();
  const names = list => (Array.isArray(list) ? list : []).map(x => {
    const d = (x.string_list_data || [])[0] || {};
    return clean(d.value || x.title || (d.href || '').split('?')[0].split('/').filter(Boolean).pop());
  }).filter(Boolean);
  function lists(files) { // files: [{name, text}]
    const followers = new Set(), following = new Set(); let gotFollowers = false, gotFollowing = false;
    for (const { name, text } of files) {
      const base = name.split('/').pop();
      if (/^followers(_\d+)?\.json$/.test(base)) { const j = JSON.parse(text); names(Array.isArray(j) ? j : j.relationships_followers).forEach(u => followers.add(u)); gotFollowers = true; }
      if (base === 'following.json') { const j = JSON.parse(text); names(Array.isArray(j) ? j : j.relationships_following).forEach(u => following.add(u)); gotFollowing = true; }
    }
    if (!gotFollowers || !gotFollowing) throw new Error('followers_1.json and following.json were not found. Export "Followers and following" as JSON, not HTML.');
    return { followers, following, notBack: [...following].filter(u => !followers.has(u)).sort() };
  }
  async function unzip(blob) { // only the two lists are unpacked
    const u16 = (v, o) => v.getUint16(o, true), u32 = (v, o) => v.getUint32(o, true), part = async (a, b) => new DataView(await blob.slice(a, b).arrayBuffer());
    const tailAt = Math.max(0, blob.size - 65557), tail = await part(tailAt, blob.size); let e = tail.byteLength - 22;
    while (e >= 0 && u32(tail, e) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This is not a ZIP file.');
    const at = u32(tail, e + 16); if (at === 0xffffffff) throw new Error('This ZIP is too large. Export only "Followers and following".');
    const dir = await part(at, at + u32(tail, e + 12)), out = [];
    for (let p = 0; p + 46 <= dir.byteLength && u32(dir, p) === 0x02014b50;) {
      const method = u16(dir, p + 10), size = u32(dir, p + 20), nl = u16(dir, p + 28), name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nl)), start = u32(dir, p + 42);
      if (/(^|\/)(followers(_\d+)?|following)\.json$/.test(name)) {
        const h = await part(start, start + 30), from = start + 30 + u16(h, 26) + u16(h, 28), data = blob.slice(from, from + size);
        out.push({ name, text: await new Response(method === 8 ? data.stream().pipeThrough(new DecompressionStream('deflate-raw')) : data).text() });
      }
      p += 46 + nl + u16(dir, p + 30) + u16(dir, p + 32);
    }
    return out;
  }
  async function read(files) {
    const all = [];
    for (const f of files) all.push(...(/\.zip$/i.test(f.name) ? await unzip(f) : [{ name: f.name, text: await f.text() }]));
    return lists(all);
  }
  globalThis.tidyExport = { read, lists };
})();
