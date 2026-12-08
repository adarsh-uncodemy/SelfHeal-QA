const $ = s => document.querySelector(s);
const api = (url, method = 'GET', body) => fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Request failed'); return d; });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toast = t => { const e = document.createElement('div'); e.className = 'toast'; e.textContent = t; document.body.appendChild(e); setTimeout(() => e.remove(), 3200); };
const spark = (c, d) => `<svg viewBox="0 0 100 30" width="110" height="34"><polyline fill="none" stroke="${c}" stroke-width="2" points="${d.map((v, i) => `${i * 100 / (d.length - 1)},${30 - v}`).join(' ')}"/></svg>`;

function show(view) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('hidden', v.id !== 'v-' + view));
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.view === view));
  load();
}
document.querySelectorAll('#nav a').forEach(a => a.onclick = () => show(a.dataset.view));
document.querySelectorAll('[data-go]').forEach(a => a.onclick = () => show(a.dataset.go));

function chart(p) {
  const W = 520, H = 220, L = 40, B = 28, T = 22, x = i => L + i * (W - L - 20) / 6, y = v => T + (100 - v) * (H - T - B) / 100;
  const line = (d, c) => `<polyline fill="none" stroke="${c}" stroke-width="2.5" points="${d.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>` + d.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="#fff" stroke="${c}"/>`).join('');
  const grid = [0, 25, 50, 75, 100].map(v => `<line x1="${L}" x2="${W - 20}" y1="${y(v)}" y2="${y(v)}" stroke="#eee"/><text x="4" y="${y(v) + 4}" font-size="11" fill="#888">${v}%</text>`).join('');
  const labels = p.labels.map((l, i) => `<text x="${x(i) - 10}" y="${H - 8}" font-size="11" fill="#555">${l}</text>`).join('');
  $('#chart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%">${grid}${labels}${line(p.recovery, '#9b6cf0')}${line(p.success, '#2f7bff')}<text x="${x(6) - 30}" y="${y(p.success[6]) - 10}" font-size="12" font-weight="700" fill="#2f7bff">${p.success[6]}%</text></svg><small>● Success Rate &nbsp; <span style="color:#9b6cf0">●</span> Recovery Rate</small>`;
}
const runRow = r => `<tr><td>▸ ${r.name}</td><td>${r.browser}</td><td>${r.duration}</td><td><span class="st ${r.status}">${r.status}</span></td></tr>`;
const runHead = '<tr><th>Test Name</th><th>Browser</th><th>Duration</th><th>Status</th></tr>';
const actRow = a => `<li><span class="dot ${a.type}"></span><div>${esc(a.text)}<small>${a.ago}</small></div><span class="tag ${a.tag.replace(/[^A-Za-z]/g, '')}">${a.tag}</span></li>`;

async function load() {
  const d = await api('/api/dashboard'), t = d.totals;
  $('#auto').checked = d.autoRecover;
  $('#stats').innerHTML = [
    ['▶', '#ece8ff', t.passed.toLocaleString(), 'Tests Passed', '↑ +12.5%', 'up', '#2f7bff', [5, 9, 7, 14, 12, 20, 26]],
    ['⚠', '#fde4e8', t.healedSelectors, 'Healed Selectors', '↑ +18.3%', 'up', '#e5384f', [4, 6, 9, 7, 15, 13, 24]],
    ['✔', '#dcf7ec', t.success + '%', 'Success Rate', '↑ +0.6%', 'up', '#12a36b', [8, 10, 9, 15, 14, 22, 25]],
    ['◔', '#e1ecff', t.failed, 'Failed Tests', '↓ -8.3%', 'down', '#2f7bff', [6, 8, 12, 10, 18, 16, 24]]
  ].map(s => `<div class="card stat"><span class="ic" style="background:${s[1]}">${s[0]}</span><div><b>${s[2]}</b><small>${s[3]}</small><br><span class="${s[5]}">${s[4]}</span></div>${spark(s[6], s[7])}</div>`).join('');
  chart(d.performance);
  $('#activity').innerHTML = d.activity.map(actRow).join('');
  $('#runs').innerHTML = runHead + d.runs.map(runRow).join('');
  $('#ring').style.background = `conic-gradient(#14b8a6 ${d.recoveryRate * 3.6}deg,#e6f4f1 0)`;
  $('#ring').innerHTML = `<span><b>${d.recoveryRate}%</b>Recovery Rate</span>`;
  $('#insights').innerHTML = `<li>Total Broken Selectors <b>${t.healedSelectors}</b></li><li>Auto Recovered <b>${t.autoRecovered}</b></li><li>Manual Fixes <b>${t.manual}</b></li>`;
  $('#banner').textContent = `🚀 +${d.recoveryRate}% issues resolved automatically!`;
  if (!$('#v-runs').classList.contains('hidden')) { $('#runsAll').innerHTML = runHead + (await api('/api/runs')).map(runRow).join(''); renderTests(await api('/api/tests')); }
  if (!$('#v-healing').classList.contains('hidden')) $('#actAll').innerHTML = (await api('/api/activity')).map(actRow).join('');
  if (!$('#v-selectors').classList.contains('hidden')) {
    const s = await api('/api/selectors');
    $('#selAll').innerHTML = '<tr><th>Test</th><th>Broken</th><th>Healed to</th><th>Strategy</th><th>When</th></tr>' + s.map(x => `<tr><td>${esc(x.test)}</td><td><code>${esc(x.from)}</code></td><td><code>${esc(x.to)}</code></td><td>${x.strategy}</td><td>${x.ago}</td></tr>`).join('');
  }
  if (!$('#v-reports').classList.contains('hidden')) {
    $('#repText').textContent = `${t.passed} passed, ${t.failed} failed, ${t.autoRecovered} selectors auto-healed (${d.recoveryRate}% recovery)`;
    $('#dl').href = 'data:application/json,' + encodeURIComponent(JSON.stringify(d, null, 2)); $('#dl').download = 'selfheal-report.json';
  }
}

let htmlTests = {};
function renderTests(list) {
  htmlTests = Object.fromEntries(list.map(t => [t.id, t]));
  $('#tests').innerHTML = list.length ? list.map(t => `<div class="trow"><div><b>${esc(t.name)}</b> <span class="chip">${esc(t.browser)}</span> ${t.lastStatus ? `<span class="st ${t.lastStatus}">${t.lastStatus}</span>` : ''}
    <small>${t.html != null ? 'Pasted HTML' : esc(t.url)}</small><div>${t.steps.map(s => `<code>${esc(s.sel)}</code>`).join(' ')}</div></div>
    <div class="acts"><button class="btn primary sm" data-act="run" data-id="${t.id}">Run</button>${t.html != null ? `<button class="btn ghost sm" data-act="edit" data-id="${t.id}">Edit HTML</button>` : ''}<button class="btn ghost sm" data-act="del" data-id="${t.id}">Delete</button></div></div>`).join('')
    : '<p class="mut">No tests yet. Fill the form above to record your first test.</p>';
}
function showResult(r) {
  const html = r.status === 'Passed'
    ? (r.healed.length ? `✔ Self-Healing Successful!<br><small>${esc(r.name)}: ${r.healed.map(h => `${esc(h.from)} → ${esc(h.to)} (${h.strategy})`).join(', ')}</small>` : `✔ ${esc(r.name)} passed<br><small>No broken selectors this run.</small>`)
    : `✖ ${esc(r.name)} failed<br><small>${esc(r.error || 'Selector could not be recovered')}</small>`;
  ['#healMsg', '#runMsg'].forEach(s => { const b = $(s); b.className = 'success' + (r.status === 'Passed' ? '' : ' fail'); b.innerHTML = html; });
  toast(`${r.name}: ${r.status}`);
}
const fail = e => toast('⚠ ' + e.message);
$('#t-src').onchange = e => { $('#l-url').classList.toggle('hidden', e.target.value !== 'url'); $('#l-html').classList.toggle('hidden', e.target.value !== 'html'); };
$('#t-add').onclick = () => {
  const html = $('#t-src').value === 'html';
  api('/api/tests', 'POST', { name: $('#t-name').value, browser: $('#t-browser').value, url: html ? '' : $('#t-url').value, html: html ? $('#t-html').value : null, steps: $('#t-steps').value })
    .then(t => { toast(`Recorded "${t.name}" (${t.steps.length} steps)`); $('#t-name').value = $('#t-steps').value = ''; load(); }).catch(fail);
};
let editId = null;
$('#tests').onclick = e => {
  const b = e.target.closest('button[data-act]'); if (!b) return; const id = b.dataset.id;
  if (b.dataset.act === 'run') api(`/api/tests/${id}/run`, 'POST').then(showResult).then(load).catch(fail);
  if (b.dataset.act === 'del' && confirm('Delete this test?')) api(`/api/tests/${id}`, 'DELETE').then(load).catch(fail);
  if (b.dataset.act === 'edit') { editId = id; $('#m-html').value = htmlTests[id].html; $('#modal').classList.remove('hidden'); }
};
$('#m-cancel').onclick = () => $('#modal').classList.add('hidden');
$('#m-save').onclick = () => api(`/api/tests/${editId}`, 'PUT', { html: $('#m-html').value }).then(() => { $('#modal').classList.add('hidden'); toast('HTML updated – run the test'); load(); }).catch(fail);
$('#run').onclick = () => { show('runs'); $('#t-name').focus(); };
$('#run2').onclick = () => api('/api/tests/run-all', 'POST').then(rs => { if (!rs.length) return toast('No saved tests to run'); showResult(rs[0]); toast(`${rs.filter(r => r.status === 'Passed').length}/${rs.length} passed`); load(); }).catch(fail);
$('#demo').onclick = () => api('/api/demo', 'POST').then(rs => { showResult(rs[1]); load(); }).catch(fail);
$('#auto').onchange = e => api('/api/settings', 'POST', { autoRecover: e.target.checked }).then(() => toast('Auto Recover ' + (e.target.checked ? 'ON' : 'OFF')));
$('#q').oninput = e => { const v = e.target.value.toLowerCase(); document.querySelectorAll('#runs tr:not(:first-child),#runsAll tr:not(:first-child)').forEach(r => r.style.display = r.textContent.toLowerCase().includes(v) ? '' : 'none'); };
load();
