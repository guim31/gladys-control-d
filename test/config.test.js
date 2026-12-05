import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, normalizeConfig, parseProfileList } from '../src/config.js';

test('defaults: French names, 5 minutes, pause off, statistics on', () => {
  assert.deepEqual(normalizeConfig({}), {
    token: '',
    profiles: [],
    allowPause: false,
    statistics: true,
    pollIntervalMs: 300_000,
    switchOffMinutes: 15,
    language: 'fr',
  });
  assert.deepEqual(normalizeConfig(DEFAULT_CONFIG), normalizeConfig({}));
});

test('values typed by the user are cleaned', () => {
  const config = normalizeConfig({
    api_token: '  api.abc  ',
    profiles: 'Home, Kids;; home\nOffice ',
    allow_pause: 'true',
    statistics: false,
    poll_interval: 600,
    switch_off_minutes: '1440',
    language: 'de',
  });
  assert.equal(config.token, 'api.abc');
  assert.deepEqual(config.profiles, ['Home', 'Kids', 'home', 'Office']);
  assert.equal(config.allowPause, true);
  assert.equal(config.statistics, false);
  assert.equal(config.pollIntervalMs, 600_000);
  assert.equal(config.switchOffMinutes, 1440);
  assert.equal(config.language, 'de');
  const odd = normalizeConfig({ poll_interval: '7', switch_off_minutes: 0, language: 'it' });
  assert.equal(odd.pollIntervalMs, 300_000);
  assert.equal(odd.switchOffMinutes, 15);
  assert.equal(odd.language, 'fr');
  assert.deepEqual(parseProfileList(undefined), []);
});
