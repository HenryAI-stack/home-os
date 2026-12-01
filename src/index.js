// home-os — free Google Home ⇄ Tuya Cloud bridge on Cloudflare Workers.
//
// Routes
//   GET  /                 landing page
//   GET  /health           liveness check
//   GET  /oauth/authorize  account-linking login (Google Home → you)
//   POST /oauth/token      token exchange / refresh
//   POST /smarthome        Google Home fulfillment (SYNC / QUERY / EXECUTE / DISCONNECT)
//   GET  /admin            admin panel (Basic auth, password = ADMIN_PASSWORD)

import { handleAdmin } from './admin.js';
import { handleSmartHome } from './google.js';
import { createHome } from './home.js';
import { handleAuthorize, handleToken, verifyBearer } from './oauth.js';
import { createTuyaClient } from './tuya.js';
import { html, json } from './util.js';

const LANDING = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>home-os</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d10;color:#e7e9ec;font:16px system-ui,sans-serif}
a{color:#f5c542}main{text-align:center}</style></head><body><main><div style="font-size:42px">💡</div><h1>home-os</h1>
<p>Tuya → Google Home bridge is running.</p><p><a href="/admin">Open admin panel</a></p></main></body></html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    try {
      if (path === '/oauth/authorize') return await handleAuthorize(request, env);
      if (path === '/oauth/token') return await handleToken(request, env);

      if (path === '/smarthome') {
        if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
        if (!(await verifyBearer(request, env))) {
          return json({ error: 'invalid_token' }, 401, { 'www-authenticate': 'Bearer error="invalid_token"' });
        }
        const body = await request.json();
        const home = createHome(env, createTuyaClient(env), env.STORE);
        return json(await handleSmartHome(body, home));
      }

      if (path === '/admin' || path.startsWith('/admin/')) return await handleAdmin(request, env, path);
      if (path === '/health') return json({ ok: true });
      if (path === '/favicon.ico') return new Response(null, { status: 204 });
      if (path === '/') return html(LANDING);
      return json({ error: 'not found' }, 404);
    } catch (e) {
      console.error(e?.stack || String(e));
      return json({ error: 'internal error' }, 500);
    }
  },
};
