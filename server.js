// SelfHeal QA backend – zero dependencies. Run: node server.js
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');

/* ---------- Tiny HTML parser (no dependencies) ---------- */
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
function parseHTML(html) {
  html = String(html).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  const els = [], stack = [];
  const re = /<\/?([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[3] !== undefined) {                       // text node -> belongs to every open ancestor
      const t = m[3].replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
      if (t) stack.forEach(e => e.text = e.text ? e.text + ' ' + t : t);
      continue;
    }
    const tag = m[1].toLowerCase();
    if (m[0][1] === '/') { const i = stack.map(e => e.tag).lastIndexOf(tag); if (i >= 0) stack.length = i; continue; }
    const attrs = {}, ar = /([^\s=\/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
    let a;
    while ((a = ar.exec(m[2]))) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? '';
    const el = { tag, id: attrs.id || '', classes: (attrs.class || '').split(/\s+/).filter(Boolean), attrs: {}, text: '' };
    for (const [k, v] of Object.entries(attrs)) if (k !== 'id' && k !== 'class' && k !== 'style') el.attrs[k] = v;
    els.push(el);
    if (!VOID.has(tag) && !m[2].trim().endsWith('/')) stack.push(el);
  }
  return els;
}

/* ---------- Self-healing engine ---------- */
// Locator grammar: #id | .class | text=Label | tag | tag#id | tag.class | tag[attr="value"]
function matches(el, sel) {
  let m;
  if (sel.startsWith('text=')) return el.text === sel.slice(5).trim();
  if (sel[0] === '#') return el.id === sel.slice(1);
  if (sel[0] === '.') return el.classes.includes(sel.slice(1));
  if ((m = sel.match(/^(\w+)\[([\w-]+)=["']?(.*?)["']?\]$/))) return el.tag === m[1].toLowerCase() && el.attrs[m[2].toLowerCase()] === m[3];
  if ((m = sel.match(/^(\w+)#([\w-]+)$/))) return el.tag === m[1].toLowerCase() && el.id === m[2];
  if ((m = sel.match(/^(\w+)\.([\w-]+)$/))) return el.tag === m[1].toLowerCase() && el.classes.includes(m[2]);
  if (/^\w+$/.test(sel)) return el.tag === sel.toLowerCase();
  return false;
}
const find = (page, sel) => page.find(el => matches(el, sel)) || null;
const count = (page, sel) => page.filter(el => matches(el, sel)).length;

// Fingerprint is saved when the test is recorded; fallbacks are built from it.
const fingerprint = el => ({ tag: el.tag, id: el.id, attrs: { ...el.attrs }, text: el.text.length <= 60 ? el.text : '', classes: [...el.classes] });
function candidates(fp) {
  const c = [];
  for (const [k, v] of Object.entries(fp.attrs || {})) if (v) c.push({ strategy: 'attribute', sel: `${fp.tag}[${k}="${v}"]` });
  if (fp.text) c.push({ strategy: 'text', sel: `text=${fp.text}` });
  (fp.classes || []).forEach(cl => c.push({ strategy: 'class', sel: `.${cl}` }));
  return c;
}

function fetchUrl(u, redirects = 4) {
  return new Promise((resolve, reject) => {
    let url; try { url = new URL(u); } catch { return reject(new Error('Invalid URL')); }
    if (!/^https?:$/.test(url.protocol)) return reject(new Error('Only http/https URLs are supported'));
    const req = (url.protocol === 'https:' ? https : http).get(url, { headers: { 'User-Agent': 'SelfHealQA/1.0', Accept: 'text/html' }, timeout: 10000 }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume(); if (!redirects) return reject(new Error('Too many redirects'));
        return resolve(fetchUrl(new URL(res.headers.location, url).href, redirects - 1));
      }
      if (res.statusCode >= 400) { res.resume(); return reject(new Error('Page returned HTTP ' + res.statusCode)); }
      let data = ''; res.setEncoding('utf8');
      res.on('data', c => { data += c; if (data.length > 3e6) req.destroy(new Error('Page too large')); });
      res.on('end', () => resolve(data));
    });
    req.on('timeout', () => req.destroy(new Error('Request timed out')));
    req.on('error', reject);
  });
}
const getPage = async test => parseHTML(test.html != null ? test.html : await fetchUrl(test.url));
const fmtDur = ms => ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;

async function executeTest(test, autoRecover) {
  const t0 = Date.now(), healed = [];
  const done = (ok, error) => ({ ok, healed, error: error || null, ms: Date.now() - t0 });
  let page;
  try { page = await getPage(test); } catch (e) { return done(false, 'Could not load page: ' + e.message); }
  for (const s of test.steps) {
    if (find(page, s.sel)) continue;
    if (!autoRecover) return done(false, `Selector ${s.sel} not found (Auto Recover is OFF)`);
    const hit = candidates(s.fp).find(c => count(page, c.sel) === 1);
    if (!hit) return done(false, `Selector ${s.sel} not found and no fallback matched`);
    healed.push({ from: s.sel, to: hit.sel, strategy: hit.strategy });
    s.sel = hit.sel; s.fp = fingerprint(find(page, hit.sel));   // the healed selector becomes the new primary
  }
  return done(true);
}

/* ---------- State (user tests are saved to data.json) ---------- */
const ago = m => Date.now() - m * 60000;
const state = {
  autoRecover: true, nextId: 100, tests: [],
  totals: { passed: 1248, healedSelectors: 86, failed: 12, autoRecovered: 79, manual: 7, success: 98.4 },
  performance: { labels: ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'], success: [67,79,80,85,92,97,98.4], recovery: [60,73,77,82,86,92,92] },
  runs: [
    { id: 1, name: 'Login Flow Test', browser: 'Chrome', duration: '2m 12s', status: 'Passed' },
    { id: 2, name: 'Checkout Flow Test', browser: 'Firefox', duration: '3m 05s', status: 'Passed' },
    { id: 3, name: 'Profile Update Test', browser: 'Edge', duration: '1m 48s', status: 'Failed' },
    { id: 4, name: 'Search Functionality', browser: 'Chrome', duration: '2m 20s', status: 'Passed' } ],
  activity: [
    { type: 'pass', text: 'Test passed – Login Flow Test', tag: '+0.6%', at: ago(2) },
    { type: 'heal', text: 'Selector healed – button[type="submit"]', tag: 'Auto', at: ago(3) },
    { type: 'fail', text: 'Test failed – Profile Update Test', tag: 'Failed', at: ago(5) },
    { type: 'pass', text: 'Test passed – Search Functionality', tag: '+0.4%', at: ago(7) } ],
  selectors: [
    { test: 'Login Flow Test', from: '#login-btn', to: 'button[type="submit"]', strategy: 'attribute', at: ago(3) } ]
};
try { Object.assign(state, JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))); } catch {}
const save = () => { try { fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2)); } catch (e) { console.error('save failed:', e.message); } };
const fmtAgo = t => { const m = Math.max(1, Math.round((Date.now() - t) / 60000)); return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
const recoveryRate = () => Math.round(100 * state.totals.autoRecovered / state.totals.healedSelectors);
const fail = (status, message) => Object.assign(new Error(message), { status });

async function runSaved(test) {
  const r = await executeTest(test, state.autoRecover), t = state.totals;
  const run = { id: state.nextId++, name: test.name, browser: test.browser, duration: fmtDur(r.ms), status: r.ok ? 'Passed' : 'Failed', healed: r.healed, error: r.error };
  state.runs.unshift(run); state.runs = state.runs.slice(0, 30);
  r.healed.forEach(h => {
    t.healedSelectors++; t.autoRecovered++;
    state.selectors.unshift({ test: test.name, ...h, at: Date.now() });
    state.activity.unshift({ type: 'heal', text: `Selector healed – ${h.to}`, tag: 'Auto', at: Date.now() });
  });
  if (r.ok) { t.passed++; state.activity.unshift({ type: 'pass', text: `Test passed – ${test.name}`, tag: '+0.1%', at: Date.now() }); }
  else {
    t.failed++; t.healedSelectors++; t.manual++;
    state.activity.unshift({ type: 'fail', text: `Test failed – ${test.name}`, tag: 'Failed', at: Date.now() });
  }
  test.lastStatus = run.status;
  t.success = +(100 * t.passed / (t.passed + t.failed)).toFixed(1);
  state.activity = state.activity.slice(0, 30); state.selectors = state.selectors.slice(0, 50);
  save();
  return run;
}

async function createTest(b) {
  const name = String(b.name || '').trim();
  const steps = (Array.isArray(b.steps) ? b.steps : String(b.steps || '').split('\n')).map(s => String(s).trim()).filter(Boolean);
  const url = String(b.url || '').trim(), html = typeof b.html === 'string' && b.html.trim() ? b.html : null;
  if (!name) throw fail(400, 'Test name is required');
  if (!steps.length) throw fail(400, 'Add at least one selector (one per line)');
  if (!html && !url) throw fail(400, 'Provide a page URL or paste the page HTML');
  const test = { id: state.nextId++, name, browser: b.browser || 'Chrome', url: html ? '' : url, html, steps: [], createdAt: Date.now(), lastStatus: null };
  let page;
  try { page = await getPage(test); } catch (e) { throw fail(400, 'Could not load page: ' + e.message); }
  for (const sel of steps) {
    const el = find(page, sel);
    if (!el) throw fail(400, `Selector "${sel}" was not found on the page, so it cannot be recorded`);
    test.steps.push({ sel, fp: fingerprint(el) });
  }
  state.tests.unshift(test); save();
  return test;
}

const SAMPLE = drift => `<form class="login"><h1>Sign in</h1>
  <input ${drift ? 'id="user-email"' : 'id="email"'} name="email" type="text" class="field">
  <input id="password" name="password" type="password" class="field">
  <button ${drift ? 'id="btn-signin"' : 'id="login-btn"'} type="submit" class="btn">Login</button></form>`;

/* ---------- HTTP server ---------- */
const getTest = id => state.tests.find(t => t.id === +id) || (() => { throw fail(404, 'Test not found'); })();
const routes = [
  ['GET', /^\/api\/dashboard$/, () => ({ totals: state.totals, autoRecover: state.autoRecover, performance: state.performance, recoveryRate: recoveryRate(),
    runs: state.runs.slice(0, 4), activity: state.activity.slice(0, 4).map(a => ({ ...a, ago: fmtAgo(a.at) })) })],
  ['GET', /^\/api\/runs$/, () => state.runs],
  ['GET', /^\/api\/selectors$/, () => state.selectors.map(s => ({ ...s, ago: fmtAgo(s.at) }))],
  ['GET', /^\/api\/activity$/, () => state.activity.map(a => ({ ...a, ago: fmtAgo(a.at) }))],
  ['GET', /^\/api\/tests$/, () => state.tests],
  ['POST', /^\/api\/tests$/, body => createTest(body)],
  ['POST', /^\/api\/tests\/run-all$/, async () => { const out = []; for (const t of state.tests) out.push(await runSaved(t)); return out; }],
  ['POST', /^\/api\/tests\/(\d+)\/run$/, (body, id) => runSaved(getTest(id))],
  ['PUT', /^\/api\/tests\/(\d+)$/, (body, id) => { const t = getTest(id); if (t.html == null) throw fail(400, 'Only pasted-HTML tests can be edited'); t.html = String(body.html || ''); save(); return t; }],
  ['DELETE', /^\/api\/tests\/(\d+)$/, (body, id) => { getTest(id); state.tests = state.tests.filter(t => t.id !== +id); save(); return { ok: true }; }],
  ['POST', /^\/api\/settings$/, body => { state.autoRecover = !!body.autoRecover; save(); return { autoRecover: state.autoRecover }; }],
  ['POST', /^\/api\/demo$/, async () => {   // records a sample page, then "redesigns" it so healing is visible
    state.tests = state.tests.filter(t => t.name !== 'Demo – Login Page');
    const t = await createTest({ name: 'Demo – Login Page', html: SAMPLE(false), steps: ['#email', '#login-btn'] });
    const first = await runSaved(t); t.html = SAMPLE(true);
    return [first, await runSaved(t)];
  }]
];
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

http.createServer((req, res) => {
  const url = req.url.split('?')[0], route = routes.find(r => r[0] === req.method && r[1].test(url));
  if (route) {
    let raw = ''; req.on('data', c => { raw += c; if (raw.length > 5e6) req.destroy(); });
    req.on('end', async () => {
      let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch {}
      try {
        const out = await route[2](body, ...(url.match(route[1]).slice(1)));
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
      } catch (e) {
        res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }
  const file = path.join(__dirname, 'public', url === '/' ? 'index.html' : url);
  if (!file.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'text/plain' }); res.end(data);
  });
}).listen(PORT, () => console.log(`SelfHeal QA running at http://localhost:${PORT}`));
