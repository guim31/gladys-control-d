// -----------------------------------------------------------------------------
// The reading timer of the container. Gladys never polls a device published
// with should_poll: false (nor the devices created without should_poll,
// GladysAssistant/Gladys#3198): the API is read by the hub's own timer, with no
// onPoll at all, and once more right after a pause ends.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FakeControlD,
  HOME,
  TOKEN,
  createAll,
  createClock,
  createWorld,
  featureId,
} from './helpers/world.js';

const settle = async () => {
  for (let i = 0; i < 30; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

async function timed(t, config) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const clock = createClock();
  const api = new FakeControlD({ now: clock.now });
  const w = await createWorld({ clock, server: api, config, timers: true });
  t.after(() => w.app.stop());
  const tick = async (ms) => {
    clock.advance(ms);
    t.mock.timers.tick(ms);
    await settle();
  };
  return { ...w, tick };
}

test('the internal timer reads the API without any onPoll from Gladys', async (t) => {
  const w = await timed(t, { api_token: TOKEN, poll_interval: '60' });
  const polled = t.mock.method(w.hub, 'pollDevice');
  await createAll(w);
  assert.equal(w.fake.discoveredDevices[0].should_poll, false);
  const reads = () => w.api.requests.filter((r) => r.path === '/profiles').length;
  const before = reads();
  for (let i = 0; i < 3; i += 1) {
    await w.tick(60_000);
  }
  assert.equal(reads() - before, 3, 'one reading per interval');
  assert.equal(polled.mock.callCount(), 0);
  w.api.devices = [];
  await w.tick(60_000);
  assert.equal(w.fake.lastState(featureId(w.gladys, 'devices')), 0);
});

test('the end of a pause is read right after it, before the next interval', async (t) => {
  const w = await timed(t, { api_token: TOKEN, allow_pause: true, poll_interval: '600' });
  await w.fake.sceneAction('pause_filtering', {
    device: w.gladys.externalIds('profile', HOME).device,
    minutes: 5,
  });
  assert.equal(w.fake.lastState(featureId(w.gladys, 'filtering')), 0);
  await w.tick(5 * 60_000 + 5_000);
  assert.equal(w.fake.lastState(featureId(w.gladys, 'filtering')), 1);
  const resumed = w.fake.sceneEvents.find((e) => e.key === 'filtering_resumed');
  assert.equal(resumed.data.origin, 'timer');
});

test('the timer stops with the integration', async (t) => {
  const w = await timed(t, { api_token: TOKEN, poll_interval: '60' });
  await w.app.stop();
  const before = w.api.requests.length;
  await w.tick(10 * 60_000);
  assert.equal(w.api.requests.length, before);
});
