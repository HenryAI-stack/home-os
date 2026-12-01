// Password-protected admin panel: setup status, device test controls, scene capture.
// Auth: HTTP Basic (any username, password = ADMIN_PASSWORD).
// API calls must carry the `x-home-os: 1` header (blocks cross-site form posts).

import { ADMIN_PAGE } from './admin-page.js';
import { createHome, DeviceError } from './home.js';
import { googleTraits, kelvinRange, toGoogleState } from './light.js';
import { oauthClientId } from './oauth.js';
import { captureCommands, deleteScene, listScenes, saveScene } from './scenes.js';
import { createTuyaClient } from './tuya.js';
import { html, json, safeEqual } from './util.js';

function checkBasic(request, env) {
  const h = request.headers.get('authorization') || '';
  if (!/^Basic\s+/i.test(h)) return false;
  try {
    const decoded = atob(h.replace(/^Basic\s+/i, ''));
    const pw = decoded.slice(decoded.indexOf(':') + 1);
    return safeEqual(pw, env.ADMIN_PASSWORD);
  } catch {
    return false;
  }
}

const unauthorized = () =>
  new Response('Authentication required', {
    status: 401,
    headers: { 'www-authenticate': 'Basic realm="home-os admin", charset="UTF-8"', 'cache-control': 'no-store' },
  });

export async function handleAdmin(request, env, path) {
  if (!env.ADMIN_PASSWORD) {
    return html('<h1>home-os</h1><p>Set the ADMIN_PASSWORD secret in Cloudflare to enable the admin panel.</p>', 503);
  }
  if (!checkBasic(request, env)) {
    await new Promise((r) => setTimeout(r, 500));
    return unauthorized();
  }
  if (path === '/admin') return html(ADMIN_PAGE);
  if (!path.startsWith('/admin/api/')) return json({ error: 'not found' }, 404);
  if (request.headers.get('x-home-os') !== '1') return json({ error: 'missing x-home-os header' }, 403);

  const tuya = createTuyaClient(env);
  const store = env.STORE;
  const home = createHome(env, tuya, store);
  const route = path.slice('/admin/api'.length);
  const method = request.method;
  const body = method === 'POST' ? await request.json().catch(() => ({})) : {};

  try {
    if (route === '/overview' && method === 'GET') return json(await overview(request, env, tuya, home, store));

    let m = route.match(/^\/devices\/([^/]+)\/(control|raw|capture|diagnostics|status)$/);
    if (m) {
      const id = decodeURIComponent(m[1]);
      if (m[2] === 'status' && method === 'GET') {
        // Union of both status endpoints: some DPs only show up in one of them.
        const [a, b] = await Promise.allSettled([tuya.getStatus(id), tuya.getDevice(id)]);
        const merged = new Map();
        for (const s of a.status === 'fulfilled' ? a.value || [] : []) merged.set(s.code, s.value);
        for (const s of b.status === 'fulfilled' ? b.value?.status || [] : []) if (!merged.has(s.code)) merged.set(s.code, s.value);
        if (!merged.size) throw a.reason || b.reason || new Error('No status');
        return json({ t: Date.now(), status: [...merged].map(([code, value]) => ({ code, value })) });
      }
      if (m[2] === 'diagnostics' && method === 'GET') {
        const d = await home.getFullDevice(id);
        let spec = null;
        let specError = null;
        try {
          spec = await tuya.getSpecification(id);
        } catch (e) {
          specError = e.message;
        }
        const strip = (list) => (list || []).map(({ code, type, values }) => ({ code, type, values }));
        // Deliberately no local_key / ip / uid: safe to paste into a chat.
        return json({
          device: { id, name: d.name, category: d.category, product_name: d.product_name, online: d.online },
          functions: strip(spec?.functions),
          statusSpec: strip(spec?.status),
          specError,
          status: d.status || [],
          profile: await home.getProfile(id, d.status),
        });
      }
      if (m[2] === 'capture' && method === 'GET') {
        const d = await home.getFullDevice(id);
        const profile = await home.getProfile(id, d.status);
        return json({ deviceId: id, commands: captureCommands(profile, d.status) });
      }
      if (m[2] === 'raw' && method === 'POST') {
        if (!Array.isArray(body.commands) || !body.commands.length) return json({ error: 'commands must be a non-empty array' }, 400);
        await tuya.sendCommands(id, body.commands);
        return json({ ok: true });
      }
      if (m[2] === 'control' && method === 'POST') {
        const ex = [];
        if ('on' in body) ex.push({ command: 'action.devices.commands.OnOff', params: { on: Boolean(body.on) } });
        if ('brightness' in body) ex.push({ command: 'action.devices.commands.BrightnessAbsolute', params: { brightness: Number(body.brightness) } });
        if (body.hsv) {
          ex.push({
            command: 'action.devices.commands.ColorAbsolute',
            params: { color: { spectrumHSV: { hue: Number(body.hsv.hue), saturation: Number(body.hsv.saturation), value: 1 } } },
          });
        }
        if ('kelvin' in body) ex.push({ command: 'action.devices.commands.ColorAbsolute', params: { color: { temperature: Number(body.kelvin) } } });
        if (!ex.length) return json({ error: 'nothing to do' }, 400);
        return json({ ok: true, states: await home.executeOnDevice(id, ex) });
      }
    }

    if (route === '/scenes' && method === 'POST') return json({ ok: true, scene: await saveScene(store, body) });
    m = route.match(/^\/scenes\/([^/]+)(\/play)?$/);
    if (m && method === 'DELETE' && !m[2]) {
      await deleteScene(store, decodeURIComponent(m[1]));
      return json({ ok: true });
    }
    if (m && method === 'POST' && m[2]) {
      const scene = await home.runScene(decodeURIComponent(m[1]));
      return json({ ok: true, scene });
    }
    return json({ error: 'not found' }, 404);
  } catch (e) {
    const status = e instanceof DeviceError ? 409 : 502;
    return json({ error: e.message }, status);
  }
}

async function overview(request, env, tuya, home, store) {
  const origin = new URL(request.url).origin;
  const config = {
    secrets: {
      TUYA_CLIENT_ID: Boolean(env.TUYA_CLIENT_ID),
      TUYA_CLIENT_SECRET: Boolean(env.TUYA_CLIENT_SECRET),
      OAUTH_CLIENT_SECRET: Boolean(env.OAUTH_CLIENT_SECRET),
      ADMIN_PASSWORD: true,
    },
    kv: Boolean(store),
    tuyaEndpoint: tuya.endpoint,
    kelvin: kelvinRange(env),
    google: {
      clientId: oauthClientId(env),
      authorizationUrl: `${origin}/oauth/authorize`,
      tokenUrl: `${origin}/oauth/token`,
      fulfillmentUrl: `${origin}/smarthome`,
      projectIdSet: Boolean(env.GOOGLE_PROJECT_ID),
    },
  };

  let devices = [];
  let tuyaError = null;
  try {
    const fresh = new URL(request.url).searchParams.has('fresh');
    const list = await tuya.listDevices();
    devices = await Promise.all(
      list.map(async (d) => {
        try {
          if (fresh) await home.clearCache(d.id);
          const det = await home.getFullDevice(d.id);
          const profile = await home.getProfile(d.id, det.status);
          return {
            id: d.id,
            name: det.name || d.name,
            online: Boolean(det.online),
            category: det.category || d.category,
            product: det.product_name || d.product_name,
            exposed: home.isAllowed(d.id) && Boolean(profile.kind),
            profile,
            google: profile.kind ? googleTraits(profile, env) : null,
            state: toGoogleState(profile, det.status, det.online, env),
            zones: (profile.zones || []).map((z) => ({
              id: d.id + '#' + z.zone,
              label: z.label,
              profile: z,
              google: googleTraits(z, env),
              state: toGoogleState(z, det.status, det.online, env),
            })),
            status: det.status || [],
          };
        } catch (e) {
          return { id: d.id, name: d.name, online: false, error: e.message, status: [] };
        }
      })
    );
  } catch (e) {
    tuyaError = e.message;
  }
  const scenes = await listScenes(store).catch(() => []);
  return { config, devices, scenes, tuyaError };
}
