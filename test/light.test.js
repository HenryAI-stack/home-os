import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildProfile,
  googleCommandToTuya,
  googleTraits,
  kelvinToTuya,
  rgbIntToHsv,
  toGoogleState,
  tuyaToKelvin,
} from '../src/light.js';
import { captureCommands } from '../src/scenes.js';
import { makeLamp } from './mock-tuya.js';

const env = { COLOR_TEMP_MIN_K: '2700', COLOR_TEMP_MAX_K: '6500' };
const lamp = makeLamp();
const profile = buildProfile(lamp.spec, lamp.status);

test('detects an RGB + tunable white light', () => {
  assert.equal(profile.kind, 'light');
  assert.equal(profile.switchCode, 'switch_led');
  assert.deepEqual(profile.bright, { code: 'bright_value_v2', min: 10, max: 1000 });
  assert.deepEqual(profile.temp, { code: 'temp_value_v2', min: 0, max: 1000 });
  assert.deepEqual(profile.colour, { code: 'colour_data_v2', format: 'json', hMax: 360, sMax: 1000, vMax: 1000 });
  assert.deepEqual(profile.modes, ['white', 'colour', 'scene', 'music']);
});

test('Google SYNC traits', () => {
  const g = googleTraits(profile, env);
  assert.equal(g.type, 'action.devices.types.LIGHT');
  assert.deepEqual(g.traits, [
    'action.devices.traits.OnOff',
    'action.devices.traits.Brightness',
    'action.devices.traits.ColorSetting',
  ]);
  assert.deepEqual(g.attributes, { colorModel: 'hsv', colorTemperatureRange: { temperatureMinK: 2700, temperatureMaxK: 6500 } });
});

test('falls back to status codes and v1 ranges without a spec', () => {
  const p = buildProfile(null, [
    { code: 'switch_led', value: true },
    { code: 'bright_value', value: 255 },
    { code: 'colour_data', value: '{"h":120,"s":255,"v":255}' },
  ]);
  assert.equal(p.kind, 'light');
  assert.deepEqual(p.bright, { code: 'bright_value', min: 25, max: 255 });
  assert.equal(p.colour.sMax, 255);
});

test('plain smart plug becomes a SWITCH', () => {
  const p = buildProfile({ functions: [{ code: 'switch_1', type: 'Boolean', values: '{}' }] });
  assert.equal(p.kind, 'switch');
  assert.equal(googleTraits(p, env).type, 'action.devices.types.SWITCH');
});

test('kelvin <-> tuya temperature', () => {
  assert.equal(kelvinToTuya(2700, profile.temp, env), 0);
  assert.equal(kelvinToTuya(6500, profile.temp, env), 1000);
  assert.equal(kelvinToTuya(9000, profile.temp, env), 1000);
  assert.equal(tuyaToKelvin(500, profile.temp, env), 4600);
});

test('rgb int -> hsv', () => {
  assert.deepEqual(rgbIntToHsv(0xff0000), { hue: 0, saturation: 1, value: 1 });
  assert.equal(rgbIntToHsv(0x00ff00).hue, 120);
});

test('QUERY state in white mode', () => {
  const s = toGoogleState(profile, [
    { code: 'switch_led', value: true },
    { code: 'work_mode', value: 'white' },
    { code: 'bright_value_v2', value: 505 },
    { code: 'temp_value_v2', value: 1000 },
  ], true, env);
  assert.deepEqual(s, { online: true, on: true, brightness: 50, color: { temperatureK: 6500 } });
});

test('QUERY state in colour mode', () => {
  const s = toGoogleState(profile, [
    { code: 'switch_led', value: true },
    { code: 'work_mode', value: 'colour' },
    { code: 'colour_data_v2', value: '{"h":240,"s":500,"v":250}' },
  ], true, env);
  assert.deepEqual(s, { online: true, on: true, brightness: 25, color: { spectrumHsv: { hue: 240, saturation: 0.5, value: 0.25 } } });
});

test('EXECUTE OnOff', () => {
  const r = googleCommandToTuya(profile, 'action.devices.commands.OnOff', { on: false }, lamp.status, env);
  assert.deepEqual(r.commands, [{ code: 'switch_led', value: false }]);
});

test('EXECUTE brightness in white mode uses bright_value_v2', () => {
  const r = googleCommandToTuya(profile, 'action.devices.commands.BrightnessAbsolute', { brightness: 50 }, lamp.status, env);
  assert.deepEqual(r.commands, [{ code: 'switch_led', value: true }, { code: 'bright_value_v2', value: 505 }]);
  assert.equal(r.states.brightness, 50);
});

test('EXECUTE brightness in colour mode keeps hue', () => {
  const status = [{ code: 'work_mode', value: 'colour' }, { code: 'colour_data_v2', value: '{"h":200,"s":1000,"v":1000}' }];
  const r = googleCommandToTuya(profile, 'action.devices.commands.BrightnessAbsolute', { brightness: 20 }, status, env);
  assert.deepEqual(JSON.parse(r.commands[1].value), { h: 200, s: 1000, v: 200 });
});

test('EXECUTE brightness 0 turns the light off', () => {
  const r = googleCommandToTuya(profile, 'action.devices.commands.BrightnessAbsolute', { brightness: 0 }, lamp.status, env);
  assert.deepEqual(r.commands, [{ code: 'switch_led', value: false }]);
});

test('EXECUTE colour (HSV) switches to colour mode and keeps brightness', () => {
  const status = [{ code: 'switch_led', value: true }, { code: 'work_mode', value: 'white' }, { code: 'bright_value_v2', value: 505 }];
  const r = googleCommandToTuya(
    profile,
    'action.devices.commands.ColorAbsolute',
    { color: { name: 'magenta', spectrumHSV: { hue: 300, saturation: 1, value: 1 } } },
    status,
    env
  );
  assert.deepEqual(r.commands.slice(0, 2), [{ code: 'switch_led', value: true }, { code: 'work_mode', value: 'colour' }]);
  assert.deepEqual(JSON.parse(r.commands[2].value), { h: 300, s: 1000, v: 500 });
});

test('EXECUTE colour (RGB) is converted', () => {
  const r = googleCommandToTuya(profile, 'action.devices.commands.ColorAbsolute', { color: { spectrumRGB: 0x0000ff } }, lamp.status, env);
  assert.equal(JSON.parse(r.commands[2].value).h, 240);
});

test('EXECUTE colour temperature switches to white mode', () => {
  const r = googleCommandToTuya(profile, 'action.devices.commands.ColorAbsolute', { color: { temperature: 2700 } }, lamp.status, env);
  assert.deepEqual(r.commands, [
    { code: 'switch_led', value: true },
    { code: 'work_mode', value: 'white' },
    { code: 'temp_value_v2', value: 0 },
  ]);
});

test('unsupported commands are reported', () => {
  assert.throws(
    () => googleCommandToTuya(profile, 'action.devices.commands.SetFanSpeed', {}, lamp.status, env),
    (e) => e.googleErrorCode === 'functionNotSupported'
  );
});

test('scene capture keeps effect DPs and skips timers', () => {
  const status = [
    { code: 'switch_led', value: true },
    { code: 'work_mode', value: 'scene' },
    { code: 'bright_value_v2', value: 1000 },
    { code: 'scene_data_v2', value: '{"scene_num":3}' },
    { code: 'dreamlight_scene_mode', value: 'AQID' },
    { code: 'countdown_1', value: 0 },
  ];
  assert.deepEqual(captureCommands(profile, status), [
    { code: 'switch_led', value: true },
    { code: 'work_mode', value: 'scene' },
    { code: 'scene_data_v2', value: '{"scene_num":3}' },
    { code: 'dreamlight_scene_mode', value: 'AQID' },
  ]);
});
