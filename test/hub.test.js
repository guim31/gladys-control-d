// -----------------------------------------------------------------------------
// The hub against the fake Control D: devices and states, the pause of the
// switch, the widget and the scenes, the triggers and their origin, the pauses
// kept under /data when the API does not report them, the statistics, the
// errors (bad token, read-only token, network cut, rate limit).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  FakeControlD,
  HOME,
  KIDS,
  TOKEN,
  createAll,
  createClock,
  createWorld,
  deviceId,
  featureId,
} from './helpers/world.js';

async function world(t, options = {}) {
  const clock = options.clock ?? createClock();
  const server = options.server ?? new FakeControlD({ now: clock.now, ...options.api });
  const w = await createWorld({ ...options, clock, server });
  t.after(() => w.app.stop());
  return w;
}

const filtering = (w, profile = HOME) =>
  w.fake.lastState(featureId(w.gladys, 'filtering', profile));
const switchOf = (w, profile = HOME) => {
  const device = w.fake.discoveredDevices.find(
    (d) => d.external_id === deviceId(w.gladys, profile),
  );
  return { device, feature: device.features.find((f) => f.external_id.endsWith(':filtering')) };
};
const puts = (w) => w.api.requests.filter((r) => r.method === 'PUT');
const events = (w, key) => w.fake.sceneEvents.filter((e) => e.key === key).map((e) => e.data);

test('one device per profile, with its devices, queries and blocked queries', async (t) => {
  const w = await world(t);
  assert.deepEqual(
    w.fake.discoveredDevices.map((d) => d.name),
    ['Control D: Home', 'Control D: Kids'],
  );
  assert.equal(filtering(w), 1);
  // Home: Router and Laptop; Kids: Laptop (second profile) and Tablet, not
  // the hard-disabled phone.
  assert.equal(w.fake.lastState(featureId(w.gladys, 'devices')), 2);
  assert.equal(w.fake.lastState(featureId(w.gladys, 'devices', KIDS)), 2);
  assert.equal(w.fake.lastState(featureId(w.gladys, 'queries_last_day')), 9950 + 72318 + 12);
  assert.equal(w.fake.lastState(featureId(w.gladys, 'blocked_last_day')), 9950);
  assert.equal(w.fake.lastState(featureId(w.gladys, 'blocked_percent_last_day')), 12);
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.ok(w.fake.transports.every((entry) => entry.transport === 'cloud'));
  // The analytics counts cover the last 24 hours, per profile.
  const count = w.api.requests.find((r) => r.path === '/v2/statistic/count');
  assert.equal(count.query.get('endTime'), '2026-12-05T10:00:00.000Z');
  assert.equal(count.query.get('startTime'), '2026-12-04T10:00:00.000Z');
  assert.equal(count.headers.authorization, `Bearer ${TOKEN}`);
});

test('turning the switch off pauses the profile for the configured length', async (t) => {
  const w = await world(t, {
    config: { api_token: TOKEN, allow_pause: true, switch_off_minutes: '30' },
  });
  await createAll(w);
  const { device, feature } = switchOf(w);
  const ack = await w.fake.setValue(device, feature, 0);
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  const [put] = puts(w);
  assert.equal(put.path, `/profiles/${HOME}`);
  assert.equal(put.body, `disable_ttl=${w.clock.now() / 1000 + 30 * 60}`);
  assert.equal(filtering(w), 0);
  assert.deepEqual(events(w, 'filtering_paused'), [
    {
      device: deviceId(w.gladys),
      profile: 'Control D: Home',
      origin: 'gladys',
      duration_minutes: 30,
    },
  ]);
  // The next read agrees, and fires nothing more.
  await w.hub.pollAll();
  assert.equal(filtering(w), 0);
  assert.equal(events(w, 'filtering_paused').length, 1);

  // Back on: disable_ttl=0.
  const back = await w.fake.setValue(device, feature, 1);
  assert.equal(back.success, true);
  assert.equal(puts(w)[1].body, 'disable_ttl=0');
  assert.equal(filtering(w), 1);
  assert.equal(events(w, 'filtering_resumed')[0].origin, 'gladys');
});

test('pausing is refused, in red, while it is off in the configuration', async (t) => {
  const w = await world(t, { config: { api_token: TOKEN } });
  await createAll(w);
  const { device, feature } = switchOf(w);
  const ack = await w.fake.setValue(device, feature, 0);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Autoriser la pause du filtrage/);
  assert.equal(puts(w).length, 0);
  assert.equal(filtering(w), 1, 'the switch goes back on');
  const scene = await w.fake.sceneAction('pause_filtering', { minutes: 5 });
  assert.equal(scene.success, false);
  assert.ok(scene.error.de);
});

test('a read-only token: the pause is refused with the reason', async (t) => {
  const w = await world(t, { api: { readOnly: true } });
  await createAll(w);
  const { device, feature } = switchOf(w);
  const ack = await w.fake.setValue(device, feature, 0);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /jeton d'API « Write »/);
  assert.match(ack.error.en, /Write/);
  assert.equal(filtering(w), 1);
  // Not an account problem: still connected.
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('a pause from the Control D app, then its end: triggers with their origin', async (t) => {
  const w = await world(t);
  w.api.pauseFor(KIDS, 60);
  await w.hub.pollAll();
  assert.equal(filtering(w, KIDS), 0);
  assert.deepEqual(events(w, 'filtering_paused'), [
    {
      device: deviceId(w.gladys, KIDS),
      profile: 'Control D: Kids',
      origin: 'controld',
      duration_minutes: 60,
    },
  ]);
  w.clock.advance(61 * 60_000);
  await w.hub.pollAll();
  assert.equal(filtering(w, KIDS), 1);
  const [resumed] = events(w, 'filtering_resumed');
  assert.equal(resumed.origin, 'timer');
  assert.equal(resumed.paused_minutes, 61);

  // Resumed early from the app.
  w.api.pauseFor(KIDS, 60);
  await w.hub.pollAll();
  w.clock.advance(10 * 60_000);
  w.api.resumeNow(KIDS);
  await w.hub.pollAll();
  assert.equal(events(w, 'filtering_resumed')[1].origin, 'controld');
});

test('an API that does not report pauses: the pause of Gladys is kept, across restarts', async (t) => {
  const clock = createClock();
  const api = new FakeControlD({ now: clock.now, reportPause: false });
  const w = await world(t, { clock, server: api });
  const ack = await w.fake.sceneAction('pause_filtering', {
    device: deviceId(w.gladys),
    minutes: 20,
  });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(ack.data.outputs, { profiles: 1, minutes: 20 });
  await w.hub.pollAll();
  assert.equal(filtering(w), 0, 'still paused after a read that does not say');
  await w.app.stop();
  const saved = JSON.parse(await readFile(join(w.dataDir, 'controld-state.json'), 'utf8'));
  assert.deepEqual(saved, { pauses: { [HOME]: clock.now() + 20 * 60_000 } });

  // A restart keeps the switch off until the end of the pause.
  const again = await world(t, { clock, server: api, dataDir: w.dataDir });
  assert.equal(filtering(again), 0);
  clock.advance(20 * 60_000 + 1);
  await again.hub.pollAll();
  assert.equal(filtering(again), 1);
  await again.app.stop();
  const cleared = JSON.parse(await readFile(join(w.dataDir, 'controld-state.json'), 'utf8'));
  assert.deepEqual(cleared, { pauses: {} });
});

test('scene actions: pause and resume every profile, read the statistics', async (t) => {
  const w = await world(t);
  const pause = await w.fake.sceneAction('pause_filtering', { minutes: '2,5' });
  assert.equal(pause.success, true);
  assert.deepEqual(pause.data.outputs, { profiles: 2, minutes: 3 });
  assert.equal(filtering(w, KIDS), 0);
  const resume = await w.fake.sceneAction('resume_filtering', {});
  assert.deepEqual(resume.data.outputs, { profiles: 2 });
  assert.equal(filtering(w, KIDS), 1);

  const stats = await w.fake.sceneAction('read_statistics', {});
  assert.equal(stats.success, true);
  const queries = 9950 + 72318 + 12 + 3100 + 20400 + 5;
  assert.equal(stats.data.outputs.queries_last_day, queries);
  assert.equal(stats.data.outputs.blocked_last_day, 13050);
  assert.equal(stats.data.outputs.blocked_percent, Math.round((1000 * 13050) / queries) / 10);
  assert.match(stats.data.outputs.sentence, /^In the last 24 hours, Control D answered 105,785/);

  const unknown = await w.fake.sceneAction('pause_filtering', {
    device: w.gladys.externalIds('profile', 'gone').device,
  });
  assert.equal(unknown.success, false);
  assert.match(unknown.error.fr, /n'est plus suivi/);
});

test('read_statistics fails in red when the statistics are off or unavailable', async (t) => {
  const off = await world(t, { config: { api_token: TOKEN, statistics: false } });
  const ack = await off.fake.sceneAction('read_statistics', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Lire les statistiques/);
  assert.equal(
    off.api.requests.filter((r) => r.path === '/v2/statistic/count').length,
    0,
    'no analytics read when the option is off',
  );
  const unavailable = await world(t, { api: { analytics: false } });
  const failed = await unavailable.fake.sceneAction('read_statistics', {});
  assert.equal(failed.success, false);
  assert.ok(failed.error.es);
});

test('the statistics are read every 15 minutes at most', async (t) => {
  const w = await world(t, { config: { api_token: TOKEN, poll_interval: '60' } });
  const counts = () => w.api.requests.filter((r) => r.path === '/v2/statistic/count').length;
  const first = counts();
  assert.equal(first, 8, 'four counts per profile');
  for (let i = 0; i < 14; i += 1) {
    w.clock.advance(60_000);
    await w.hub.pollAll();
  }
  assert.equal(counts(), first);
  w.clock.advance(60_000);
  w.api.counts[HOME][0] = 10_000;
  await w.hub.pollAll();
  assert.equal(counts(), 2 * first);
  assert.equal(w.fake.lastState(featureId(w.gladys, 'blocked_last_day')), 10_000);
  assert.equal(
    w.api.requests.filter((r) => r.path === '/users').length,
    1,
    'the account is read once',
  );
});

test('a refused token: connection status in four languages, no device', async (t) => {
  const w = await world(t, { config: { api_token: 'api.wrong' } });
  const status = w.fake.connectionStatus;
  assert.equal(status.connected, false);
  assert.match(status.message.fr, /jeton d'API refusé/);
  assert.ok(status.message.de && status.message.es);
  assert.deepEqual(w.fake.discoveredDevices, []);
  const test = await w.fake.action('test_connection', {});
  assert.equal(test.success, false);
  assert.match(test.error.en, /API token refused/);
  const pause = await w.fake.sceneAction('pause_filtering', {});
  assert.equal(pause.success, false);
  assert.match(pause.error.fr, /jeton d'API refusé/);
});

test('no token: asked for in the status, the widget and the actions', async (t) => {
  const w = await world(t, { config: {} });
  assert.match(w.fake.connectionStatus.message.en, /Enter your Control D API token/);
  assert.equal(w.api.requests.length, 0);
  const ack = await w.fake.sceneAction('resume_filtering', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /jeton d'API Control D/);
});

test('a network cut: unreachable, then back', async (t) => {
  const w = await world(t);
  await createAll(w);
  w.api.online = false;
  await w.hub.pollAll();
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.en, /Control D does not answer/);
  assert.equal(w.fake.transports.at(-1).transport, 'unreachable');
  assert.equal(filtering(w), 1, 'the last state stays');
  w.api.online = true;
  await w.hub.pollAll();
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(w.fake.transports.at(-1).transport, 'cloud');
});

test('rate limited: says so, with the advice', async (t) => {
  const w = await world(t);
  w.api.rateLimited = true;
  await w.hub.pollAll();
  assert.match(w.fake.connectionStatus.message.fr, /trop de requêtes/);
});

test('profiles to follow: by name or id, and the unknown ones are reported', async (t) => {
  const w = await world(t, { config: { api_token: TOKEN, profiles: `kids, Office` } });
  assert.deepEqual(
    w.fake.discoveredDevices.map((d) => d.external_id),
    [deviceId(w.gladys, KIDS)],
  );
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.en, /Profiles not found: Office/);
  assert.match(ack.data.message.en, /Kids: filtering on, 2 device\(s\), 23,505 queries/);

  const none = await world(t, { config: { api_token: TOKEN, profiles: 'Office' } });
  assert.equal(none.fake.connectionStatus.connected, false);
  assert.match(none.fake.connectionStatus.message.en, /None of the profiles/);
});

test('a device added in Gladys gets every state again', async (t) => {
  const w = await world(t);
  const [device] = w.fake.discoveredDevices;
  const before = w.fake.states.length;
  await w.fake.deviceCreated(device);
  const sent = w.fake.states.slice(before).map((s) => s.device_feature_external_id);
  for (const feature of device.features) {
    assert.ok(sent.includes(feature.external_id), feature.external_id);
  }
});

test('the statistics features follow the option (Gladys offers to update)', async (t) => {
  const w = await world(t);
  const keys = () =>
    w.fake.discoveredDevices[0].features.map((f) => f.external_id.split(':').at(-1));
  assert.deepEqual(keys(), [
    'filtering',
    'devices',
    'queries_last_day',
    'blocked_last_day',
    'blocked_percent_last_day',
  ]);
  await w.fake.configUpdated({ api_token: TOKEN, statistics: false });
  assert.deepEqual(keys(), ['filtering', 'devices']);
});

test('a command refused on one profile of two is shown in red, the other one applied', async (t) => {
  const w = await world(t);
  // Kids deleted in Control D since the last read.
  w.api.profiles = w.api.profiles.filter((profile) => profile.PK !== KIDS);
  const ack = await w.fake.sceneAction('pause_filtering', { minutes: 10 });
  assert.equal(ack.success, false);
  assert.equal(ack.error.en, 'Control D: Kids: profile not found in Control D');
  assert.equal(filtering(w), 0, 'Home is paused');
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('a write refused with the session error: a Read token, not an account failure', async (t) => {
  const w = await world(t);
  const original = w.api.handle.bind(w.api);
  w.api.handle = (url, options) =>
    options?.method === 'PUT'
      ? { status: 400, body: JSON.stringify({ body: [], success: false, error: { code: 40001 } }) }
      : original(url, options);
  const ack = await w.fake.sceneAction('resume_filtering', { device: deviceId(w.gladys) });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /Write/);
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(w.fake.transports.at(-1).transport, 'cloud');
});

test('statistics that fail after a good read: not answered as current', async (t) => {
  const w = await world(t);
  w.api.analytics = false;
  w.clock.advance(15 * 60_000);
  await w.hub.pollAll();
  const ack = await w.fake.sceneAction('read_statistics', {});
  assert.equal(ack.success, false);
  const widget = await w.fake.widgetGet('controld', { settings: {} });
  assert.equal(widget.data.content.components[0].type, 'status', 'no stale tiles');
  // Still failing 30 minutes later: the figures are dropped.
  w.clock.advance(30 * 60_000);
  await w.hub.pollAll();
  assert.equal(w.hub.records.get(HOME).snapshot.stats, null);
  // And back.
  w.api.analytics = true;
  w.clock.advance(15 * 60_000);
  await w.hub.pollAll();
  const back = await w.fake.sceneAction('read_statistics', {});
  assert.equal(back.success, true);
});

test('read_statistics reuses figures read less than a minute ago', async (t) => {
  const w = await world(t);
  const counts = () => w.api.requests.filter((r) => r.path === '/v2/statistic/count').length;
  const before = counts();
  await w.fake.sceneAction('read_statistics', {});
  assert.equal(counts(), before);
  w.clock.advance(61_000);
  await w.fake.sceneAction('read_statistics', {});
  assert.equal(counts(), before + 8);
});

test('a read started before a pause does not undo it', async (t) => {
  const w = await world(t, { api: { reportPause: false } });
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const original = w.api.handle.bind(w.api);
  let hold = true;
  w.api.handle = async (url, options) => {
    const answer = original(url, options);
    if (hold && new URL(url).pathname === '/profiles' && (options?.method ?? 'GET') === 'GET') {
      hold = false;
      await gate;
    }
    return answer;
  };
  const reading = w.hub.pollAll();
  await new Promise((resolve) => setImmediate(resolve));
  await w.fake.sceneAction('pause_filtering', { device: deviceId(w.gladys), minutes: 10 });
  release();
  await reading;
  assert.equal(filtering(w), 0);
  assert.equal(events(w, 'filtering_paused').length, 1);
  assert.equal(events(w, 'filtering_resumed').length, 0);
});

test('a new token starts over: the old account is forgotten', async (t) => {
  const w = await world(t);
  await w.fake.configUpdated({ api_token: 'api.other' });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.deepEqual(w.fake.discoveredDevices, []);
  await w.fake.configUpdated({ api_token: TOKEN });
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(w.fake.discoveredDevices.length, 2);
});
