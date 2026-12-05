// -----------------------------------------------------------------------------
// What the integration writes at the default level (info): the lifecycle
// only. A normal reading writes nothing, a failure that repeats is logged
// once, and its end once. Never the API token.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeControlD, HOME, TOKEN, createClock, createWorld } from './helpers/world.js';

/** Capture the lines of the SDK logger at LOG_LEVEL=info. */
function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  const lines = [];
  const record =
    (stream) =>
    (...args) =>
      lines.push({
        stream,
        text: args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(' '),
      });
  t.mock.method(console, 'log', record('out'));
  t.mock.method(console, 'error', record('err'));
  return {
    lines,
    clear: () => lines.splice(0),
    texts: () => lines.map((line) => line.text),
  };
}

async function world(t, options = {}) {
  const clock = createClock();
  const api = new FakeControlD({ now: clock.now, ...options.api });
  const w = await createWorld({ clock, server: api, ...options });
  t.after(() => w.app.stop());
  return w;
}

test('a normal reading cycle writes nothing at info', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  assert.ok(logs.texts().some((text) => text.includes('Connected to Control D')));
  logs.clear();
  for (let i = 0; i < 6; i += 1) {
    w.api.counts[HOME][0] += 10;
    w.clock.advance(15 * 60_000);
    await w.hub.pollAll();
  }
  assert.deepEqual(logs.texts(), []);
});

test('Control D down is logged once, and once when it is back', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  logs.clear();
  w.api.online = false;
  for (let i = 0; i < 5; i += 1) {
    w.clock.advance(5 * 60_000);
    await w.hub.pollAll();
  }
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.equal(logs.lines[0].stream, 'err');
  logs.clear();
  w.api.online = true;
  await w.hub.pollAll();
  await w.hub.pollAll();
  assert.deepEqual(logs.texts().length, 1, logs.texts().join('\n'));
  assert.match(logs.texts()[0], /answers again/);
});

test('missing analytics are logged once', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t, { api: { analytics: false } });
  for (let i = 0; i < 4; i += 1) {
    w.clock.advance(15 * 60_000);
    await w.hub.pollAll();
  }
  const warnings = logs.lines.filter((line) => line.stream === 'err');
  assert.equal(warnings.length, 1, logs.texts().join('\n'));
  assert.match(warnings[0].text, /Statistics not read/);
});

test('a refused token is logged once, never the token itself', async (t) => {
  const logs = captureLogs(t, 'debug');
  const w = await world(t, { config: { api_token: 'api.secret-wrong-token' } });
  for (let i = 0; i < 3; i += 1) {
    w.clock.advance(5 * 60_000);
    await w.hub.pollAll();
  }
  const text = logs.texts().join('\n');
  assert.equal(logs.lines.filter((line) => line.stream === 'err').length, 1, text);
  assert.ok(!text.includes('secret-wrong-token'));
  assert.ok(!text.includes(TOKEN));
});

test('a user command writes one line', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t, { config: { api_token: TOKEN, allow_pause: true } });
  logs.clear();
  await w.fake.sceneAction('pause_filtering', {
    device: w.gladys.externalIds('profile', HOME).device,
  });
  assert.deepEqual(logs.texts().length, 1, logs.texts().join('\n'));
  assert.match(logs.texts()[0], /filtering paused for 15 min/);
});
