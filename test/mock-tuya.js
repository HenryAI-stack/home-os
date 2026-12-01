// In-memory fake of the Tuya Cloud OpenAPI. Verifies every request signature
// with node:crypto (independent of the Worker's Web Crypto implementation).

import { createHash, createHmac } from 'node:crypto';

export const CLIENT_ID = 'testclientid';
export const CLIENT_SECRET = 'testsecret';
const TOKEN = 'tok123';

// Modeled after an LSC / Tuya RGBIC desk lamp.
export function makeLamp() {
  return {
    id: 'bf_aurora_1',
    name: 'Desk lamp',
    category: 'dj',
    product_name: 'Smart Aurora Desk Lamp',
    online: true,
    local_key: 'SECRET_LOCAL_KEY',
    spec: {
      category: 'dj',
      functions: [
        { code: 'switch_led', type: 'Boolean', values: '{}' },
        { code: 'work_mode', type: 'Enum', values: '{"range":["white","colour","scene","music"]}' },
        { code: 'bright_value_v2', type: 'Integer', values: '{"min":10,"max":1000,"scale":0,"step":1}' },
        { code: 'temp_value_v2', type: 'Integer', values: '{"min":0,"max":1000,"scale":0,"step":1}' },
        { code: 'colour_data_v2', type: 'Json', values: '{"h":{"min":0,"scale":0,"unit":"","max":360,"step":1},"s":{"min":0,"scale":0,"unit":"","max":1000,"step":1},"v":{"min":0,"scale":0,"unit":"","max":1000,"step":1}}' },
        { code: 'scene_data_v2', type: 'Json', values: '{}' },
        { code: 'dreamlight_scene_mode', type: 'Raw', values: '{}' },
        { code: 'countdown_1', type: 'Integer', values: '{"min":0,"max":86400}' },
      ],
    },
    status: [
      { code: 'switch_led', value: false },
      { code: 'work_mode', value: 'white' },
      { code: 'bright_value_v2', value: 1000 },
      { code: 'temp_value_v2', value: 500 },
      { code: 'colour_data_v2', value: '{"h":0,"s":1000,"v":1000}' },
      { code: 'scene_data_v2', value: '' },
      { code: 'dreamlight_scene_mode', value: 'AQIDBA==' },
      { code: 'countdown_1', value: 0 },
    ],
  };
}

function expectedSign({ method, path, body, token, t }) {
  const hash = createHash('sha256').update(body || '').digest('hex');
  const str = CLIENT_ID + (token || '') + t + `${method}\n${hash}\n\n${path}`;
  return createHmac('sha256', CLIENT_SECRET).update(str).digest('hex').toUpperCase();
}

export function createMockTuya(devices = [makeLamp()]) {
  const calls = [];
  const byId = new Map(devices.map((d) => [d.id, d]));
  const ok = (result) => ({ success: true, result, t: Date.now() });

  async function fetchImpl(url, init = {}) {
    const u = new URL(url);
    const pathWithQuery = u.pathname + u.search;
    const method = init.method || 'GET';
    const h = init.headers || {};
    const body = init.body || '';
    const respond = (data) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });

    if (h.client_id !== CLIENT_ID) return respond({ success: false, code: 1005, msg: 'clientId is invalid' });
    const sign = expectedSign({ method, path: pathWithQuery, body, token: h.access_token, t: h.t });
    if (h.sign !== sign) return respond({ success: false, code: 1004, msg: 'sign invalid' });

    calls.push({ method, path: pathWithQuery, body: body ? JSON.parse(body) : null });

    if (u.pathname === '/v1.0/token') return respond(ok({ access_token: TOKEN, expire_time: 7200, refresh_token: 'r', uid: 'u1' }));
    if (h.access_token !== TOKEN) return respond({ success: false, code: 1010, msg: 'token invalid' });

    if (u.pathname === '/v1.0/iot-01/associated-users/devices') {
      return respond(ok({ devices: devices.map(({ spec, status, ...d }) => d), has_more: false }));
    }
    let m = u.pathname.match(/^\/v1\.0\/devices\/([^/]+)$/);
    if (m && byId.has(m[1])) {
      const { spec, ...d } = byId.get(m[1]);
      return respond(ok(structuredClone(d)));
    }
    m = u.pathname.match(/^\/v1\.0\/iot-03\/devices\/([^/]+)\/(specification|status|commands)$/);
    if (m && byId.has(m[1])) {
      const d = byId.get(m[1]);
      if (m[2] === 'specification') return respond(ok({ ...d.spec, status: [] }));
      if (m[2] === 'status') return respond(ok(structuredClone(d.status)));
      if (m[2] === 'commands' && method === 'POST') {
        for (const c of JSON.parse(body).commands) {
          const s = d.status.find((x) => x.code === c.code);
          if (s) s.value = c.value;
          else d.status.push({ code: c.code, value: c.value });
        }
        return respond(ok(true));
      }
    }
    return respond({ success: false, code: 1106, msg: 'permission deny' });
  }

  return { fetchImpl, calls, devices: byId };
}

// Minimal Workers KV stand-in.
export function createKV() {
  const m = new Map();
  return {
    get: async (k) => (m.has(k) ? m.get(k) : null),
    put: async (k, v) => void m.set(k, v),
    delete: async (k) => void m.delete(k),
    _map: m,
  };
}

// LSC Smart Aurora Desk Lamp in "DP Instruction" mode (data points as reported by the real lamp).
export function makeAuroraLamp() {
  return {
    id: 'bfce_aurora_dp',
    name: 'Tischlampe',
    category: 'dd',
    product_name: 'smart table lamp',
    online: true,
    spec: {
      category: 'dd',
      functions: [
        { code: 'switch_led', type: 'Boolean', values: '{}' },
        { code: 'work_mode', type: 'Enum', values: '{"range":["white","colour","scene","music"]}' },
        { code: 'bright_value', type: 'Integer', values: '{"unit":"","min":10,"max":1000,"scale":0,"step":1}' },
        { code: 'temp_value', type: 'Integer', values: '{"unit":"","min":0,"max":1000,"scale":0,"step":1}' },
        { code: 'colour_data', type: 'String', values: '{"maxlen":255}' },
        { code: 'countdown', type: 'Integer', values: '{"unit":"s","min":0,"max":86400,"scale":0,"step":1}' },
        { code: 'up_light', type: 'Boolean', values: '{}' },
        { code: 'mid_light', type: 'Boolean', values: '{}' },
        { code: 'down_light', type: 'Boolean', values: '{}' },
        { code: 'up_light_mode', type: 'Enum', values: '{"range":["1","2","3","4","5","6","7","8"]}' },
        { code: 'local_music', type: 'Raw', values: '{}' },
        { code: 'mode_switch', type: 'Enum', values: '{"range":["colour","ambient"]}' },
        { code: 'up_bright', type: 'Integer', values: '{"unit":"","min":10,"max":1000,"scale":0,"step":1}' },
      ],
    },
    status: [
      { code: 'switch_led', value: true },
      { code: 'work_mode', value: 'colour' },
      { code: 'bright_value', value: 1000 },
      { code: 'temp_value', value: 421 },
      { code: 'colour_data', value: '000003e803e8' },
      { code: 'countdown', value: 0 },
      { code: 'up_light', value: true },
      { code: 'mid_light', value: true },
      { code: 'down_light', value: true },
      { code: 'up_light_mode', value: '6' },
      { code: 'local_music', value: 'AQEyMjIyMjI=' },
      { code: 'mode_switch', value: 'colour' },
      { code: 'music_mode', value: 5 },
      { code: 'music_speed', value: 68 },
      { code: 'countdown_time', value: 0 },
      { code: 'up_bright', value: 1000 },
    ],
  };
}
