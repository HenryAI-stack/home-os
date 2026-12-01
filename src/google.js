// Google Home cloud-to-cloud intent fulfillment (SYNC / QUERY / EXECUTE / DISCONNECT).
// https://developers.home.google.com/cloud-to-cloud/intents

export async function handleSmartHome(body, home) {
  const requestId = body?.requestId || 'unknown';
  const input = body?.inputs?.[0] || {};
  console.log(`intent ${input.intent} (${requestId})`);

  switch (input.intent) {
    case 'action.devices.SYNC': {
      try {
        const devices = await home.syncDevices();
        return { requestId, payload: { agentUserId: home.agentUserId, devices } };
      } catch (e) {
        console.error(`SYNC failed: ${e.message}`);
        return { requestId, payload: { errorCode: 'transientError', debugString: e.message } };
      }
    }

    case 'action.devices.QUERY': {
      const devices = {};
      await Promise.all(
        (input.payload?.devices || []).map(async (d) => {
          devices[d.id] = await home.queryDevice(d.id);
        })
      );
      return { requestId, payload: { devices } };
    }

    case 'action.devices.EXECUTE': {
      const commands = [];
      for (const cmd of input.payload?.commands || []) {
        const results = await Promise.all(
          (cmd.devices || []).map(async (d) => {
            try {
              const states = await home.executeOnDevice(d.id, cmd.execution || []);
              return { ids: [d.id], status: 'SUCCESS', states };
            } catch (e) {
              console.error(`EXECUTE ${d.id} failed: ${e.message}`);
              return { ids: [d.id], status: 'ERROR', errorCode: e.googleErrorCode || 'hardError' };
            }
          })
        );
        commands.push(...results);
      }
      return { requestId, payload: { commands } };
    }

    case 'action.devices.DISCONNECT':
      return {};

    default:
      return { requestId, payload: { errorCode: 'notSupported' } };
  }
}
