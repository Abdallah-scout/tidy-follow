const $ = id => document.getElementById(id); let data = null;
function show() {
  const q = $('search').value.trim().toLowerCase(), hit = data.notBack.filter(u => u.includes(q));
  $('sum').textContent = `You follow ${data.following.size} accounts. ${data.notBack.length} don't follow you back.${hit.length > 500 ? ' Showing the first 500, use search for the rest.' : ''}`;
  $('list').replaceChildren(...hit.slice(0, 500).map(u => { const li = document.createElement('li'), l = document.createElement('label'), a = document.createElement('a'); a.href = 'https://www.instagram.com/' + encodeURIComponent(u) + '/'; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = u; l.append(a); li.append(l); return li; }));
}
$('file').onchange = async e => {
  $('msg').textContent = '';
  try { data = await tidyExport.read([...e.target.files]); $('out').hidden = false; show(); } catch (err) { $('out').hidden = true; $('msg').textContent = err.message; }
};
$('search').oninput = show;
$('csv').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['username\n' + data.notBack.join('\n')], { type: 'text/csv' })); a.download = 'not-following-back.csv'; a.click(); };
