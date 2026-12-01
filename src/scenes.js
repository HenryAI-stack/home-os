// Scenes = saved DP command lists (e.g. the lamp's "Aurora" effect), exposed to Google as SCENE devices.
// Stored in Workers KV under one key so a single read serves SYNC/QUERY.

import { randomId } from './util.js';
import { statusMap } from './light.js';

const KEY = 'scenes:v1';

export async function listScenes(store) {
  if (!store) return [];
  const raw = await store.get(KEY);
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export async function saveScene(store, { id, name, deviceId, commands }) {
  if (!store) throw new Error('Scene storage (KV binding STORE) is not configured.');
  name = String(name || '').trim();
  if (!name) throw new Error('Scene name is required.');
  if (name.length > 40) throw new Error('Scene name is too long (max 40 characters).');
  if (!deviceId) throw new Error('deviceId is required.');
  if (!Array.isArray(commands) || !commands.length) throw new Error('commands must be a non-empty array.');
  for (const c of commands) {
    if (!c || typeof c.code !== 'string' || !('value' in c)) throw new Error('Each command needs {"code": "...", "value": ...}.');
  }
  const scenes = await listScenes(store);
  const existing = id ? scenes.find((s) => s.id === id) : scenes.find((s) => s.name.toLowerCase() === name.toLowerCase());
  const scene = { id: existing?.id || randomId(8), name, deviceId, commands, updatedAt: new Date().toISOString() };
  const next = existing ? scenes.map((s) => (s.id === existing.id ? scene : s)) : [...scenes, scene];
  await store.put(KEY, JSON.stringify(next));
  return scene;
}

export async function deleteScene(store, id) {
  if (!store) throw new Error('Scene storage (KV binding STORE) is not configured.');
  const scenes = await listScenes(store);
  await store.put(KEY, JSON.stringify(scenes.filter((s) => s.id !== id)));
}

// DPs that are timers, real-time streams or settings — never part of a "look".
const EXCLUDE = /^(countdown|control_data|music_data|local_music|do_not_disturb|power_memory|remote_switch|cycle_timing|random_timing|switch_gradient|rhythm_mode|sleep_mode|wakeup_mode|lightpixel_number_set|light_length)/;
const EFFECT = /scene|dream|rgbic|segment|mix|effect|aurora|paint|light_mode|music|flash|breath/;

/**
 * Turn the device's *current* state into a replayable command list.
 * Set the effect in the Tuya app first, then capture.
 */
export function captureCommands(profile, statusList) {
  const sm = statusMap(statusList);
  const writable = new Set(profile.writableCodes || []);
  const canWrite = (code) => !writable.size || writable.has(code);
  const out = [];
  const used = new Set();
  const add = (code) => {
    if (!code || used.has(code) || !sm.has(code) || !canWrite(code)) return;
    out.push({ code, value: sm.get(code) });
    used.add(code);
  };

  if (profile.switchCode) {
    out.push({ code: profile.switchCode, value: true });
    used.add(profile.switchCode);
  }

  if (profile.zones?.length) {
    // Multi-zone lamp: a scene is the full look of all zones.
    for (const z of profile.zones) add(z.switchCode);
    for (const { code } of statusList || []) if (!EXCLUDE.test(code)) add(code);
    return out;
  }

  add(profile.modeCode);
  const mode = profile.modeCode ? sm.get(profile.modeCode) : null;

  if (mode === 'white') {
    add(profile.bright?.code);
    add(profile.temp?.code);
  } else if (mode === 'colour') {
    add(profile.colour?.code);
  } else {
    const before = out.length;
    for (const { code } of statusList || []) if (EFFECT.test(code) && !EXCLUDE.test(code)) add(code);
    if (out.length === before) {
      // Unknown device layout: take every writable DP except timers/settings.
      for (const { code } of statusList || []) if (!EXCLUDE.test(code)) add(code);
    }
  }
  return out;
}
