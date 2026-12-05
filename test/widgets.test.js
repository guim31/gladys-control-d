// -----------------------------------------------------------------------------
// The `controld` widget: content valid for the core (budget, status rows),
// every profile or one, the settings that hide the statistics and the buttons,
// the buttons, and the errors shown in red.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { ACTIONS } from '../src/widgets.js';
import {
  FakeControlD,
  HOME,
  KIDS,
  TOKEN,
  createClock,
  createWorld,
  deviceId,
  featureId,
} from './helpers/world.js';

async function world(t, options = {}) {
  const clock = createClock();
  const w = await createWorld({
    clock,
    server: new FakeControlD({ now: clock.now, ...options.api }),
    ...options,
  });
  t.after(() => w.app.stop());
  return w;
}

async function content(w, settings = {}, language = 'en') {
  const ack = await w.fake.widgetGet('controld', { settings, language });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  const widget = ack.data.content;
  assert.deepEqual(validateWidgetContent(widget), [], JSON.stringify(widget));
  assert.ok(widget.components.length <= 8);
  assert.ok(widget.components.filter((c) => c.type === 'text').length <= 2);
  return widget;
}
const types = (widget) => widget.components.map((c) => c.type);
const status = (widget) => widget.components.find((c) => c.type === 'status').items;

test('every profile: three tiles, one row per profile and the devices, three buttons', async (t) => {
  const w = await world(t);
  const widget = await content(w);
  assert.deepEqual(types(widget), [
    'value',
    'value',
    'value',
    'status',
    'button',
    'button',
    'button',
  ]);
  assert.equal(widget.components[0].value, 105_785);
  assert.equal(widget.components[1].value, 13_050);
  assert.deepEqual(
    status(widget).map((row) => [row.label, row.value]),
    [
      ['Control D: Home', 'Filtering'],
      ['Control D: Kids', 'Filtering'],
      ['Devices', 4],
    ],
  );
  const resume = widget.components.at(-1);
  assert.equal(resume.icon, 'check-circle', 'filtering on everywhere');
  assert.equal(resume.style, 'secondary');
  const keys = widget.components.filter((c) => c.type === 'button').map((c) => c.action.key);
  assert.equal(new Set(keys).size, keys.length, 'unique action keys');
});

test('one profile, its Gladys name, a pause with the minutes left', async (t) => {
  const w = await world(t);
  await w.fake.deviceCreated({
    ...w.fake.discoveredDevices[1],
    name: 'Kids DNS',
  });
  const ack = await w.fake.widgetAction(
    'controld',
    ACTIONS.PAUSE_LONG,
    { minutes: 60 },
    {
      settings: { device: deviceId(w.gladys, KIDS) },
    },
  );
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.equal(ack.data.message.fr, 'Filtrage en pause pour 60 min sur 1 profil(s).');
  assert.equal(w.fake.lastState(featureId(w.gladys, 'filtering', KIDS)), 0);
  assert.equal(w.fake.lastState(featureId(w.gladys, 'filtering', HOME)), 1);
  w.clock.advance(10 * 60_000);
  const widget = await content(w, { device: deviceId(w.gladys, KIDS) }, 'fr');
  assert.deepEqual(status(widget)[0], {
    label: 'Kids DNS',
    icon: 'shield-off',
    value: 'En pause · 50 min',
    color: 'warning',
  });
  assert.equal(widget.components.at(-1).icon, 'play');
  assert.equal(widget.ttl_seconds, 60);

  const back = await w.fake.widgetAction('controld', ACTIONS.RESUME, {}, { settings: {} });
  assert.equal(back.data.message.en, 'Filtering resumed on 2 profile(s).');
});

test('the settings hide the statistics and the buttons', async (t) => {
  const w = await world(t);
  const widget = await content(w, { hide_statistics: true, hide_buttons: true });
  assert.deepEqual(types(widget), ['status']);
});

test('no buttons while pausing is off, and a tap is refused in red', async (t) => {
  const w = await world(t, { config: { api_token: TOKEN } });
  assert.deepEqual(types(await content(w)), ['value', 'value', 'value', 'status']);
  const ack = await w.fake.widgetAction('controld', ACTIONS.PAUSE_SHORT, {}, { settings: {} });
  assert.equal(ack.success, false);
  assert.ok(ack.error.fr && ack.error.de && ack.error.es);
});

test('messages: no token, a profile no longer followed, Control D down', async (t) => {
  const none = await world(t, { config: {} });
  assert.match((await content(none)).components[0].text, /API token/);
  const w = await world(t);
  const gone = await content(w, { device: w.gladys.externalIds('profile', 'gone').device });
  assert.match(gone.components[0].text, /no longer followed/);
  w.api.online = false;
  await w.hub.pollAll();
  const down = await content(w);
  assert.equal(status(down)[0].value, 'Unreachable');
  assert.equal(status(down)[0].color, 'danger');
});
