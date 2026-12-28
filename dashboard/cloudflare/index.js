// Cloudflare Pages: serves the dashboard and forwards API and WebSocket traffic to the Render backend.
import { handleOtp, isOtpPath } from './otp.js';

const PROXIED = ['/api', '/socket.io'];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (isOtpPath(url.pathname)) return handleOtp(request, env);
    if (!PROXIED.some((p) => url.pathname === p || url.pathname.startsWith(p + '/'))) {
      const asset = await env.ASSETS.fetch(request);
      const res = new Response(asset.body, asset);
      res.headers.set('X-Frame-Options', 'SAMEORIGIN');
      res.headers.set('X-Content-Type-Options', 'nosniff');
      res.headers.set('Referrer-Policy', 'same-origin');
      return res;
    }

    const backend = new URL(env.BACKEND_URL);
    const headers = new Headers(request.headers);
    // The backend only accepts its own origin. Translate ours, and leave any other origin
    // untouched so cross-site requests are still refused.
    if (headers.get('Origin') === url.origin) headers.set('Origin', backend.origin);
    const referer = headers.get('Referer');
    if (referer?.startsWith(url.origin + '/')) headers.set('Referer', backend.origin + referer.slice(url.origin.length));

    return fetch(new Request(backend.origin + url.pathname + url.search, new Request(request, { headers })), {
      redirect: 'manual',
    });
  },
};
