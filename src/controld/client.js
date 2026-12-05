// -----------------------------------------------------------------------------
// Control D API client (https://docs.controld.com/reference).
//
// Authentication: an API token from the Control D dashboard (Preferences →
// API), sent as `Authorization: Bearer`. A "Read" token is enough to follow
// the profiles; pausing one needs a "Write" token.
//
// Every answer is JSON: `{ body, success: true }`, or
// `{ body: [], success: false, error: { message, code } }`. A missing or
// refused token is an HTTP 400 with code 40001 (checked against the real API,
// test/fixtures/controld/real/), not a 401.
//
// The statistics come from the analytics host of the account
// (`https://<stats_endpoint>.analytics.controld.com`, `stats_endpoint` read
// from GET /users), `GET /v2/statistic/count`. That host is not in the
// official reference: its shape is the one read by the Home Assistant custom
// integration ccpk1/controld-manager-ha. The token is only ever sent to
// api.controld.com and to a host under analytics.controld.com.
// -----------------------------------------------------------------------------

import { httpRequest } from './http.js';

export const API_URL = 'https://api.controld.com';

export const ERROR_KINDS = Object.freeze({
  UNREACHABLE: 'unreachable', // no answer, timeout, or Control D failing (5xx)
  AUTH: 'auth', // token missing, refused or revoked
  DENIED: 'denied', // a write refused: most likely a read-only token
  NOT_FOUND: 'not_found', // the profile no longer exists
  RATE_LIMIT: 'rate_limit', // HTTP 429
  HTTP: 'http', // any other error
});

// The `action[]` codes of the analytics counts: blocked, bypassed (allowed),
// redirected, redirected to a local address. Their sum is every query.
export const QUERY_ACTIONS = Object.freeze({
  BLOCKED: 0,
  BYPASSED: 1,
  REDIRECTED: 2,
  REDIRECTED_LOCAL: 3,
});

const AUTH_CODE = 40001;

export class ControlDError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message English, for the logs (never contains a secret)
   * @param {object} [extra] { status, code }
   */
  constructor(kind, message, extra = {}) {
    super(message);
    this.name = 'ControlDError';
    this.kind = kind;
    Object.assign(this, extra);
  }
}

// Server messages are logged: short, on one line.
const shortMessage = (text) =>
  typeof text === 'string' && text.trim()
    ? text.replace(/\s+/g, ' ').trim().slice(0, 160)
    : 'unknown error';

/**
 * The analytics base URL of an account, from its `stats_endpoint`
 * (`europe`, `us-east1-org01`…), null when it is not one Control D hosts.
 * @param {unknown} statsEndpoint
 */
export function analyticsUrl(statsEndpoint) {
  if (typeof statsEndpoint !== 'string') {
    return null;
  }
  const value = statsEndpoint
    .trim()
    .toLowerCase()
    .replace(/^https:\/\//, '')
    .replace(/\/+$/, '');
  const host = value.endsWith('.analytics.controld.com')
    ? value
    : `${value}.analytics.controld.com`;
  return /^[a-z0-9-]+\.analytics\.controld\.com$/.test(host) ? `https://${host}` : null;
}

function networkError(err) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
    return new ControlDError(ERROR_KINDS.UNREACHABLE, 'Timed out');
  }
  const code = err?.cause?.code ?? err?.code;
  return new ControlDError(
    ERROR_KINDS.UNREACHABLE,
    code ? String(code) : shortMessage(err?.message),
  );
}

export class ControlDClient {
  /**
   * @param {object} options
   * @param {string} options.token API token
   * @param {Function} [options.request] HTTP seam (src/controld/http.js)
   */
  constructor({ token, request = httpRequest }) {
    this.token = token;
    this.request = request;
  }

  /**
   * @param {string} url
   * @param {object} [options] { method, form, write }
   * @returns {Promise<object>} the parsed answer
   */
  async call(url, { method = 'GET', form, write = false } = {}) {
    if (!this.token) {
      throw new ControlDError(ERROR_KINDS.AUTH, 'No API token');
    }
    const headers = { authorization: `Bearer ${this.token}`, accept: 'application/json' };
    let body;
    if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(form).toString();
    }
    let response;
    try {
      response = await this.request(url, { method, headers, body });
    } catch (err) {
      throw networkError(err);
    }
    const { status } = response;
    let json;
    try {
      json = JSON.parse(response.body);
    } catch {
      json = null;
    }
    const where = `${method} ${new URL(url).pathname}`;
    const error = json && typeof json === 'object' ? json.error : null;
    const message = `${where}: HTTP ${status}${error?.message ? `, ${shortMessage(error.message)}` : ''}`;
    const extra = { status, code: error?.code };
    if (status === 429) {
      throw new ControlDError(ERROR_KINDS.RATE_LIMIT, message, extra);
    }
    if (status >= 500) {
      throw new ControlDError(ERROR_KINDS.UNREACHABLE, message, extra);
    }
    if (status === 403 || (write && (status === 401 || error?.code === AUTH_CODE))) {
      // The answer of Control D to a Read token writing is not recorded yet:
      // a 403, or the session error of a refused token. On a write, the
      // token just worked for the reads: read-only it most likely is.
      throw new ControlDError(ERROR_KINDS.DENIED, message, extra);
    }
    if (status === 401 || error?.code === AUTH_CODE) {
      throw new ControlDError(ERROR_KINDS.AUTH, message, extra);
    }
    if (status === 404 && write) {
      throw new ControlDError(ERROR_KINDS.NOT_FOUND, message, extra);
    }
    if (status >= 300 || !json || typeof json !== 'object' || json.success === false) {
      throw new ControlDError(ERROR_KINDS.HTTP, message, extra);
    }
    return json;
  }

  async list(path, key) {
    const json = await this.call(`${API_URL}${path}`);
    const list = json.body?.[key];
    if (!Array.isArray(list)) {
      throw new ControlDError(ERROR_KINDS.HTTP, `GET ${path}: no "${key}" list in the answer`);
    }
    return list;
  }

  /** GET /profiles: the profiles of the account. */
  getProfiles() {
    return this.list('/profiles', 'profiles');
  }

  /** GET /devices: the Control D devices (endpoints) and their profiles. */
  getDevices() {
    return this.list('/devices', 'devices');
  }

  /** GET /users: the account, with its `stats_endpoint`. */
  async getUser() {
    const json = await this.call(`${API_URL}/users`);
    return json.body && typeof json.body === 'object' ? json.body : {};
  }

  /**
   * PUT /profiles/{id} with `disable_ttl`: pause the profile until this Unix
   * time in seconds, or end a pause with 0.
   */
  async setDisableUntil(profileId, ttlSeconds) {
    const json = await this.call(`${API_URL}/profiles/${encodeURIComponent(profileId)}`, {
      method: 'PUT',
      form: { disable_ttl: String(Math.max(0, Math.floor(ttlSeconds))) },
      write: true,
    });
    return json.body;
  }

  /**
   * GET /v2/statistic/count on the analytics host: queries of one profile
   * with this action between two instants.
   * @param {string} baseUrl analyticsUrl(...)
   * @param {{ profileId: string, start: number, end: number, action: number }} query
   * @returns {Promise<number>}
   */
  async countQueries(baseUrl, { profileId, start, end, action }) {
    const params = new URLSearchParams({
      startTime: new Date(start).toISOString(),
      endTime: new Date(end).toISOString(),
      'action[]': String(action),
      profileId,
    });
    const json = await this.call(`${baseUrl}/v2/statistic/count?${params}`);
    const count = json.body?.count;
    if (!Number.isInteger(count) || count < 0) {
      throw new ControlDError(ERROR_KINDS.HTTP, 'GET /v2/statistic/count: no count in the answer');
    }
    return count;
  }
}
