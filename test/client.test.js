// -----------------------------------------------------------------------------
// The Control D client: the answers of the real API to a bad token (recorded
// in test/fixtures/controld/real/), the error kinds, the form of the pause,
// the analytics host, and the token never leaving Control D's hosts.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ControlDClient, ERROR_KINDS, analyticsUrl } from '../src/controld/client.js';
import { countDevices, parseProfiles, selectProfiles } from '../src/controld/model.js';
import { FakeControlD, TOKEN, fixture } from './helpers/fakeControlD.js';

const clientOf = (answer, token = TOKEN) => {
  const calls = [];
  const client = new ControlDClient({
    token,
    request: async (url, options) => {
      calls.push({ url, ...options });
      return typeof answer === 'function' ? answer(url, options) : answer;
    },
  });
  return { client, calls };
};
const reply = (status, body) => ({ status, body: JSON.stringify(body) });

async function kindOf(promise) {
  try {
    await promise;
  } catch (err) {
    return err.kind;
  }
  return null;
}

test('the real answer to a refused token (HTTP 400, code 40001) is an auth error', async () => {
  for (const name of ['real/invalid-session', 'real/no-session-token']) {
    const { client } = clientOf(reply(400, fixture(name)));
    assert.equal(await kindOf(client.getProfiles()), ERROR_KINDS.AUTH, name);
  }
  const { client } = clientOf(reply(401, fixture('real/analytics-invalid-token')));
  assert.equal(
    await kindOf(
      client.countQueries('https://europe.analytics.controld.com', {
        profileId: 'a',
        start: 0,
        end: 1,
        action: 0,
      }),
    ),
    ERROR_KINDS.AUTH,
  );
});

test('error kinds: network, timeout, 5xx, 429, 403, refused write, odd answers', async () => {
  const cut = clientOf(() => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
  });
  const err = await cut.client.getProfiles().catch((e) => e);
  assert.equal(err.kind, ERROR_KINDS.UNREACHABLE);
  assert.equal(err.message, 'ECONNRESET');
  const timeout = clientOf(() => {
    throw Object.assign(new Error('The operation was aborted'), { name: 'TimeoutError' });
  });
  assert.equal(await kindOf(timeout.client.getProfiles()), ERROR_KINDS.UNREACHABLE);
  assert.equal(
    await kindOf(clientOf(reply(502, {})).client.getProfiles()),
    ERROR_KINDS.UNREACHABLE,
  );
  assert.equal(await kindOf(clientOf(reply(429, {})).client.getProfiles()), ERROR_KINDS.RATE_LIMIT);
  assert.equal(await kindOf(clientOf(reply(403, {})).client.getProfiles()), ERROR_KINDS.DENIED);
  const refused = reply(400, { body: [], success: false, error: { message: 'no', code: 40002 } });
  assert.equal(await kindOf(clientOf(refused).client.setDisableUntil('a', 0)), ERROR_KINDS.HTTP);
  assert.equal(await kindOf(clientOf(refused).client.getProfiles()), ERROR_KINDS.HTTP);
  // A write refused with the session error: the reads worked, a Read token.
  const session = reply(400, fixture('real/invalid-session'));
  assert.equal(await kindOf(clientOf(session).client.setDisableUntil('a', 0)), ERROR_KINDS.DENIED);
  const missing = reply(404, { body: [], success: false, error: { message: 'x', code: 40400 } });
  assert.equal(
    await kindOf(clientOf(missing).client.setDisableUntil('a', 0)),
    ERROR_KINDS.NOT_FOUND,
  );
  assert.equal(
    await kindOf(clientOf({ status: 200, body: '<html>' }).client.getProfiles()),
    ERROR_KINDS.HTTP,
  );
  assert.equal(
    await kindOf(clientOf(reply(200, { body: {}, success: true })).client.getProfiles()),
    ERROR_KINDS.HTTP,
  );
  assert.equal(await kindOf(new ControlDClient({ token: '' }).getProfiles()), ERROR_KINDS.AUTH);
});

test('the pause is a form PUT with disable_ttl in seconds', async () => {
  const api = new FakeControlD();
  const { client, calls } = clientOf((url, options) => api.handle(url, options));
  await client.setDisableUntil('52wtfl4k', 1764930000.7);
  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].url, 'https://api.controld.com/profiles/52wtfl4k');
  assert.equal(calls[0].headers['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(calls[0].body, 'disable_ttl=1764930000');
  assert.equal(api.disableTtl['52wtfl4k'], 1764930000);
});

test('the analytics host: only under analytics.controld.com', () => {
  assert.equal(analyticsUrl('europe'), 'https://europe.analytics.controld.com');
  assert.equal(analyticsUrl('us-east1-org01'), 'https://us-east1-org01.analytics.controld.com');
  assert.equal(
    analyticsUrl('https://europe.analytics.controld.com/'),
    'https://europe.analytics.controld.com',
  );
  for (const bad of ['evil.example/x', 'a.b', 'europe.analytics.controld.com.evil.net', '', null]) {
    assert.equal(analyticsUrl(bad), null, String(bad));
  }
});

test('the count query names the window, the action and the profile', async () => {
  const { client, calls } = clientOf(reply(200, fixture('statistic-count')));
  const count = await client.countQueries('https://europe.analytics.controld.com', {
    profileId: '52wtfl4k',
    start: Date.UTC(2026, 3, 7),
    end: Date.UTC(2026, 3, 8),
    action: 0,
  });
  assert.equal(count, 9950);
  const url = new URL(calls[0].url);
  assert.equal(url.pathname, '/v2/statistic/count');
  assert.equal(url.searchParams.get('startTime'), '2026-04-07T00:00:00.000Z');
  assert.equal(url.searchParams.get('action[]'), '0');
  assert.equal(url.searchParams.get('profileId'), '52wtfl4k');
});

test('reading the profiles: the pause when reported, in seconds or as a string', () => {
  const [home, kids] = parseProfiles(fixture('profiles').body.profiles);
  assert.deepEqual(home, { id: '52wtfl4k', name: 'Home', disabledUntil: null });
  assert.equal(kids.name, 'Kids');
  const read = parseProfiles([
    { PK: 'a', name: 'A', disable_ttl: 1764930000 },
    { PK: 'b', name: 'B', disable_ttl: '0' },
    { PK: 'c', name: ' ', disable: { ttl: 1764930000 } },
    { PK: 'bad id!', name: 'X' },
    null,
  ]);
  assert.deepEqual(read, [
    { id: 'a', name: 'A', disabledUntil: 1764930000000 },
    { id: 'b', name: 'B', disabledUntil: 0 },
    { id: 'c', name: 'c', disabledUntil: 1764930000000 },
  ]);
});

test('devices per profile: active ones, first and second profile', () => {
  const counts = countDevices(fixture('devices').body.devices);
  assert.deepEqual(Object.fromEntries(counts), { '52wtfl4k': 2, '44wtfuyd': 2 });
});

test('choosing the profiles: names in any case, ids, unknown entries', () => {
  const profiles = parseProfiles(fixture('profiles').body.profiles);
  assert.equal(selectProfiles(profiles, []).selected.length, 2);
  const { selected, unknown } = selectProfiles(profiles, ['HOME', '44wtfuyd', 'Office']);
  assert.deepEqual(
    selected.map((p) => p.id),
    ['52wtfl4k', '44wtfuyd'],
  );
  assert.deepEqual(unknown, ['Office']);
});
