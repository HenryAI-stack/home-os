// LSC Aurora lamp: three zones (Aurora / Ambient / White) exposed as separate Google devices.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import worker from '../src/index.js';
import { buildProfile, encodeColour, googleCommandToTuya, googleTraits, parseColour, toGoogleState } from '../src/light.js';
import { captureCommands } from '../src/scenes.js';
import { _clearTokenCache } from '../src/tuya.js';
import { CLIENT_ID, CLIENT_SECRET, createKV, createMockTuya, makeAuroraLamp } from './mock-tuya.js';

const env0 = { COLOR_TEMP_MIN_K: '2700', COLOR_TEMP_MAX_K: '6500' };

test('hex colour format round trip (as sent by the Tuya app)', () => {
  assert.deepEqual(parseColour('00D203E803E8'), { h: 210, s: 1000, v: 1000, format: 'hex12' });
  assert.deepEqual(parseColour('000003e803e8'), { h: 0, s: 1000, v: 1000, format: 'hex12' });
  assert.equal(encodeColour({ h: 210, s: 1000, v: 1000 }, 'hex12'), '00D203E803E8');
  assert.equal(encodeColour({ h: 0, s: 255, v: 255 }, 'hex14'), 'FF00000000FFFF');
  assert.deepEqual(parseColour('ff00000000ffff'), { h: 0, s: 255, v: 255, format: 'hex14' });
  assert.deepEqual(parseColour({ h: 1, s: 2, v: 3 }), { h: 1, s: 2, v: 3, format: 'json' });
});

const lamp = makeAuroraLamp();
const profile = buildProfile(lamp.spec, lamp.status);
const zone = (k) => profile.zones.find((z) => z.zone === k);

test('detects three zones; main device is master power only', () => {
  assert.deepEqual(profile.zones.map((z) => z.zone), ['aurora', 'ambient', 'white']);
  assert.equal(profile.bright, null);
  assert.equal(profile.colour, null);
  assert.deepEqual(googleTraits(profile, env0).traits, ['action.devices.traits.OnOff']);
  assert.deepEqual(googleTraits(zone('aurora'), env0).traits, ['action.devices.traits.OnOff', 'action.devices.traits.Brightness']);
  assert.deepEqual(googleTraits(zone('ambient'), env0).attributes, { colorModel: 'hsv' });
  assert.deepEqual(googleTraits(zone('white'), env0).attributes, { colorTemperatureRange: { temperatureMinK: 2700, temperatureMaxK: 6500 } });
  assert.equal(zone('ambient').colour.format, 'hex12');
  assert.equal(zone('ambient').colour.sMax, 1000);
});

test('zones are found even if the spec lists only standard functions', () => {
  const std = { functions: lamp.spec.functions.filter((f) => !/light|mode_switch|up_/.test(f.code)) };
  const p = buildProfile(std, lamp.status);
  assert.deepEqual(p.zones.map((z) => z.zone), ['aurora', 'ambient', 'white']);
});

test('Ambient: "set to blue" produces exactly what the Tuya app sends', () => {
  const r = googleCommandToTuya(zone('ambient'), 'action.devices.commands.ColorAbsolute', { color: { spectrumHSV: { hue: 210, saturation: 1, value: 1 } } }, lamp.status, env0);
  assert.deepEqual(r.commands, [
    { code: 'switch_led', value: true },
    { code: 'mid_light', value: true },
    { code: 'mode_switch', value: 'colour' },
    { code: 'colour_data', value: '00D203E803E8' },
  ]);
});

test('White: off only switches the white zone', () => {
  const r = googleCommandToTuya(zone('white'), 'action.devices.commands.OnOff', { on: false }, lamp.status, env0);
  assert.deepEqual(r.commands, [{ code: 'down_light', value: false }]);
});

test('White: warm white sets temp_value without touching work_mode', () => {
  const r = googleCommandToTuya(zone('white'), 'action.devices.commands.ColorAbsolute', { color: { temperature: 2700 } }, lamp.status, env0);
  assert.deepEqual(r.commands, [{ code: 'switch_led', value: true }, { code: 'down_light', value: true }, { code: 'temp_value', value: 0 }]);
});

test('Aurora: brightness uses up_bright', () => {
  const r = googleCommandToTuya(zone('aurora'), 'action.devices.commands.BrightnessAbsolute', { brightness: 50 }, lamp.status, env0);
  assert.deepEqual(r.commands.at(-1), { code: 'up_bright', value: 505 });
});

test('zone state respects the master switch', () => {
  const off = lamp.status.map((s) => (s.code === 'switch_led' ? { ...s, value: false } : s));
  assert.equal(toGoogleState(zone('ambient'), lamp.status, true, env0).on, true);
  assert.equal(toGoogleState(zone('ambient'), off, true, env0).on, false);
  assert.deepEqual(toGoogleState(zone('ambient'), lamp.status, true, env0).color, { spectrumHsv: { hue: 0, saturation: 1, value: 1 } });
});

test('scene capture takes the full look of all zones', () => {
  const codes = captureCommands(profile, lamp.status).map((c) => c.code);
  assert.deepEqual(codes.slice(0, 4), ['switch_led', 'up_light', 'mid_light', 'down_light']);
  assert.ok(codes.includes('up_light_mode') && codes.includes('colour_data') && codes.includes('up_bright'));
  assert.ok(!codes.includes('countdown') && !codes.includes('local_music') && !codes.includes('countdown_time'));
});

// ---- end to end through the Worker ----
let mock;
let env;
beforeEach(() => {
  _clearTokenCache();
  mock = createMockTuya([makeAuroraLamp()]);
  globalThis.fetch = mock.fetchImpl;
  env = { ...env0, TUYA_CLIENT_ID: CLIENT_ID, TUYA_CLIENT_SECRET: CLIENT_SECRET, OAUTH_CLIENT_SECRET: 's3cret', ADMIN_PASSWORD: 'pw', STORE: createKV() };
});

async function token() {
  const { issueToken } = await import('../src/oauth.js');
  return issueToken(env, { typ: 'access', exp: Math.floor(Date.now() / 1000) + 600 });
}
const fulfil = async (inputs) =>
  (
    await worker.fetch(
      new Request('https://h.example/smarthome', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + (await token()), 'content-type': 'application/json' },
        body: JSON.stringify({ requestId: 'r', inputs }),
      }),
      env
    )
  ).json();

test('SYNC lists master + 3 zone devices; EXECUTE on a zone reaches the lamp', async () => {
  const sync = await fulfil([{ intent: 'action.devices.SYNC' }]);
  assert.deepEqual(
    sync.payload.devices.map((d) => [d.id, d.name.name]),
    [
      ['bfce_aurora_dp', 'Tischlampe'],
      ['bfce_aurora_dp#aurora', 'Tischlampe Aurora'],
      ['bfce_aurora_dp#ambient', 'Tischlampe Ambient'],
      ['bfce_aurora_dp#white', 'Tischlampe White'],
    ]
  );

  const exec = await fulfil([
    {
      intent: 'action.devices.EXECUTE',
      payload: { commands: [{ devices: [{ id: 'bfce_aurora_dp#ambient' }], execution: [{ command: 'action.devices.commands.ColorAbsolute', params: { color: { spectrumRGB: 0x0000ff } } }] }] },
    },
  ]);
  assert.equal(exec.payload.commands[0].status, 'SUCCESS');
  const l = mock.devices.get('bfce_aurora_dp');
  assert.equal(parseColour(l.status.find((s) => s.code === 'colour_data').value).h, 240);
  assert.equal(mock.calls.filter((c) => c.path.endsWith('/commands')).at(-1).path, '/v1.0/iot-03/devices/bfce_aurora_dp/commands');

  const q = await fulfil([{ intent: 'action.devices.QUERY', payload: { devices: [{ id: 'bfce_aurora_dp#white' }, { id: 'bfce_aurora_dp#nope' }] } }]);
  assert.equal(q.payload.devices['bfce_aurora_dp#white'].status, 'SUCCESS');
  assert.equal(q.payload.devices['bfce_aurora_dp#white'].color.temperatureK, 4300);
  assert.equal(q.payload.devices['bfce_aurora_dp#nope'].errorCode, 'deviceNotFound');
});
