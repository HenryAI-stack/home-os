// End-to-end: Google account linking + SYNC/QUERY/EXECUTE + admin API against a fake Tuya cloud.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import worker from '../src/index.js';
import { _clearTokenCache, createTuyaClient } from '../src/tuya.js';
import { CLIENT_ID, CLIENT_SECRET, createKV, createMockTuya } from './mock-tuya.js';

const BASE = 'https://home-os.example.workers.dev';
const REDIRECT = 'https://oauth-redirect.googleusercontent.com/r/my-home-project';
let mock;
let env;

beforeEach(() => {
  _clearTokenCache();
  mock = createMockTuya();
  globalThis.fetch = mock.fetchImpl;
  env = {
    TUYA_ENDPOINT: 'https://openapi.tuyaeu.com',
    TUYA_CLIENT_ID: CLIENT_ID,
    TUYA_CLIENT_SECRET: CLIENT_SECRET,
    OAUTH_CLIENT_ID: 'google-home',
    OAUTH_CLIENT_SECRET: 'super-secret-client-secret',
    ADMIN_PASSWORD: 'correct horse battery',
    GOOGLE_PROJECT_ID: 'my-home-project',
    COLOR_TEMP_MIN_K: '2700',
    COLOR_TEMP_MAX_K: '6500',
    STORE: createKV(),
  };
});

const call = (path, init) => worker.fetch(new Request(BASE + path, init), env);

async function linkAccount() {
  const q = new URLSearchParams({ client_id: 'google-home', redirect_uri: REDIRECT, state: 'xyz', response_type: 'code' });
  const page = await call('/oauth/authorize?' + q);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Link home-os with Google Home/);

  const form = new FormData();
  for (const [k, v] of q) form.set(k, v);
  form.set('password', env.ADMIN_PASSWORD);
  const res = await call('/oauth/authorize', { method: 'POST', body: form });
  assert.equal(res.status, 302);
  const loc = new URL(res.headers.get('location'));
  assert.equal(loc.origin + loc.pathname, REDIRECT);
  assert.equal(loc.searchParams.get('state'), 'xyz');

  const tok = await call('/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: loc.searchParams.get('code'),
      redirect_uri: REDIRECT,
      client_id: 'google-home',
      client_secret: env.OAUTH_CLIENT_SECRET,
    }),
  });
  assert.equal(tok.status, 200);
  return tok.json();
}

const smarthome = (token, inputs) =>
  call('/smarthome', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ requestId: 'req-1', inputs }),
  });

test('Tuya request signature matches reference implementation', async () => {
  // Reference values computed with Python hmac/hashlib (same algorithm as tinytuya).
  const seen = [];
  const fakeFetch = async (url, init) => {
    seen.push(init.headers.sign);
    const isToken = url.includes('/token');
    return new Response(JSON.stringify(isToken ? { success: true, result: { access_token: 'tok123', expire_time: 7200 } } : { success: true, result: true }));
  };
  const realNow = Date.now;
  Date.now = () => 1700000000000;
  try {
    const t = createTuyaClient({ TUYA_CLIENT_ID: 'testclientid', TUYA_CLIENT_SECRET: 'testsecret', TUYA_ENDPOINT: 'https://x.test' }, fakeFetch);
    await t.sendCommands('dev1', [{ code: 'switch_led', value: true }]);
  } finally {
    Date.now = realNow;
  }
  assert.deepEqual(seen, [
    'F40118B314E9CBBE12E6EE8A8E0D57CEC7B633B961992149FC4F21AF0A6FEEAD',
    '8F8A1AC2D5EC9A6EC939E516C205632E009569765E70EDCE25B34B0756C4F332',
  ]);
});

test('account linking rejects wrong password, foreign redirect and bad client secret', async () => {
  const q = new URLSearchParams({ client_id: 'google-home', redirect_uri: 'https://evil.example/r/x', state: 's', response_type: 'code' });
  assert.equal((await call('/oauth/authorize?' + q)).status, 400);

  const form = new FormData();
  form.set('client_id', 'google-home');
  form.set('redirect_uri', REDIRECT);
  form.set('state', 's');
  form.set('response_type', 'code');
  form.set('password', 'nope');
  assert.equal((await call('/oauth/authorize', { method: 'POST', body: form })).status, 401);

  const bad = await call('/oauth/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: 'x', client_id: 'google-home', client_secret: 'wrong' }),
  });
  assert.equal(bad.status, 401);
});

test('refresh token yields a working access token', async () => {
  const { refresh_token } = await linkAccount();
  const res = await call('/oauth/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token, client_id: 'google-home', client_secret: env.OAUTH_CLIENT_SECRET }),
  });
  const body = await res.json();
  assert.equal(body.token_type, 'Bearer');
  assert.equal(body.expires_in, 3600);
  assert.equal((await smarthome(body.access_token, [{ intent: 'action.devices.SYNC' }])).status, 200);
});

test('fulfillment rejects missing or forged tokens', async () => {
  assert.equal((await smarthome('garbage', [{ intent: 'action.devices.SYNC' }])).status, 401);
  const { refresh_token } = await linkAccount();
  assert.equal((await smarthome(refresh_token, [{ intent: 'action.devices.SYNC' }])).status, 401);
});

test('SYNC → QUERY → EXECUTE round trip', async () => {
  const { access_token } = await linkAccount();

  const sync = await (await smarthome(access_token, [{ intent: 'action.devices.SYNC' }])).json();
  assert.equal(sync.requestId, 'req-1');
  assert.equal(sync.payload.agentUserId, 'home-os-owner');
  assert.equal(sync.payload.devices.length, 1);
  const dev = sync.payload.devices[0];
  assert.equal(dev.id, 'bf_aurora_1');
  assert.equal(dev.type, 'action.devices.types.LIGHT');
  assert.equal(dev.name.name, 'Desk lamp');
  assert.ok(dev.traits.includes('action.devices.traits.ColorSetting'));

  const exec = await (
    await smarthome(access_token, [
      {
        intent: 'action.devices.EXECUTE',
        payload: {
          commands: [
            {
              devices: [{ id: 'bf_aurora_1' }],
              execution: [
                { command: 'action.devices.commands.OnOff', params: { on: true } },
                { command: 'action.devices.commands.ColorAbsolute', params: { color: { spectrumHSV: { hue: 120, saturation: 1, value: 1 } } } },
              ],
            },
          ],
        },
      },
    ])
  ).json();
  assert.equal(exec.payload.commands[0].status, 'SUCCESS');
  assert.equal(exec.payload.commands[0].states.on, true);

  const sent = mock.calls.filter((c) => c.path.endsWith('/commands'));
  assert.equal(sent.length, 1, 'one merged Tuya command call');
  assert.deepEqual(sent[0].body.commands.map((c) => c.code), ['switch_led', 'work_mode', 'colour_data_v2']);

  const query = await (await smarthome(access_token, [{ intent: 'action.devices.QUERY', payload: { devices: [{ id: 'bf_aurora_1' }] } }])).json();
  const st = query.payload.devices.bf_aurora_1;
  assert.equal(st.status, 'SUCCESS');
  assert.equal(st.on, true);
  assert.equal(st.color.spectrumHsv.hue, 120);
});

test('offline device returns deviceOffline', async () => {
  mock.devices.get('bf_aurora_1').online = false;
  const { access_token } = await linkAccount();
  const exec = await (
    await smarthome(access_token, [
      {
        intent: 'action.devices.EXECUTE',
        payload: { commands: [{ devices: [{ id: 'bf_aurora_1' }], execution: [{ command: 'action.devices.commands.OnOff', params: { on: true } }] }] },
      },
    ])
  ).json();
  assert.deepEqual(exec.payload.commands[0], { ids: ['bf_aurora_1'], status: 'ERROR', errorCode: 'deviceOffline' });
});

const adminHeaders = (pw = env.ADMIN_PASSWORD) => ({
  authorization: 'Basic ' + btoa('admin:' + pw),
  'x-home-os': '1',
  'content-type': 'application/json',
});

test('admin requires password and the API header', async () => {
  assert.equal((await call('/admin')).status, 401);
  assert.equal((await call('/admin', { headers: adminHeaders('wrong') })).status, 401);
  const page = await call('/admin', { headers: adminHeaders() });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Scenes for Google/);
  const noHeader = await call('/admin/api/overview', { headers: { authorization: adminHeaders().authorization } });
  assert.equal(noHeader.status, 403);
});

test('admin overview, capture scene, SYNC lists it, Google activates it', async () => {
  const ov = await (await call('/admin/api/overview', { headers: adminHeaders() })).json();
  assert.equal(ov.tuyaError, null);
  assert.equal(ov.devices[0].exposed, true);
  assert.equal(ov.config.google.fulfillmentUrl, BASE + '/smarthome');

  // Pretend the user picked the Aurora effect in the Tuya app.
  const lamp = mock.devices.get('bf_aurora_1');
  lamp.status.find((s) => s.code === 'switch_led').value = true;
  lamp.status.find((s) => s.code === 'work_mode').value = 'scene';
  lamp.status.find((s) => s.code === 'dreamlight_scene_mode').value = 'AURORA==';

  const cap = await (await call('/admin/api/devices/bf_aurora_1/capture', { headers: adminHeaders() })).json();
  assert.deepEqual(cap.commands.map((c) => c.code), ['switch_led', 'work_mode', 'scene_data_v2', 'dreamlight_scene_mode']);

  const saved = await (
    await call('/admin/api/scenes', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ name: 'Aurora', deviceId: 'bf_aurora_1', commands: cap.commands }),
    })
  ).json();
  assert.equal(saved.scene.name, 'Aurora');

  // User switches the lamp to plain white …
  lamp.status.find((s) => s.code === 'work_mode').value = 'white';
  lamp.status.find((s) => s.code === 'dreamlight_scene_mode').value = 'OTHER==';

  const { access_token } = await linkAccount();
  const sync = await (await smarthome(access_token, [{ intent: 'action.devices.SYNC' }])).json();
  const scene = sync.payload.devices.find((d) => d.type === 'action.devices.types.SCENE');
  assert.equal(scene.name.name, 'Aurora');

  // … and says "Hey Google, activate Aurora".
  const exec = await (
    await smarthome(access_token, [
      {
        intent: 'action.devices.EXECUTE',
        payload: { commands: [{ devices: [{ id: scene.id }], execution: [{ command: 'action.devices.commands.ActivateScene', params: { deactivate: false } }] }] },
      },
    ])
  ).json();
  assert.equal(exec.payload.commands[0].status, 'SUCCESS');
  assert.equal(lamp.status.find((s) => s.code === 'work_mode').value, 'scene');
  assert.equal(lamp.status.find((s) => s.code === 'dreamlight_scene_mode').value, 'AURORA==');
});

test('admin control endpoint drives the lamp', async () => {
  const res = await call('/admin/api/devices/bf_aurora_1/control', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ on: true, kelvin: 6500 }),
  });
  assert.equal(res.status, 200);
  const lamp = mock.devices.get('bf_aurora_1');
  assert.equal(lamp.status.find((s) => s.code === 'switch_led').value, true);
  assert.equal(lamp.status.find((s) => s.code === 'temp_value_v2').value, 1000);
});

test('Tuya errors surface with a helpful hint', async () => {
  env.TUYA_CLIENT_SECRET = 'wrong-secret';
  const ov = await (await call('/admin/api/overview', { headers: adminHeaders() })).json();
  assert.match(ov.tuyaError, /1004/);
  assert.match(ov.tuyaError, /TUYA_CLIENT_SECRET/);
});

test('diagnostics returns spec + status but never the local key', async () => {
  const res = await call('/admin/api/devices/bf_aurora_1/diagnostics', { headers: adminHeaders() });
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.doesNotMatch(text, /SECRET_LOCAL_KEY|local_key/);
  const d = JSON.parse(text);
  assert.equal(d.device.product_name, 'Smart Aurora Desk Lamp');
  assert.ok(d.functions.some((f) => f.code === 'colour_data_v2' && f.type === 'Json'));
  assert.ok(d.status.length > 0);
});
