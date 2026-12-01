// Pure mapping between Tuya data points (DPs) and Google Home traits.
// No I/O here, so everything is unit-testable.

import { clamp } from './util.js';

const SWITCH_CODES = ['switch_led', 'switch_led_1', 'switch', 'switch_1'];
const MODE_CODES = ['work_mode', 'work_mode_1'];
const BRIGHT_CODES = ['bright_value_v2', 'bright_value', 'bright_value_1'];
const TEMP_CODES = ['temp_value_v2', 'temp_value', 'temp_value_1'];
const COLOUR_CODES = ['colour_data_v2', 'colour_data', 'colour_data_1'];

// Multi-zone lamps (e.g. LSC Smart Aurora Desk Lamp in "DP Instruction" mode):
// each zone has its own switch and becomes its own Google device.
const ZONE_DEFS = [
  { key: 'aurora', label: 'Aurora', switch: 'up_light', bright: 'up_bright' },
  { key: 'ambient', label: 'Ambient', switch: 'mid_light', colour: true, colourModeSwitch: { code: 'mode_switch', value: 'colour' } },
  { key: 'white', label: 'White', switch: 'down_light', white: true },
];

// Fallback ranges if the cloud spec does not provide them.
const RANGE_DEFAULTS = {
  bright_value_v2: { min: 10, max: 1000 },
  bright_value: { min: 25, max: 255 },
  bright_value_1: { min: 25, max: 255 },
  temp_value_v2: { min: 0, max: 1000 },
  temp_value: { min: 0, max: 255 },
  temp_value_1: { min: 0, max: 255 },
  up_bright: { min: 10, max: 1000 },
};

export function parseJsonish(v) {
  if (v === null || v === undefined || v === '') return {};
  if (typeof v === 'object') return v;
  try {
    return JSON.parse(v);
  } catch {
    return {};
  }
}

export function statusMap(statusList) {
  const m = new Map();
  for (const s of statusList || []) m.set(s.code, s.value);
  return m;
}

function hsvToRgb(h, s, v) {
  const f = (n) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5), f(3), f(1)].map((x) => Math.round(x * 255));
}

/**
 * Tuya colour values come in three shapes:
 *  - JSON  {"h":0-360,"s":..,"v":..}          (standard instruction mode)
 *  - hex12 "hhhhssssvvvv"  e.g. 00D203E803E8   (DP mode, h 0-360, s/v 0-1000)
 *  - hex14 "rrggbb0hhhssvv"                    (old v1 DP format, s/v 0-255)
 */
export function parseColour(value) {
  if (value && typeof value === 'object') return { h: Number(value.h), s: Number(value.s), v: Number(value.v), format: 'json' };
  const str = typeof value === 'string' ? value.trim() : '';
  if (/^[0-9a-f]{12}$/i.test(str)) {
    return { h: parseInt(str.slice(0, 4), 16), s: parseInt(str.slice(4, 8), 16), v: parseInt(str.slice(8, 12), 16), format: 'hex12' };
  }
  if (/^[0-9a-f]{14}$/i.test(str)) {
    return { h: parseInt(str.slice(6, 10), 16), s: parseInt(str.slice(10, 12), 16), v: parseInt(str.slice(12, 14), 16), format: 'hex14' };
  }
  const j = parseJsonish(str);
  if (j && j.h !== undefined) return { h: Number(j.h), s: Number(j.s), v: Number(j.v), format: 'json' };
  return null;
}

export function encodeColour({ h, s, v }, format) {
  h = Math.round(h);
  s = Math.round(s);
  v = Math.round(v);
  const hex = (n, w) => n.toString(16).toUpperCase().padStart(w, '0');
  if (format === 'hex12') return hex(h, 4) + hex(s, 4) + hex(v, 4);
  if (format === 'hex14') {
    const [r, g, b] = hsvToRgb(h, s / 255, v / 255);
    return hex(r, 2) + hex(g, 2) + hex(b, 2) + hex(h, 4) + hex(s, 2) + hex(v, 2);
  }
  return JSON.stringify({ h, s, v });
}

/**
 * Build a capability profile from a Tuya specification.
 * spec = { category, functions: [{code, type, values}], status: [...] }
 * Falls back to status codes + default ranges if functions are missing.
 */
export function buildProfile(spec, statusList = []) {
  const fns = new Map();
  for (const f of spec?.functions || []) fns.set(f.code, { ...f, values: parseJsonish(f.values) });
  const sm = statusMap(statusList);
  // In DP mode some DPs only appear in the status list; treat them as writable too.
  const writable = new Map(fns);
  for (const code of sm.keys()) if (!writable.has(code)) writable.set(code, { code, values: {} });
  const pick = (list) => list.find((c) => writable.has(c)) || null;

  const switchCode = pick(SWITCH_CODES);
  const modeCode = pick(MODE_CODES);
  const brightCode = pick(BRIGHT_CODES);
  const tempCode = pick(TEMP_CODES);
  const colourCode = pick(COLOUR_CODES);

  const range = (code) => {
    const v = writable.get(code)?.values || {};
    let d = RANGE_DEFAULTS[code] || { min: 0, max: 1000 };
    const cur = Number(sm.get(code));
    if (Number.isFinite(cur) && cur > d.max) d = { min: d.min > 25 ? d.min : 10, max: 1000 }; // value proves a 0-1000 range
    const min = Number.isFinite(Number(v.min)) ? Number(v.min) : d.min;
    const max = Number.isFinite(Number(v.max)) && Number(v.max) > min ? Number(v.max) : d.max;
    return { code, min, max };
  };

  let colour = null;
  if (colourCode) {
    const f = writable.get(colourCode);
    const v = f?.values || {};
    const current = parseColour(sm.get(colourCode));
    const format = current?.format || (f?.type === 'Json' || colourCode.endsWith('_v2') ? 'json' : 'hex12');
    const big = format === 'hex12' || colourCode.endsWith('_v2');
    colour = {
      code: colourCode,
      format,
      hMax: Number(v.h?.max) || 360,
      sMax: Number(v.s?.max) || (big ? 1000 : 255),
      vMax: Number(v.v?.max) || (big ? 1000 : 255),
    };
  }

  const modes = modeCode ? writable.get(modeCode)?.values?.range || [] : [];
  const bright = brightCode ? range(brightCode) : null;
  const temp = tempCode ? range(tempCode) : null;

  // Zones
  const zones = [];
  for (const z of ZONE_DEFS) {
    if (!writable.has(z.switch)) continue;
    const zp = {
      kind: 'light',
      zone: z.key,
      label: z.label,
      switchCode: z.switch,
      masterSwitch: switchCode,
      modeCode: null,
      modes: [],
      bright: null,
      temp: null,
      colour: null,
      colourModeSwitch: null,
    };
    if (z.bright && writable.has(z.bright)) zp.bright = range(z.bright);
    if (z.white) {
      zp.bright = bright;
      zp.temp = temp;
    }
    if (z.colour && colour) {
      zp.colour = colour;
      if (z.colourModeSwitch && writable.has(z.colourModeSwitch.code)) zp.colourModeSwitch = z.colourModeSwitch;
    }
    zones.push(zp);
  }

  const isLight = Boolean(bright || colour || temp || zones.length || (switchCode && switchCode.startsWith('switch_led')));
  const kind = isLight ? 'light' : switchCode ? 'switch' : null;

  return {
    category: spec?.category || null,
    kind,
    switchCode,
    modeCode,
    modes,
    // With zones, the main device is just the master power switch.
    bright: zones.length ? null : bright,
    temp: zones.length ? null : temp,
    colour: zones.length ? null : colour,
    zones,
    writableCodes: [...writable.keys()],
  };
}

export function kelvinRange(env = {}) {
  const minK = Number(env.COLOR_TEMP_MIN_K) || 2700;
  const maxK = Number(env.COLOR_TEMP_MAX_K) || 6500;
  return { minK, maxK: maxK > minK ? maxK : minK + 1 };
}

export const pctToRange = (pct, { min, max }) => Math.round(min + ((max - min) * clamp(pct, 0, 100)) / 100);
export const rangeToPct = (val, { min, max }) => clamp(Math.round(((Number(val) - min) / (max - min)) * 100), 0, 100);

// Tuya temp_value: min = warmest, max = coldest.
export function kelvinToTuya(k, temp, env) {
  const { minK, maxK } = kelvinRange(env);
  const ratio = (clamp(Number(k), minK, maxK) - minK) / (maxK - minK);
  return Math.round(temp.min + ratio * (temp.max - temp.min));
}

export function tuyaToKelvin(val, temp, env) {
  const { minK, maxK } = kelvinRange(env);
  const ratio = clamp((Number(val) - temp.min) / (temp.max - temp.min), 0, 1);
  return Math.round((minK + ratio * (maxK - minK)) / 10) * 10;
}

export function rgbIntToHsv(rgb) {
  const r = ((rgb >> 16) & 255) / 255;
  const g = ((rgb >> 8) & 255) / 255;
  const b = (rgb & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { hue: Math.round(h), saturation: max ? d / max : 0, value: max };
}

/** Google SYNC entry (without id/name) for a device profile. */
export function googleTraits(profile, env) {
  if (profile.kind === 'switch') {
    return { type: 'action.devices.types.SWITCH', traits: ['action.devices.traits.OnOff'], attributes: {} };
  }
  const traits = [];
  const attributes = {};
  if (profile.switchCode) traits.push('action.devices.traits.OnOff');
  if (profile.bright || profile.colour) traits.push('action.devices.traits.Brightness');
  if (profile.colour || profile.temp) {
    traits.push('action.devices.traits.ColorSetting');
    if (profile.colour) attributes.colorModel = 'hsv';
    if (profile.temp) {
      const { minK, maxK } = kelvinRange(env);
      attributes.colorTemperatureRange = { temperatureMinK: minK, temperatureMaxK: maxK };
    }
  }
  return { type: 'action.devices.types.LIGHT', traits, attributes };
}

function currentMode(profile, sm) {
  const m = profile.modeCode ? sm.get(profile.modeCode) : null;
  if (m) return m;
  if (profile.colour && !profile.temp && !profile.bright) return 'colour';
  return 'white';
}

function hsvState(profile, c) {
  return {
    spectrumHsv: {
      hue: Number(c.h),
      saturation: clamp(Number(c.s) / profile.colour.sMax, 0, 1),
      value: clamp(Number(c.v) / profile.colour.vMax, 0, 1),
    },
  };
}

/** Google QUERY state from Tuya status. */
export function toGoogleState(profile, statusList, online, env) {
  const sm = statusMap(statusList);
  const state = { online: Boolean(online) };
  if (profile.switchCode) {
    const master = profile.masterSwitch ? sm.get(profile.masterSwitch) !== false : true;
    state.on = Boolean(sm.get(profile.switchCode)) && master;
  }
  if (profile.kind !== 'light') return state;

  const mode = currentMode(profile, sm);
  const c = profile.colour ? parseColour(sm.get(profile.colour.code)) : null;
  const colourPct = c ? clamp(Math.round((c.v / profile.colour.vMax) * 100), 1, 100) : null;

  if (mode === 'colour' && c) state.brightness = colourPct;
  else if (profile.bright && sm.has(profile.bright.code)) state.brightness = clamp(rangeToPct(sm.get(profile.bright.code), profile.bright), 1, 100);
  else if (c) state.brightness = colourPct;

  if (profile.colour || profile.temp) {
    if (mode !== 'white' && c) state.color = hsvState(profile, c);
    else if (profile.temp && sm.has(profile.temp.code)) state.color = { temperatureK: tuyaToKelvin(sm.get(profile.temp.code), profile.temp, env) };
    else if (c) state.color = hsvState(profile, c);
  }
  return state;
}

export class UnsupportedCommand extends Error {
  constructor(command) {
    super(`Unsupported command ${command}`);
    this.googleErrorCode = 'functionNotSupported';
  }
}

/**
 * Translate one Google EXECUTE command into Tuya DP commands.
 * Returns { commands: [{code, value}], states: {...partial Google state} }.
 */
export function googleCommandToTuya(profile, command, params = {}, statusList = [], env = {}) {
  const sm = statusMap(statusList);
  const cmds = [];
  const states = {};
  const turnOn = () => {
    if (profile.masterSwitch) cmds.push({ code: profile.masterSwitch, value: true });
    if (profile.switchCode) cmds.push({ code: profile.switchCode, value: true });
    states.on = true;
  };
  const current = toGoogleState(profile, statusList, true, env);
  const curBrightPct = current.brightness ?? 100;

  const colourValue = (hue, satFraction, valFraction) => {
    const col = profile.colour;
    const fmt = parseColour(sm.get(col.code))?.format || col.format || 'json';
    return encodeColour(
      {
        h: clamp(hue, 0, col.hMax),
        s: clamp(satFraction, 0, 1) * col.sMax,
        v: Math.max(1, clamp(valFraction, 0, 1) * col.vMax),
      },
      fmt
    );
  };
  const currentColour = () => parseColour(sm.get(profile.colour.code)) || { h: 0, s: profile.colour.sMax, v: profile.colour.vMax };

  switch (command) {
    case 'action.devices.commands.OnOff': {
      if (!profile.switchCode) throw new UnsupportedCommand(command);
      if (params.on) turnOn();
      else {
        cmds.push({ code: profile.switchCode, value: false });
        states.on = false;
      }
      break;
    }

    case 'action.devices.commands.BrightnessAbsolute':
    case 'action.devices.commands.BrightnessRelative': {
      let pct;
      if (command === 'action.devices.commands.BrightnessAbsolute') pct = Number(params.brightness);
      else if (params.brightnessRelativePercent !== undefined) pct = curBrightPct + Number(params.brightnessRelativePercent);
      else pct = curBrightPct + Number(params.brightnessRelativeWeight || 0) * 10;
      pct = clamp(Math.round(pct), 0, 100);

      if (pct === 0 && profile.switchCode) {
        cmds.push({ code: profile.switchCode, value: false });
        states.on = false;
        states.brightness = 0;
        break;
      }
      turnOn();
      const mode = currentMode(profile, sm);
      if (profile.colour && (mode === 'colour' || !profile.bright)) {
        const cv = currentColour();
        cmds.push({ code: profile.colour.code, value: colourValue(cv.h, cv.s / profile.colour.sMax, pct / 100) });
      } else if (profile.bright) {
        cmds.push({ code: profile.bright.code, value: pctToRange(pct, profile.bright) });
      } else {
        throw new UnsupportedCommand(command);
      }
      states.brightness = pct;
      break;
    }

    case 'action.devices.commands.ColorAbsolute': {
      const color = params.color || {};
      const kelvin = color.temperature ?? color.temperatureK;
      if (kelvin !== undefined) {
        if (!profile.temp) throw new UnsupportedCommand(command);
        turnOn();
        if (profile.modeCode) cmds.push({ code: profile.modeCode, value: 'white' });
        cmds.push({ code: profile.temp.code, value: kelvinToTuya(kelvin, profile.temp, env) });
        states.color = { temperatureK: Number(kelvin) };
        break;
      }
      let hsv = color.spectrumHSV || color.spectrumHsv;
      const rgb = color.spectrumRGB ?? color.spectrumRgb;
      if (!hsv && rgb !== undefined) hsv = rgbIntToHsv(Number(rgb));
      if (!hsv || !profile.colour) throw new UnsupportedCommand(command);
      turnOn();
      if (profile.modeCode) cmds.push({ code: profile.modeCode, value: 'colour' });
      if (profile.colourModeSwitch) cmds.push({ ...profile.colourModeSwitch });
      // Keep the current brightness: Google usually sends value=1 for "set to red".
      const val = curBrightPct / 100;
      cmds.push({ code: profile.colour.code, value: colourValue(Number(hsv.hue), Number(hsv.saturation ?? 1), val) });
      states.color = { spectrumHsv: { hue: Number(hsv.hue), saturation: Number(hsv.saturation ?? 1), value: val } };
      break;
    }

    default:
      throw new UnsupportedCommand(command);
  }
  return { commands: cmds, states };
}
