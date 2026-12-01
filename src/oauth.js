// Minimal single-user OAuth 2.0 server for Google Home account linking.
// Tokens are stateless HMAC-signed blobs, so no database is needed.
// Rotate OAUTH_CLIENT_SECRET (or TOKEN_SECRET) to revoke every issued token.

import { b64urlEncode, b64urlDecodeToString, escapeHtml, hmacSha256, html, json, randomId, safeEqual } from './util.js';

const ACCESS_TTL = 3600; // 1 hour
const CODE_TTL = 600; // 10 minutes
const GOOGLE_REDIRECT_HOSTS = ['oauth-redirect.googleusercontent.com', 'oauth-redirect-sandbox.googleusercontent.com'];

const now = () => Math.floor(Date.now() / 1000);
export const oauthClientId = (env) => env.OAUTH_CLIENT_ID || 'google-home';
const signingKey = (env) => 'home-os-token:' + (env.TOKEN_SECRET || env.OAUTH_CLIENT_SECRET || '');

export async function issueToken(env, payload) {
  const body = b64urlEncode(JSON.stringify({ ...payload, n: randomId(6) }));
  const sig = b64urlEncode(await hmacSha256(signingKey(env), body));
  return `${body}.${sig}`;
}

export async function readToken(env, token, type) {
  if (!env.OAUTH_CLIENT_SECRET && !env.TOKEN_SECRET) return null;
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = b64urlEncode(await hmacSha256(signingKey(env), body));
  if (!safeEqual(sig, expected)) return null;
  let p;
  try {
    p = JSON.parse(b64urlDecodeToString(body));
  } catch {
    return null;
  }
  if (p.typ !== type) return null;
  if (p.exp && p.exp < now()) return null;
  return p;
}

export function isAllowedRedirect(uri, env) {
  let u;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || !GOOGLE_REDIRECT_HOSTS.includes(u.hostname)) return false;
  if (!u.pathname.startsWith('/r/')) return false;
  if (env.GOOGLE_PROJECT_ID && u.pathname !== `/r/${env.GOOGLE_PROJECT_ID}`) return false;
  return true;
}

function page(title, inner) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:dark}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d0f12;color:#e8eaed;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
.card{width:min(92vw,380px);background:#16191e;border:1px solid #262b33;border-radius:16px;padding:28px}
h1{font-size:20px;margin:0 0 4px}
p{color:#9aa3ad;margin:0 0 20px;font-size:14px}
label{display:block;font-size:13px;color:#9aa3ad;margin-bottom:6px}
input{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:10px;border:1px solid #2d333c;background:#0d0f12;color:#e8eaed;font-size:16px}
button{margin-top:16px;width:100%;padding:12px;border:0;border-radius:10px;background:#f5c542;color:#111;font-weight:600;font-size:16px;cursor:pointer}
.err{color:#ff7b72;font-size:14px;margin-top:12px}
.logo{font-size:28px;margin-bottom:8px}
</style></head><body><div class="card">${inner}</div></body></html>`;
}

function loginPage({ clientId, redirectUri, state, error }) {
  return page(
    'Link home-os',
    `<div class="logo">💡</div>
<h1>Link home-os with Google Home</h1>
<p>Enter your home-os admin password to let Google Home control your Tuya lights.</p>
<form method="post" autocomplete="off">
<input type="hidden" name="client_id" value="${escapeHtml(clientId)}">
<input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}">
<input type="hidden" name="state" value="${escapeHtml(state)}">
<input type="hidden" name="response_type" value="code">
<label for="pw">Admin password</label>
<input id="pw" name="password" type="password" required autofocus>
<button type="submit">Link account</button>
${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}
</form>`
  );
}

export async function handleAuthorize(request, env) {
  if (!env.OAUTH_CLIENT_SECRET || !env.ADMIN_PASSWORD) {
    return html(page('Not configured', '<h1>Not configured</h1><p>Set the OAUTH_CLIENT_SECRET and ADMIN_PASSWORD secrets in Cloudflare first.</p>'), 503);
  }
  let params = new URL(request.url).searchParams;
  let password = null;
  if (request.method === 'POST') {
    const form = await request.formData();
    params = new URLSearchParams();
    for (const k of ['client_id', 'redirect_uri', 'state', 'response_type']) params.set(k, String(form.get(k) || ''));
    password = String(form.get('password') || '');
  }
  const clientId = params.get('client_id') || '';
  const redirectUri = params.get('redirect_uri') || '';
  const state = params.get('state') || '';
  const responseType = params.get('response_type') || 'code';

  if (clientId !== oauthClientId(env)) {
    return html(page('Error', `<h1>Unknown client</h1><p>client_id does not match OAUTH_CLIENT_ID.</p>`), 400);
  }
  if (!isAllowedRedirect(redirectUri, env)) {
    return html(page('Error', '<h1>Invalid redirect</h1><p>redirect_uri must be a Google Home OAuth redirect URL (check GOOGLE_PROJECT_ID).</p>'), 400);
  }
  if (responseType !== 'code') {
    return html(page('Error', '<h1>Unsupported response_type</h1><p>Only the authorization code flow is supported.</p>'), 400);
  }

  let error = null;
  if (request.method === 'POST') {
    if (safeEqual(password, env.ADMIN_PASSWORD)) {
      const code = await issueToken(env, { typ: 'code', ru: redirectUri, exp: now() + CODE_TTL });
      const dest = new URL(redirectUri);
      dest.searchParams.set('code', code);
      if (state) dest.searchParams.set('state', state);
      return Response.redirect(dest.toString(), 302);
    }
    error = 'Wrong password.';
    await new Promise((r) => setTimeout(r, 750)); // slow down guessing
  }
  return html(loginPage({ clientId, redirectUri, state, error }), error ? 401 : 200);
}

async function readForm(request) {
  const ct = request.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    const j = await request.json().catch(() => ({}));
    return new URLSearchParams(Object.entries(j).map(([k, v]) => [k, String(v)]));
  }
  return new URLSearchParams(await request.text());
}

export async function handleToken(request, env) {
  if (request.method !== 'POST') return json({ error: 'invalid_request' }, 405);
  const form = await readForm(request);
  let clientId = form.get('client_id');
  let clientSecret = form.get('client_secret');
  const auth = request.headers.get('authorization') || '';
  if ((!clientId || !clientSecret) && /^Basic\s+/i.test(auth)) {
    try {
      const [id, ...rest] = atob(auth.replace(/^Basic\s+/i, '')).split(':');
      clientId = clientId || decodeURIComponent(id);
      clientSecret = clientSecret || decodeURIComponent(rest.join(':'));
    } catch {
      /* ignore malformed header */
    }
  }
  if (!env.OAUTH_CLIENT_SECRET || clientId !== oauthClientId(env) || !safeEqual(clientSecret || '', env.OAUTH_CLIENT_SECRET)) {
    return json({ error: 'invalid_client' }, 401);
  }

  const grant = form.get('grant_type');
  if (grant === 'authorization_code') {
    const p = await readToken(env, form.get('code'), 'code');
    const ru = form.get('redirect_uri');
    if (!p || (ru && ru !== p.ru)) return json({ error: 'invalid_grant' }, 400);
    return json({
      token_type: 'Bearer',
      access_token: await issueToken(env, { typ: 'access', exp: now() + ACCESS_TTL }),
      refresh_token: await issueToken(env, { typ: 'refresh', iat: now() }),
      expires_in: ACCESS_TTL,
    });
  }
  if (grant === 'refresh_token') {
    const p = await readToken(env, form.get('refresh_token'), 'refresh');
    if (!p) return json({ error: 'invalid_grant' }, 400);
    return json({
      token_type: 'Bearer',
      access_token: await issueToken(env, { typ: 'access', exp: now() + ACCESS_TTL }),
      expires_in: ACCESS_TTL,
    });
  }
  return json({ error: 'unsupported_grant_type' }, 400);
}

export async function verifyBearer(request, env) {
  const m = (request.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  if (!m) return false;
  return Boolean(await readToken(env, m[1].trim(), 'access'));
}
