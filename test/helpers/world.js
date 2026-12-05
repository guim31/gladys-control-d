// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, a fake Control D, a temporary
// /data and a manual clock, with the integration wired on top through
// registerHandlers. No timer runs unless `timers: true` (with node:test mock
// timers): the tests read the API with `world.hub.pollAll()`.
// -----------------------------------------------------------------------------

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { Store } from '../../src/store.js';
import { FakeControlD, TOKEN } from './fakeControlD.js';

// The integration logs every change; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

export const HOME = '52wtfl4k';
export const KIDS = '44wtfuyd';

/** A manual clock, shared by the hub and the fake API. */
export function createClock(start = Date.UTC(2026, 11, 5, 10, 0, 0)) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

export async function createWorld({
  clock = createClock(),
  server,
  config = { api_token: TOKEN, allow_pause: true, language: 'en' },
  devices = [],
  connect = true,
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-controld-')),
  timings = {},
  timers = false,
} = {}) {
  const api = server ?? new FakeControlD({ now: clock.now });
  const gladys = createFakeGladys({ config, devices });
  const app = registerHandlers(gladys, {
    store: new Store(dataDir),
    request: async (url, options) => api.handle(url, options),
    timers,
    timings,
    now: clock.now,
  });
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return { gladys, fake: gladys.fake, api, app, hub: app.hub, clock, dataDir };
}

export const deviceId = (gladys, profileId = HOME) =>
  gladys.externalIds('profile', profileId).device;
export const featureId = (gladys, key, profileId = HOME) =>
  gladys.externalIds('profile', profileId).feature(key);

/** Add every discovered device in Gladys, as the user would. */
export async function createAll(world) {
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(device);
  }
}

export { FakeControlD, TOKEN };
