// Minimal Tuya Cloud OpenAPI client (HMAC-SHA256 "new signature" algorithm).
// Docs: https://developer.tuya.com/en/docs/iot/new-singnature?id=Kbw0q34cs2e5g

import { hmacSha256, sha256Hex, toHex } from './util.js';

// Access tokens are valid ~2h. Cached per Worker isolate.
const tokenCache = new Map();

export class TuyaError extends Error {
  constructor(message, code, raw) {
    super(message);
    this.name = 'TuyaError';
    this.code = code;
    this.raw = raw;
  }
}

const HINTS = {
  1004: 'Signature invalid: check TUYA_CLIENT_ID / TUYA_CLIENT_SECRET (Access ID / Access Secret of your Tuya cloud project).',
  1106: 'Permission denied: the device is not linked to this Tuya cloud project. Link your Tuya app account in the project (Devices → Link App Account) and check that TUYA_ENDPOINT matches the project data center.',
  2009: 'Clock/time issue while signing the request. Try again.',
  28841002: 'Your Tuya IoT Core trial has expired. Extend it for free at platform.tuya.com → Cloud → Cloud Services → IoT Core → View Details → "Extend Trial Period".',
  28841101: 'This Tuya cloud project is not authorized for the API. Subscribe to "IoT Core" and "Authorization Token Management" in the project (Service API tab).',
  28841105: 'This Tuya cloud project is not authorized for the API. Subscribe to "IoT Core" in the project (Service API tab).',
};

function explain(data) {
  const code = data?.code;
  const msg = data?.msg || 'Unknown Tuya error';
  let hint = HINTS[code];
  if (!hint && /expire/i.test(msg)) hint = HINTS[28841002];
  return `Tuya error ${code}: ${msg}${hint ? ' — ' + hint : ''}`;
}

export function buildPath(path, query) {
  if (!query) return path;
  const keys = Object.keys(query).filter((k) => query[k] !== undefined && query[k] !== null && query[k] !== '').sort();
  if (!keys.length) return path;
  // Tuya signs the *unencoded* query with alphabetically sorted keys. Our values are plain ids/numbers.
  return path + '?' + keys.map((k) => `${k}=${query[k]}`).join('&');
}

export function createTuyaClient(env, fetchImpl = (...a) => fetch(...a)) {
  const endpoint = String(env.TUYA_ENDPOINT || 'https://openapi.tuyaeu.com').replace(/\/+$/, '');
  const clientId = env.TUYA_CLIENT_ID;
  const secret = env.TUYA_CLIENT_SECRET;
  const cacheKey = `${clientId}@${endpoint}`;

  function assertConfigured() {
    if (!clientId || !secret) {
      throw new TuyaError('Tuya is not configured: set the TUYA_CLIENT_ID and TUYA_CLIENT_SECRET secrets in Cloudflare.', 'config');
    }
  }

  async function sign({ method, pathWithQuery, body, token, t }) {
    const contentHash = await sha256Hex(body || '');
    const stringToSign = [method, contentHash, '', pathWithQuery].join('\n');
    const str = clientId + (token || '') + t + stringToSign;
    return toHex(await hmacSha256(secret, str)).toUpperCase();
  }

  async function rawRequest(method, pathWithQuery, { body, token } = {}) {
    const t = Date.now().toString();
    const bodyStr = body === undefined ? '' : JSON.stringify(body);
    const headers = {
      client_id: clientId,
      t,
      sign_method: 'HMAC-SHA256',
      sign: await sign({ method, pathWithQuery, body: bodyStr, token, t }),
    };
    if (token) headers.access_token = token;
    if (bodyStr) headers['Content-Type'] = 'application/json';
    const res = await fetchImpl(endpoint + pathWithQuery, { method, headers, body: bodyStr || undefined });
    let data;
    try {
      data = await res.json();
    } catch {
      throw new TuyaError(`Tuya returned HTTP ${res.status} without JSON`, res.status);
    }
    return data;
  }

  async function getToken(force = false) {
    assertConfigured();
    const cached = tokenCache.get(cacheKey);
    if (!force && cached && cached.exp > Date.now() + 60_000) return cached.token;
    const data = await rawRequest('GET', '/v1.0/token?grant_type=1');
    if (!data.success) throw new TuyaError(explain(data), data.code, data);
    const token = data.result.access_token;
    const ttl = (Number(data.result.expire_time) || 7200) * 1000;
    tokenCache.set(cacheKey, { token, exp: Date.now() + ttl });
    return token;
  }

  async function request(method, path, { query, body } = {}) {
    const pathWithQuery = buildPath(path, query);
    let token = await getToken();
    let data = await rawRequest(method, pathWithQuery, { body, token });
    if (!data.success && (data.code === 1010 || /token invalid/i.test(data.msg || ''))) {
      token = await getToken(true);
      data = await rawRequest(method, pathWithQuery, { body, token });
    }
    if (!data.success) throw new TuyaError(explain(data), data.code, data);
    return data.result;
  }

  return {
    endpoint,
    request,
    ping: () => getToken(),

    // All devices of the Tuya app account(s) linked to the cloud project.
    async listDevices() {
      const all = [];
      let lastRowKey;
      for (let page = 0; page < 20; page++) {
        const result = await request('GET', '/v1.0/iot-01/associated-users/devices', {
          query: { size: 50, last_row_key: lastRowKey },
        });
        all.push(...(result?.devices || []));
        if (!result?.has_more || !result.last_row_key) break;
        lastRowKey = result.last_row_key;
      }
      return all;
    },

    // Device details incl. `online` and `status: [{code, value}]`.
    getDevice: (id) => request('GET', `/v1.0/devices/${encodeURIComponent(id)}`),

    // { category, functions: [{code, type, values}], status: [...] }
    getSpecification: (id) => request('GET', `/v1.0/iot-03/devices/${encodeURIComponent(id)}/specification`),

    getStatus: (id) => request('GET', `/v1.0/iot-03/devices/${encodeURIComponent(id)}/status`),

    sendCommands: (id, commands) =>
      request('POST', `/v1.0/iot-03/devices/${encodeURIComponent(id)}/commands`, { body: { commands } }),
  };
}

// Exposed for tests.
export function _clearTokenCache() {
  tokenCache.clear();
}
