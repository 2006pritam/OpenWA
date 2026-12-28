/*
MIT License

Copyright (c) 2026 UmangSattawan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
// WhatsApp OTP service on Cloudflare (D1 + OpenWA).
// Features ported from OpenWA-OTP (MIT, Copyright (c) 2026 UmangSattawan): https://github.com/UmangSattawan/OpenWA-OTP
import { PAGE } from './otp-page.js';

export const DEFAULT_TEMPLATE =
  '*{{appName}}*\n\nYour one-time password (OTP) is:\n\n{{otp}}\n\nValid for *{{expiry}} minutes*.\nDo not share this code with anyone.';
const MAX_ATTEMPTS = 5;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS apps (id TEXT PRIMARY KEY, slug TEXT UNIQUE, name TEXT, template TEXT,
     digits INTEGER, ttl INTEGER, cooldown INTEGER, hourly INTEGER)`,
  'CREATE TABLE IF NOT EXISTS keys (id TEXT PRIMARY KEY, app_id TEXT, hash TEXT UNIQUE, hint TEXT, created INTEGER)',
  'CREATE TABLE IF NOT EXISTS codes (app_id TEXT, phone TEXT, hash TEXT, expires INTEGER, attempts INTEGER, PRIMARY KEY (app_id, phone))',
  'CREATE TABLE IF NOT EXISTS cooldowns (phone TEXT PRIMARY KEY, until INTEGER)',
  'CREATE TABLE IF NOT EXISTS senders (id TEXT PRIMARY KEY, last_used INTEGER)',
  'CREATE TABLE IF NOT EXISTS logs (at INTEGER, app_id TEXT, phone TEXT, event TEXT)',
];

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (status, error, extra) => json({ ok: false, error, ...extra }, status);
const now = () => Date.now();
const mask = (p) => p.slice(0, 2) + '******' + p.slice(-3);

function randomInt(max) {
  const limit = Math.floor(2 ** 32 / max) * max;
  const a = new Uint32Array(1);
  do crypto.getRandomValues(a);
  while (a[0] >= limit);
  return a[0] % max;
}

export function normalizePhone(raw) {
  const digits = typeof raw === 'string' ? raw.replace(/\D/g, '') : '';
  const full = digits.length === 10 ? '91' + digits : digits;
  return full.length >= 11 && full.length <= 15 ? full : '';
}

export function renderMessage(app, otp) {
  const spaced = otp.slice(0, otp.length / 2).split('').join(' ') + '  ' + otp.slice(otp.length / 2).split('').join(' ');
  return (app.template || DEFAULT_TEMPLATE)
    .replace(/(?<!\{)\{([^{}]*\|[^{}]*)\}(?!\})/g, (_, group) => {
      const options = group.split('|');
      return options[randomInt(options.length)].trim();
    })
    .replaceAll('{{appName}}', () => app.name)
    .replaceAll('{{otp}}', `*${spaced}*`)
    .replaceAll('{{expiry}}', String(Math.max(1, Math.round(app.ttl / 60))));
}

const codeHash = (env, appId, phone, otp) => sha256(`${env.OPENWA_API_KEY}:${appId}:${phone}:${otp}`);
const log = (db, appId, phone, event) =>
  db.prepare('INSERT INTO logs VALUES (?,?,?,?)').bind(now(), appId, mask(phone), event).run();

async function openwa(env, path, init) {
  return fetch(env.BACKEND_URL + '/api/sessions' + path, {
    ...init,
    headers: { 'Content-Type': 'application/json', 'X-API-Key': env.OPENWA_API_KEY },
    signal: AbortSignal.timeout(20000),
  });
}

// Picks the linked WhatsApp session that has been idle longest.
async function pickSender(env, db) {
  const res = await openwa(env, '');
  if (!res.ok) return null;
  const ready = (await res.json()).filter((s) => s.status === 'ready');
  if (!ready.length) return null;
  const { results } = await db.prepare('SELECT id, last_used FROM senders').all();
  const used = new Map(results.map((r) => [r.id, r.last_used]));
  ready.sort((a, b) => (used.get(a.id) || 0) - (used.get(b.id) || 0));
  await db.prepare('INSERT OR REPLACE INTO senders VALUES (?,?)').bind(ready[0].id, now()).run();
  return ready[0].id;
}

export async function sendOtp(env, db, app, rawPhone) {
  const phone = normalizePhone(rawPhone);
  if (!phone) return fail(400, 'Enter a valid phone number with country code.');

  const { n } = await db
    .prepare("SELECT COUNT(*) AS n FROM logs WHERE app_id = ? AND event = 'sent' AND at > ?")
    .bind(app.id, now() - 3600_000)
    .first();
  if (n >= app.hourly) return fail(429, 'Hourly limit reached for this app.');

  // Claim the cooldown in one statement so two parallel requests cannot both send.
  const claimed = await db
    .prepare(
      'INSERT INTO cooldowns VALUES (?1, ?2) ON CONFLICT(phone) DO UPDATE SET until = ?2 WHERE until <= ?3 RETURNING phone',
    )
    .bind(phone, now() + app.cooldown * 1000, now())
    .first();
  if (!claimed) return fail(429, `Wait ${app.cooldown} seconds before requesting another code.`);

  const otp = String(10 ** (app.digits - 1) + randomInt(9 * 10 ** (app.digits - 1)));
  let sent = false;
  try {
    const sender = await pickSender(env, db);
    if (sender) {
      const res = await openwa(env, `/${encodeURIComponent(sender)}/messages/send-text`, {
        method: 'POST',
        body: JSON.stringify({ chatId: phone + '@c.us', text: renderMessage(app, otp) }),
      });
      sent = res.ok;
      if (!sent) console.log('send failed', res.status, await res.text());
    }
  } catch (e) {
    console.log('send failed', e.message);
  }
  if (!sent) {
    await db.prepare('DELETE FROM cooldowns WHERE phone = ?').bind(phone).run();
    await log(db, app.id, phone, 'failed');
    return fail(503, 'WhatsApp is not available. Check that a session is linked.');
  }
  await db
    .prepare('INSERT OR REPLACE INTO codes VALUES (?,?,?,?,0)')
    .bind(app.id, phone, await codeHash(env, app.id, phone, otp), now() + app.ttl * 1000)
    .run();
  await log(db, app.id, phone, 'sent');
  return json({ ok: true, expiresIn: app.ttl });
}

export async function verifyOtp(env, db, app, rawPhone, otp) {
  const phone = normalizePhone(rawPhone);
  if (!phone || !/^\d{4,6}$/.test(String(otp))) return fail(400, 'Phone and code are required.');
  // Count the attempt first, atomically, so parallel guesses cannot exceed the limit.
  const row = await db
    .prepare(
      'UPDATE codes SET attempts = attempts + 1 WHERE app_id = ? AND phone = ? AND expires > ? AND attempts < ? RETURNING hash, attempts',
    )
    .bind(app.id, phone, now(), MAX_ATTEMPTS)
    .first();
  if (!row) return fail(400, 'Code expired, already used, or too many attempts. Request a new one.');
  if (row.hash !== (await codeHash(env, app.id, phone, String(otp)))) {
    return fail(400, 'Invalid code.', { attemptsLeft: MAX_ATTEMPTS - row.attempts });
  }
  const used = await db
    .prepare('DELETE FROM codes WHERE app_id = ? AND phone = ? AND hash = ? RETURNING phone')
    .bind(app.id, phone, row.hash)
    .first();
  if (!used) return fail(400, 'Code already used.');
  await log(db, app.id, phone, 'verified');
  return json({ ok: true });
}

const clamp = (value, min, max, fallback) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
};

async function createKey(db, appId) {
  const key = 'wa_live_' + hex(crypto.getRandomValues(new Uint8Array(24)));
  await db
    .prepare('INSERT INTO keys VALUES (?,?,?,?,?)')
    .bind(crypto.randomUUID(), appId, await sha256(key), key.slice(-4), now())
    .run();
  return key;
}

// Accepts the OpenWA API key, or the dashboard's signed-in admin session.
async function isAdmin(request, env) {
  const given = request.headers.get('x-admin-key');
  if (given) return (await sha256(given)) === (await sha256(env.OPENWA_API_KEY));
  const session = (request.headers.get('cookie') || '').match(/(?:^|;\s*)openwa_session=([^;]+)/);
  // The custom header cannot be sent cross-site without a preflight, which this service never grants.
  if (!session || request.headers.get('x-requested-with') !== 'OpenWA-Dashboard') return false;
  const res = await fetch(env.BACKEND_URL + '/api/auth/session', {
    headers: { Cookie: 'openwa_session=' + session[1], 'X-Requested-With': 'OpenWA-Dashboard' },
  });
  if (!res.ok) return false;
  const info = await res.json();
  return info.role === 'admin' && !info.scoped;
}

async function admin(request, env, db, path, body) {
  if (!(await isAdmin(request, env))) return fail(401, 'Sign in as an admin.');
  const method = request.method;
  const [resource, id, sub] = path.split('/');

  if (resource === 'overview' && method === 'GET') {
    const [apps, keys, logs] = await db.batch([
      db.prepare('SELECT * FROM apps ORDER BY name'),
      db.prepare('SELECT id, app_id, hint FROM keys ORDER BY created'),
      db.prepare('SELECT l.at, l.phone, l.event, a.name AS app FROM logs l LEFT JOIN apps a ON a.id = l.app_id ORDER BY l.at DESC LIMIT 30'),
    ]);
    return json({ ok: true, apps: apps.results, keys: keys.results, logs: logs.results, defaultTemplate: DEFAULT_TEMPLATE });
  }

  if (resource === 'apps' && method === 'POST' && !sub) {
    const name = String(body.name || '').trim().slice(0, 60);
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!slug) return fail(400, 'Enter an app name.');
    const template = String(body.template || '').slice(0, 1500) || DEFAULT_TEMPLATE;
    if (!template.includes('{{otp}}')) return fail(400, 'The message must contain {{otp}}.');
    const values = [
      name,
      template,
      Number(body.digits) === 4 ? 4 : 6,
      clamp(body.ttl, 60, 900, 300),
      clamp(body.cooldown, 30, 3600, 60),
      clamp(body.hourly, 1, 500, 30),
    ];
    if (id) {
      await db.prepare('UPDATE apps SET name=?, template=?, digits=?, ttl=?, cooldown=?, hourly=? WHERE id=?').bind(...values, id).run();
      return json({ ok: true });
    }
    const appId = crypto.randomUUID();
    const inserted = await db
      .prepare('INSERT OR IGNORE INTO apps (id, slug, name, template, digits, ttl, cooldown, hourly) VALUES (?,?,?,?,?,?,?,?) RETURNING id')
      .bind(appId, slug, ...values)
      .first();
    if (!inserted) return fail(409, 'An app with that name already exists.');
    return json({ ok: true, key: await createKey(db, appId) });
  }

  if (resource === 'apps' && id && sub === 'keys' && method === 'POST') {
    if (!(await db.prepare('SELECT 1 FROM apps WHERE id = ?').bind(id).first())) return fail(404, 'App not found.');
    return json({ ok: true, key: await createKey(db, id) });
  }
  if (resource === 'keys' && id && method === 'DELETE') {
    await db.prepare('DELETE FROM keys WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }
  if (resource === 'apps' && id && method === 'DELETE') {
    await db.batch(
      ['DELETE FROM apps WHERE id = ?', 'DELETE FROM keys WHERE app_id = ?', 'DELETE FROM codes WHERE app_id = ?'].map((q) => db.prepare(q).bind(id)),
    );
    return json({ ok: true });
  }
  if (resource === 'apps' && id && (sub === 'test-send' || sub === 'test-verify') && method === 'POST') {
    const app = await db.prepare('SELECT * FROM apps WHERE id = ?').bind(id).first();
    if (!app) return fail(404, 'App not found.');
    return sub === 'test-send' ? sendOtp(env, db, app, body.phone) : verifyOtp(env, db, app, body.phone, body.otp);
  }
  return fail(404, 'Not found.');
}

export const isOtpPath = (p) => p === '/otp' || p.startsWith('/otp/') || p.startsWith('/api/v1/');

export async function handleOtp(request, env) {
  const { pathname } = new URL(request.url);
  if (pathname === '/otp' && request.method === 'GET') {
    return new Response(PAGE, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'SAMEORIGIN', 'Cache-Control': 'no-store' },
    });
  }
  const db = env.OTP_DB;
  if (!db || !env.OPENWA_API_KEY) return fail(503, 'OTP service is not configured.');
  await db.batch(SCHEMA.map((q) => db.prepare(q)));
  const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};

  if (pathname.startsWith('/otp/admin/')) return admin(request, env, db, pathname.slice('/otp/admin/'.length), body || {});

  // Public API: /api/v1/send-otp, /api/v1/verify-otp, or /api/v1/apps/<slug>/...
  const match = pathname.match(/^\/api\/v1\/(?:apps\/([a-z0-9-]+)\/)?(send-otp|verify-otp)$/);
  if (!match || request.method !== 'POST') return fail(404, 'Not found.');
  const key = request.headers.get('x-api-key') || (request.headers.get('authorization') || '').replace(/^Bearer /, '');
  const app = await db
    .prepare('SELECT a.* FROM keys k JOIN apps a ON a.id = k.app_id WHERE k.hash = ?')
    .bind(await sha256(key))
    .first();
  if (!app || (match[1] && match[1] !== app.slug)) return fail(401, 'Invalid API key.');
  return match[2] === 'send-otp' ? sendOtp(env, db, app, body?.phone) : verifyOtp(env, db, app, body?.phone, body?.otp);
}
