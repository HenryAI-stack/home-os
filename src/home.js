// Service layer shared by the Google fulfillment and the admin panel.

import { buildProfile, googleCommandToTuya, googleTraits, toGoogleState } from './light.js';
import { listScenes } from './scenes.js';

const profileCache = new Map(); // deviceId -> { profile, exp }
const PROFILE_TTL_MS = 6 * 3600 * 1000;
const SPEC_KV_TTL_S = 24 * 3600;
export const SCENE_PREFIX = 'scene:';

export class DeviceError extends Error {
  constructor(message, googleErrorCode = 'hardError') {
    super(message);
    this.googleErrorCode = googleErrorCode;
  }
}

/** Apply DP commands to a status list (used to chain several executions). */
export function applyCommands(statusList, commands) {
  const next = new Map((statusList || []).map((s) => [s.code, s.value]));
  for (const c of commands) next.set(c.code, c.value);
  return [...next].map(([code, value]) => ({ code, value }));
}

/** Merge commands so each DP is sent once (first position, last value). */
export function mergeCommands(commands) {
  const m = new Map();
  for (const c of commands) m.set(c.code, c.value);
  return [...m].map(([code, value]) => ({ code, value }));
}

export function createHome(env, tuya, store) {
  const allowList = String(env.DEVICE_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const isAllowed = (id) => !allowList.length || allowList.includes(id);

  async function getProfile(id, statusList) {
    const cached = profileCache.get(id);
    if (cached && cached.exp > Date.now()) return cached.profile;
    let spec = null;
    if (store) {
      const raw = await store.get('spec:' + id).catch(() => null);
      if (raw) spec = JSON.parse(raw);
    }
    if (!spec) {
      try {
        spec = await tuya.getSpecification(id);
        if (store && spec?.functions?.length) {
          await store.put('spec:' + id, JSON.stringify(spec), { expirationTtl: SPEC_KV_TTL_S }).catch(() => {});
        }
      } catch (e) {
        console.warn(`specification for ${id} unavailable: ${e.message}`);
      }
    }
    if (!spec?.functions?.length && !statusList) statusList = await tuya.getStatus(id);
    const profile = buildProfile(spec, statusList);
    profileCache.set(id, { profile, exp: Date.now() + (spec?.functions?.length ? PROFILE_TTL_MS : 60_000) });
    return profile;
  }

  async function listDevices() {
    const devices = await tuya.listDevices();
    return devices.filter((d) => isAllowed(d.id));
  }

  async function syncDevices() {
    const [devices, scenes] = await Promise.all([listDevices(), listScenes(store)]);
    const entries = await Promise.all(
      devices.map(async (d) => {
        let profile;
        try {
          profile = await getProfile(d.id, d.status);
        } catch (e) {
          console.warn(`SYNC: skipping ${d.id}: ${e.message}`);
          return null;
        }
        if (!profile.kind) return null;
        const g = googleTraits(profile, env);
        return {
          id: d.id,
          type: g.type,
          traits: g.traits,
          name: { name: d.name || 'Tuya light', defaultNames: [d.product_name || d.name || 'Tuya light'] },
          willReportState: false,
          attributes: g.attributes,
          deviceInfo: { manufacturer: 'Tuya', model: d.product_name || d.category || 'Tuya device' },
        };
      })
    );
    const sceneEntries = scenes.map((s) => ({
      id: SCENE_PREFIX + s.id,
      type: 'action.devices.types.SCENE',
      traits: ['action.devices.traits.Scene'],
      name: { name: s.name },
      willReportState: false,
      attributes: { sceneReversible: false },
    }));
    return [...entries.filter(Boolean), ...sceneEntries];
  }

  async function queryDevice(id) {
    if (id.startsWith(SCENE_PREFIX)) return { online: true, status: 'SUCCESS' };
    if (!isAllowed(id)) return { online: false, status: 'ERROR', errorCode: 'deviceNotFound' };
    try {
      const d = await tuya.getDevice(id);
      const profile = await getProfile(id, d.status);
      return { ...toGoogleState(profile, d.status, d.online, env), status: 'SUCCESS' };
    } catch (e) {
      console.error(`QUERY ${id} failed: ${e.message}`);
      return { online: false, status: 'ERROR', errorCode: 'hardError' };
    }
  }

  async function runScene(sceneId) {
    const scenes = await listScenes(store);
    const scene = scenes.find((s) => s.id === sceneId);
    if (!scene) throw new DeviceError(`Scene ${sceneId} not found`, 'deviceNotFound');
    await tuya.sendCommands(scene.deviceId, scene.commands);
    return scene;
  }

  /** Run Google-style executions ([{command, params}]) on one device. Returns new states. */
  async function executeOnDevice(id, executions) {
    if (id.startsWith(SCENE_PREFIX)) {
      for (const ex of executions) {
        if (ex.command !== 'action.devices.commands.ActivateScene') throw new DeviceError('Not a scene command', 'functionNotSupported');
        if (ex.params?.deactivate) throw new DeviceError('Scenes cannot be deactivated', 'actionNotAvailable');
        await runScene(id.slice(SCENE_PREFIX.length));
      }
      return { online: true };
    }
    if (!isAllowed(id)) throw new DeviceError('Device not exposed', 'deviceNotFound');
    const d = await tuya.getDevice(id);
    if (!d.online) throw new DeviceError('Device offline', 'deviceOffline');
    const profile = await getProfile(id, d.status);
    let status = d.status || [];
    const all = [];
    const states = { online: true };
    for (const ex of executions) {
      const r = googleCommandToTuya(profile, ex.command, ex.params || {}, status, env);
      all.push(...r.commands);
      Object.assign(states, r.states);
      status = applyCommands(status, r.commands);
    }
    const commands = mergeCommands(all);
    if (commands.length) await tuya.sendCommands(id, commands);
    return states;
  }

  return {
    agentUserId: env.AGENT_USER_ID || 'home-os-owner',
    isAllowed,
    getProfile,
    listDevices,
    syncDevices,
    queryDevice,
    executeOnDevice,
    runScene,
  };
}
