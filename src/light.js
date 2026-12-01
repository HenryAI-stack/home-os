// Pure mapping between Tuya data points (DPs) and Google Home traits.
// No I/O here, so everything is unit-testable.

import { clamp } from './util.js';

const SWITCH_CODES = ['switch_led', 'switch_led_1', 'switch', 'switch_1'];
const MODE_CODES = ['work_mode', 'work_mode_1'];
const BRIGHT_CODES = ['bright_value_v2', 'bright_value', 'bright_value_1'];
const TEMP_CODES = ['temp_value_v2', 'temp_value', 'temp_value_1'];
const COLOUR_CODES = ['colour_data_v2', 'colour_data', 'colour_data_1'];

// Fallback ranges if the cloud spec does not provide them.
const RANGE_DEFAULTS = {
  bright_value_v2: { min: 10, max: 1000 },
  bright_value: { min: 25, max: 255 },
  bright_value_1: { min: 25, max: 255 },
  temp_value_v2: { min: 0, max: 1000 },
  temp_value: { min: 0, max: 255 },
  temp_value_1: { min: 0, max: 255 },
};
const COLOUR_DEFAULTS = {
  colour_data_v2: { hMax: 360, sMax: 1000, vMax: 1000 },
  colour_data: { hMax: 360, sMax: 255, vMax: 255 },
  colour_data_1: { hMax: 360, sMax: 255, vMax: 255 },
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

/**
 * Build a capability profile from a Tuya specification.
 * spec = { category, functions: [{code, type, values}], status: [...] }
 * Falls back to status codes + default ranges if functions are missing.
 */
export function buildProfile(spec, statusList = []) {
  const fns = new Map();
  for (const f of spec?.functions || []) fns.set(f.code, { ...f, values: parseJsonish(f.values) });
  const statusCodes = new Set((statusList || []).map((s) => s.code));
  const writable = fns.size ? fns : new Map([...statusCodes].map((c) => [c, { code: c, values: {} }]));
  const pick = (list) => list.find((c) => writable.has(c)) || null;

  const switchCode = pick(SWITCH_CODES);
  const modeCode = pick(MODE_CODES);
  const brightCode = pick(BRIGHT_CODES);
  const tempCode = pick(TEMP_CODES);
  const colourCode = pick(COLOUR_CODES);

  const range = (code) => {
    const v = writable.get(code)?.values || {};
    const d = RANGE_DEFAULTS[code] || { min: 0, max: 1000 };
    const min = Number.isFinite(Number(v.min)) ? Number(v.min) : d.min;
    const max = Number.isFinite(Number(v.max)) && Number(v.max) > min ? Number(v.max) : d.max;
    return { code, min, max };
  };

  let colour = null;
  if (colourCode) {
    const v = writable.get(colourCode)?.values || {};
    const d = COLOUR_DEFAULTS[colourCode] || COLOUR_DEFAULTS.colour_data_v2;
    colour = {
      code: colourCode,
      hMax: Number(v.h?.max) || d.hMax,
      sMax: Number(v.s?.max) || d.sMax,
      vMax: Number(v.v?.max) || d.vMax,
    };
  }

  const modes = modeCode ? writable.get(modeCode)?.values?.range || [] : [];
  const isLight = Boolean(brightCode || colourCode || tempCode || (switchCode && switchCode.startsWith('switch_led')));
  const kind = isLight ? 'light' : switchCode ? 'switch' : null;

  return {
    category: spec?.category || null,
    kind,
    switchCode,
    modeCode,
    modes,
    bright: brightCode ? range(brightCode) : null,
    temp: tempCode ? range(tempCode) : null,
    colour,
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

/** Google QUERY state from Tuya status. */
export function toGoogleState(profile, statusList, online, env) {
  const sm = statusMap(statusList);
  const state = { online: Boolean(online) };
  if (profile.switchCode) state.on = Boolean(sm.get(profile.switchCode));
  if (profile.kind !== 'light') return state;

  const mode = currentMode(profile, sm);
  const colourVal = profile.colour ? parseJsonish(sm.get(profile.colour.code)) : null;

  if (mode === 'colour' && colourVal && colourVal.v !== undefined) {
    state.brightness = clamp(Math.round((Number(colourVal.v) / profile.colour.vMax) * 100), 1, 100);
  } else if (profile.bright && sm.has(profile.bright.code)) {
    state.brightness = clamp(rangeToPct(sm.get(profile.bright.code), profile.bright), 1, 100);
  } else if (colourVal && colourVal.v !== undefined) {
    state.brightness = clamp(Math.round((Number(colourVal.v) / profile.colour.vMax) * 100), 1, 100);
  }

  if (profile.colour || profile.temp) {
    if (mode !== 'white' && colourVal && colourVal.h !== undefined) {
      state.color = {
        spectrumHsv: {
          hue: Number(colourVal.h),
          saturation: clamp(Number(colourVal.s) / profile.colour.sMax, 0, 1),
          value: clamp(Number(colourVal.v) / profile.colour.vMax, 0, 1),
        },
      };
    } else if (profile.temp && sm.has(profile.temp.code)) {
      state.color = { temperatureK: tuyaToKelvin(sm.get(profile.temp.code), profile.temp, env) };
    } else if (colourVal && colourVal.h !== undefined) {
      state.color = {
        spectrumHsv: {
          hue: Number(colourVal.h),
          saturation: clamp(Number(colourVal.s) / profile.colour.sMax, 0, 1),
          value: clamp(Number(colourVal.v) / profile.colour.vMax, 0, 1),
        },
      };
    }
  }
  return state;
}

function colourPayload(profile, hue, sat, valFraction) {
  const c = profile.colour;
  return JSON.stringify({
    h: Math.round(clamp(hue, 0, c.hMax)),
    s: Math.round(clamp(sat, 0, 1) * c.sMax),
    v: Math.max(1, Math.round(clamp(valFraction, 0, 1) * c.vMax)),
  });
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
    if (profile.switchCode) cmds.push({ code: profile.switchCode, value: true });
    states.on = true;
  };
  const current = toGoogleState(profile, statusList, true, env);
  const curBrightPct = current.brightness ?? 100;

  switch (command) {
    case 'action.devices.commands.OnOff': {
      if (!profile.switchCode) throw new UnsupportedCommand(command);
      cmds.push({ code: profile.switchCode, value: Boolean(params.on) });
      states.on = Boolean(params.on);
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
      if (mode === 'colour' && profile.colour) {
        const cv = parseJsonish(sm.get(profile.colour.code));
        cmds.push({
          code: profile.colour.code,
          value: colourPayload(profile, Number(cv.h ?? 0), Number(cv.s ?? profile.colour.sMax) / profile.colour.sMax, pct / 100),
        });
      } else if (profile.bright) {
        cmds.push({ code: profile.bright.code, value: pctToRange(pct, profile.bright) });
      } else if (profile.colour) {
        const cv = parseJsonish(sm.get(profile.colour.code));
        cmds.push({
          code: profile.colour.code,
          value: colourPayload(profile, Number(cv.h ?? 0), Number(cv.s ?? profile.colour.sMax) / profile.colour.sMax, pct / 100),
        });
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
      // Keep the current brightness: Google usually sends value=1 for "set to red".
      const val = curBrightPct / 100;
      cmds.push({ code: profile.colour.code, value: colourPayload(profile, Number(hsv.hue), Number(hsv.saturation ?? 1), val) });
      states.color = { spectrumHsv: { hue: Number(hsv.hue), saturation: Number(hsv.saturation ?? 1), value: val } };
      break;
    }

    default:
      throw new UnsupportedCommand(command);
  }
  return { commands: cmds, states };
}
