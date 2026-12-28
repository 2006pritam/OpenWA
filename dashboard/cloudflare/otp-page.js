// Single-page OTP console. All user data is written with textContent, never as HTML.
export const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OTP console</title>
<style>
:root{color-scheme:light dark;--bg:#f4f7f5;--card:#fff;--text:#14231b;--soft:#5d6b63;--line:#dfe7e2}
@media(prefers-color-scheme:dark){:root{--bg:#0e1512;--card:#17211c;--text:#e8f0eb;--soft:#9aaba1;--line:#2b3a32}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,sans-serif;padding:16px}
main{max-width:720px;margin:0 auto}section{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px;margin:14px 0}
h1{font-size:24px;margin:8px 0}h2{font-size:17px;margin:0 0 10px}label{display:block;margin:8px 0;color:var(--soft)}
input,textarea,select{display:block;width:100%;padding:9px;margin-top:3px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--text);font:inherit}
button{padding:9px 14px;border:0;border-radius:8px;background:#127a43;color:#fff;font:600 14px system-ui;cursor:pointer;margin:4px 6px 4px 0}
button.plain{background:transparent;color:var(--text);border:1px solid var(--line)}
.row{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}
pre{white-space:pre-wrap;word-break:break-all;background:var(--bg);padding:10px;border-radius:8px;margin:8px 0}
#msg{position:sticky;bottom:8px;background:#14231b;color:#fff;padding:10px 14px;border-radius:8px}[hidden]{display:none}
a{color:inherit}
</style></head><body><main>
<h1>OTP console</h1><p id="back"><a href="/">Back to the OpenWA dashboard</a></p>
<section id="login"><h2>Sign in</h2><label>OpenWA API key<input id="adminKey" type="password" autocomplete="off"></label><button id="signIn">Sign in</button></section>
<div id="app" hidden>
<section id="keyBox" hidden><h2>New app key</h2><p>Copy it now. It is shown only once.</p><pre id="newKey"></pre></section>
<section><h2 id="formTitle">New app</h2>
<label>App name<input id="name"></label>
<label>Message (use {{appName}}, {{otp}}, {{expiry}}; {Hi|Hello} picks one)<textarea id="template" rows="7"></textarea></label>
<div class="row"><label>Digits<select id="digits"><option>6</option><option>4</option></select></label>
<label>Valid (seconds)<input id="ttl" type="number" value="300"></label>
<label>Resend wait (seconds)<input id="cooldown" type="number" value="60"></label>
<label>Max per hour<input id="hourly" type="number" value="30"></label></div>
<label>Preview<pre id="preview"></pre></label>
<button id="save">Create app</button><button id="cancel" class="plain" hidden>Cancel</button></section>
<section><h2>Apps</h2><div id="apps"></div></section>
<section><h2>Test</h2><label>App<select id="testApp"></select></label>
<div class="row"><label>Phone with country code<input id="phone" inputmode="numeric"></label><label>Code received<input id="code" inputmode="numeric"></label></div>
<button id="send">Send code</button><button id="verify" class="plain">Verify code</button></section>
<section><h2>Use it from your app</h2><pre id="docs"></pre></section>
<section><h2>Recent activity</h2><div id="logs"></div></section>
</div><p id="msg" hidden></p></main>
<script>
const $ = (id) => document.getElementById(id);
let key = '', data = null, editing = '', quiet = true;
try { key = sessionStorage.getItem('otpKey') || ''; } catch {}
const el = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
const say = (t) => { $('msg').textContent = t; $('msg').hidden = false; clearTimeout(say.t); say.t = setTimeout(() => ($('msg').hidden = true), 5000); };
async function api(path, method = 'GET', body) {
  const res = await fetch('/otp/admin/' + path, { method, headers: { ...(key && { 'x-admin-key': key }), 'X-Requested-With': 'OpenWA-Dashboard', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const out = await res.json().catch(() => ({ error: 'Server error ' + res.status }));
  if (!res.ok) { if (!quiet) say(out.error + (out.attemptsLeft !== undefined ? ' Attempts left: ' + out.attemptsLeft : '')); throw new Error(out.error); }
  return out;
}
function preview() {
  const n = Number($('digits').value), otp = n === 4 ? '4 8  2 9' : '4 8 2  9 1 5';
  $('preview').textContent = $('template').value.split('{{appName}}').join($('name').value || 'My App').split('{{otp}}').join('*' + otp + '*').split('{{expiry}}').join(Math.round($('ttl').value / 60));
}
function reset() {
  editing = ''; $('formTitle').textContent = 'New app'; $('save').textContent = 'Create app'; $('cancel').hidden = true;
  $('name').value = ''; $('template').value = data.defaultTemplate; preview();
}
const button = (label, fn) => { const b = el('button', label, 'plain'); b.onclick = () => fn().catch(() => {}); return b; };
function showKey(k) { $('newKey').textContent = k; $('keyBox').hidden = false; $('keyBox').scrollIntoView(); }
async function load() {
  data = await api('overview');
  $('login').hidden = true; $('app').hidden = false;
  $('apps').replaceChildren(); $('testApp').replaceChildren();
  if (!data.apps.length) $('apps').append(el('p', 'No apps yet. Create one above.'));
  for (const a of data.apps) {
    const box = el('div', '');
    box.append(el('p', a.name + ' (' + a.slug + ')'));
    box.append(button('Edit', async () => { editing = a.id; for (const f of ['name', 'template', 'digits', 'ttl', 'cooldown', 'hourly']) $(f).value = a[f];
      $('formTitle').textContent = 'Edit app'; $('save').textContent = 'Save'; $('cancel').hidden = false; preview(); $('formTitle').scrollIntoView(); }));
    box.append(button('New key', async () => { const r = await api('apps/' + a.id + '/keys', 'POST', {}); await load(); showKey(r.key); }));
    box.append(button('Delete app', async () => { if (confirm('Delete ' + a.name + '?')) { await api('apps/' + a.id, 'DELETE'); await load(); } }));
    for (const k of data.keys.filter((k) => k.app_id === a.id))
      box.append(button('Revoke key ...' + k.hint, async () => { if (confirm('Revoke this key?')) { await api('keys/' + k.id, 'DELETE'); await load(); } }));
    $('apps').append(box);
    const o = el('option', a.name); o.value = a.id; $('testApp').append(o);
  }
  $('logs').replaceChildren(...data.logs.map((l) => el('div', new Date(l.at).toLocaleString() + '  ' + (l.app || 'deleted app') + '  ' + l.phone + '  ' + l.event)));
}
$('signIn').onclick = async () => { quiet = false; key = $('adminKey').value.trim(); try { await load(); reset(); try { sessionStorage.setItem('otpKey', key); } catch {} } catch {} };
$('save').onclick = async () => {
  const body = Object.fromEntries(['name', 'template', 'digits', 'ttl', 'cooldown', 'hourly'].map((f) => [f, $(f).value]));
  try { const r = await api(editing ? 'apps/' + editing : 'apps', 'POST', body); await load(); reset(); if (r.key) showKey(r.key); else say('Saved.'); } catch {}
};
$('cancel').onclick = reset;
for (const [id, action, done] of [['send', 'test-send', 'Code sent.'], ['verify', 'test-verify', 'Code is correct.']])
  $(id).onclick = async () => {
    if (!$('testApp').value) return say('Create an app first.');
    try { await api('apps/' + $('testApp').value + '/' + action, 'POST', { phone: $('phone').value, otp: $('code').value.trim() }); say(done); } catch {}
    load().catch(() => {});
  };
for (const f of ['name', 'template', 'digits', 'ttl']) $(f).addEventListener('input', preview);
$('docs').textContent = ['send-otp  {"phone":"919876543210"}', 'verify-otp  {"phone":"919876543210","otp":"123456"}'].map((l) => {
  const [p, b] = l.split('  '); return "curl -X POST " + location.origin + "/api/v1/" + p + " \\\\\\n  -H 'x-api-key: YOUR_APP_KEY' -H 'Content-Type: application/json' \\\\\\n  -d '" + b + "'"; }).join('\\n\\n');
if (window.self !== window.top) { $('back').hidden = true; document.querySelector('h1').hidden = true; }
// Signed in to the dashboard already? Then no second sign-in is needed.
load().then(reset).catch(() => {}).finally(() => (quiet = false));
</script></body></html>`;
