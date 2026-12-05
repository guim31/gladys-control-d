// -----------------------------------------------------------------------------
// An in-memory Control D behind the `request` seam of the client
// (src/controld/http.js), faithful to the official API reference and to the
// answers of the real API recorded in test/fixtures/controld/: the bearer
// token (a refused one is an HTTP 400 with code 40001), GET /profiles,
// /devices and /users, PUT /profiles/{id} with `disable_ttl`, the analytics
// host and its counts, a read-only token, rate limiting, a network cut.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

export const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/controld/${name}.json`, import.meta.url), 'utf8'));

export const TOKEN = 'api.token-of-test';
export const API_HOST = 'api.controld.com';
export const ANALYTICS_HOST = 'europe.analytics.controld.com';

const json = (status, body) => ({ status, body: JSON.stringify(body) });

export class FakeControlD {
  /**
   * @param {object} [options]
   * @param {string} [options.token] the accepted API token
   * @param {boolean} [options.readOnly] the token may not write
   * @param {boolean} [options.reportPause] GET /profiles reports `disable_ttl`
   * @param {boolean} [options.analytics] the analytics host answers
   * @param {() => number} [options.now] clock for the pauses
   */
  constructor({
    token = TOKEN,
    readOnly = false,
    reportPause = true,
    analytics = true,
    now = () => Date.now(),
  } = {}) {
    this.token = token;
    this.readOnly = readOnly;
    this.reportPause = reportPause;
    this.analytics = analytics;
    this.now = now;
    this.online = true;
    this.rateLimited = false;
    this.profiles = fixture('profiles').body.profiles;
    this.devices = fixture('devices').body.devices;
    this.user = fixture('users').body;
    /** Pause end per profile, Unix seconds (0: none). */
    this.disableTtl = {};
    /** Counts per profile id, per action code. */
    this.counts = {
      '52wtfl4k': { 0: 9950, 1: 72318, 2: 0, 3: 12 },
      '44wtfuyd': { 0: 3100, 1: 20400, 2: 5, 3: 0 },
    };
    this.requests = [];
  }

  /** A pause set from the Control D dashboard. */
  pauseFor(profileId, minutes) {
    this.disableTtl[profileId] = Math.floor(this.now() / 1000) + minutes * 60;
  }

  resumeNow(profileId) {
    this.disableTtl[profileId] = 0;
  }

  currentProfiles() {
    return this.profiles.map((profile) => {
      if (!this.reportPause) {
        return profile;
      }
      const ttl = this.disableTtl[profile.PK] ?? 0;
      return { ...profile, disable_ttl: ttl > this.now() / 1000 ? ttl : 0 };
    });
  }

  /** The `request` function given to the client. */
  handle(url, { method = 'GET', headers = {}, body } = {}) {
    const target = new URL(url);
    this.requests.push({
      method,
      host: target.host,
      path: target.pathname,
      query: target.searchParams,
      headers,
      body,
    });
    if (!this.online) {
      throw Object.assign(new TypeError('fetch failed'), {
        cause: { code: 'ENOTFOUND' },
      });
    }
    if (this.rateLimited) {
      return json(429, { success: false, error: { message: 'Too many requests', code: 429 } });
    }
    if (target.host === ANALYTICS_HOST) {
      return this.handleAnalytics(target, headers);
    }
    if (target.host !== API_HOST) {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    }
    if (!headers.authorization) {
      return json(400, fixture('real/no-session-token'));
    }
    if (headers.authorization !== `Bearer ${this.token}`) {
      return json(400, fixture('real/invalid-session'));
    }
    const path = target.pathname;
    if (method === 'GET' && path === '/profiles') {
      return json(200, { body: { profiles: this.currentProfiles() }, success: true });
    }
    if (method === 'GET' && path === '/devices') {
      return json(200, { body: { devices: this.devices }, success: true });
    }
    if (method === 'GET' && path === '/users') {
      return json(200, { body: this.user, success: true });
    }
    const match = path.match(/^\/profiles\/([^/]+)$/);
    if (method === 'PUT' && match) {
      if (this.readOnly) {
        return json(403, {
          body: [],
          success: false,
          error: { message: 'This API token is read only.', code: 40301 },
        });
      }
      const profile = this.profiles.find((p) => p.PK === match[1]);
      if (!profile) {
        return json(404, {
          body: [],
          success: false,
          error: { message: 'Not found', code: 40400 },
        });
      }
      const form = new URLSearchParams(body ?? '');
      if (headers['content-type'] !== 'application/x-www-form-urlencoded') {
        return json(400, { body: [], success: false, error: { message: 'Bad form', code: 40000 } });
      }
      this.disableTtl[profile.PK] = Number(form.get('disable_ttl'));
      return json(200, {
        body: { profiles: [{ PK: profile.PK, updated: 1764317000, name: profile.name }] },
        success: true,
        message: 'Profile updated',
      });
    }
    return json(404, { body: [], success: false, error: { message: 'Not found', code: 40400 } });
  }

  handleAnalytics(target, headers) {
    if (headers.authorization !== `Bearer ${this.token}`) {
      return json(401, fixture('real/analytics-invalid-token'));
    }
    if (!this.analytics || target.pathname !== '/v2/statistic/count') {
      return json(404, { success: false, error: { message: 'Not found', code: 404 } });
    }
    const profileId = target.searchParams.get('profileId');
    const action = target.searchParams.get('action[]');
    const count = this.counts[profileId]?.[action] ?? 0;
    return json(200, {
      body: {
        count,
        startTime: target.searchParams.get('startTime'),
        endTime: target.searchParams.get('endTime'),
      },
    });
  }
}
