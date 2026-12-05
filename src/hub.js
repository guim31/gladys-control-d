// -----------------------------------------------------------------------------
// The Control D hub: the account of the API token, one record per followed
// profile, read on a timer of the container (the interval of the
// configuration), its states published to Gladys when they change, its scene
// events fired on transitions, and the pause commands of the switch, the
// widget and the scene actions.
//
// Gladys never polls these devices (should_poll: false): the interval goes up
// to 10 minutes, beyond the fixed list of the core scheduler, and the scene
// events must fire even for a profile whose device was not added.
//
// Pauses: when the API does not report the end of a pause in GET /profiles
// (src/controld/model.js), the end of the pauses asked by Gladys is kept
// under /data, so the switch stays off until then, across restarts.
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { ERROR_KINDS, ControlDClient, QUERY_ACTIONS, analyticsUrl } from './controld/client.js';
import { countDevices, parseProfiles, selectProfiles } from './controld/model.js';
import {
  FEATURE_KEYS,
  blockedPercent,
  buildDevice,
  deviceIds,
  featureValues,
  profileDeviceName,
  profileIdOf,
} from './devices.js';
import {
  ACTION_TEXT,
  ActionFailure,
  CONNECTION_TEXT,
  ERROR_TEXT,
  REPORT_TEXT,
  STATS_TEXT,
  inEveryLanguage,
  labelled,
  pick,
} from './texts.js';

const logger = createLogger({ name: 'controld-hub' });

export const WIDGET_KEY = 'controld';

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  PAUSED: 'filtering_paused',
  RESUMED: 'filtering_resumed',
});

// Who changed the filtering (`origin` filter and variable of the triggers).
export const ORIGINS = Object.freeze({
  GLADYS: 'gladys', // the switch, the widget or a scene action
  CONTROLD: 'controld', // anything else: the Control D dashboard, an app
  TIMER: 'timer', // the end of a pause
});

export const HUB_TIMINGS = {
  // The statistics (four counts per profile on the analytics host) are read
  // this often at most, whatever the refresh interval.
  statsMs: 15 * 60_000,
  // The account (its analytics host) is read again this often.
  userMs: 6 * 60 * 60_000,
  // An unchanged value is published again this often, so Gladys never shows
  // it as stale ("no recent value" after 48 h).
  heartbeatMs: 6 * 60 * 60_000,
  // Statistics this fresh are reused by the scene action and the test.
  statsFreshMs: 60_000,
  // Read again this long after a pause ends, to publish the resume promptly.
  pauseEndSlackMs: 5_000,
};

export const STATS_WINDOW_MS = 24 * 60 * 60_000;

// Longest pause accepted from a scene or the widget: one day.
export const MAX_PAUSE_MINUTES = 1440;
export const DEFAULT_PAUSE_MINUTES = 15;

/** Minutes of a pause typed in a scene: a number, or a string ("5", "2,5"). */
export function parseMinutes(raw, fallback = DEFAULT_PAUSE_MINUTES) {
  const number =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim() !== ''
        ? Number(raw.trim().replace(',', '.'))
        : NaN;
  if (!Number.isFinite(number) || number <= 0) {
    return fallback;
  }
  return Math.min(MAX_PAUSE_MINUTES, Math.max(1, Math.round(number)));
}

const object = (value) => (value && typeof value === 'object' ? value : {});

export class ControlDHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} options.store persistence (src/store.js)
   * @param {Function} [options.request] HTTP seam (src/controld/http.js)
   * @param {boolean} [options.timers] periodic timers (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, store, request, timers = true, timings, now }) {
    this.gladys = gladys;
    this.store = store;
    this.request = request;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.config = null;
    this.client = null;
    /** @type {Map<string, object>} followed profiles, by id */
    this.records = new Map();
    this.unknownProfiles = [];
    this.account = { error: null, reachable: null, statsBase: null, userAt: 0 };
    this.stats = { at: 0, error: null };
    this.saved = { pauses: {} };
    this.published = null;
    this.widgetKey = null;
    this.transports = new Map();
    this.connection = null;
    this.polling = null;
    this.pollTimer = null;
    this.pauseTimer = null;
    this.stopped = false;
    /** Problems already logged, by key: repeats go to debug. */
    this.warned = new Set();
  }

  // --- Logs ------------------------------------------------------------------
  // Info keeps the lifecycle only (connected, lost, back, user commands). A
  // problem that repeats every cycle is logged once, then at debug until it
  // clears. LOG_LEVEL=debug shows everything.

  problem(key, message, err, level = 'warn') {
    const args = err === undefined ? [message] : [message, err];
    if (this.warned.has(key)) {
      logger.debug(...args);
      return;
    }
    this.warned.add(key);
    logger[level](...args);
  }

  resolved(key, message) {
    if (this.warned.delete(key) && message) {
      logger.info(message);
    }
  }

  get language() {
    return this.config?.language ?? 'en';
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    const saved = object(await this.store.load());
    this.saved = { pauses: object(saved.pauses) };
    await this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.transports.clear();
    this.connection = null;
    this.published = null;
    await this.reconfigure(config);
    for (const record of this.records.values()) {
      await this.publishStates(record, { force: true });
    }
  }

  async reconfigure(config) {
    const previous = this.config;
    this.config = config;
    if (!this.client || previous?.token !== config.token) {
      this.client = config.token
        ? new ControlDClient({ token: config.token, request: this.request })
        : null;
      this.account = { error: null, reachable: null, statsBase: null, userAt: 0 };
      this.stats = { at: 0, error: null };
      // Another account, maybe: its profiles are read afresh.
      this.records = new Map();
      this.unknownProfiles = [];
      this.transports.clear();
    }
    if (previous && previous.statistics !== config.statistics) {
      this.stats = { at: 0, error: null };
    }
    // New names, statistics on or off: the devices are published again.
    this.published = null;
    await this.pollAll({ stats: true });
    this.schedulePoll();
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    clearTimeout(this.pauseTimer);
    await this.store.flush();
  }

  schedulePoll() {
    clearTimeout(this.pollTimer);
    if (!this.timersEnabled || this.stopped || !this.client) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        await this.pollAll();
        this.resolved('poll');
      } catch (err) {
        this.problem('poll', 'Poll failed', err, 'error');
      }
      this.schedulePoll();
    }, this.config.pollIntervalMs);
  }

  /** A pause ends on its own: read again right after, not at the next interval. */
  schedulePauseEnd() {
    clearTimeout(this.pauseTimer);
    if (!this.timersEnabled || this.stopped) {
      return;
    }
    const ends = [...this.records.values()]
      .map((record) =>
        record.snapshot.filtering === 'paused' ? record.snapshot.pausedUntil : null,
      )
      .filter((end) => typeof end === 'number' && end > 0);
    if (ends.length === 0) {
      return;
    }
    const delay = Math.max(0, Math.min(...ends) - this.now()) + this.timings.pauseEndSlackMs;
    if (delay >= this.config.pollIntervalMs) {
      return; // the regular poll comes first
    }
    this.pauseTimer = setTimeout(() => {
      this.pollAll()
        .then(() => this.resolved('pause-end'))
        .catch((err) => this.problem('pause-end', 'Pause end check failed', err, 'error'));
    }, delay);
    this.pauseTimer.unref?.();
  }

  // --- Devices -----------------------------------------------------------------

  options() {
    return { language: this.language, statistics: this.config.statistics };
  }

  async publishDevices() {
    const profiles = [...this.records.values()].map((record) => record.profile);
    const key = JSON.stringify([profiles, this.options()]);
    if (key === this.published) {
      return;
    }
    try {
      // Even an empty list: the Discovery tab then shows no stale profile.
      await this.gladys.publishDiscoveredDevices(
        profiles.map((profile) => buildDevice(this.gladys, profile, this.options())),
      );
      this.published = key;
      this.resolved('discovery');
    } catch (err) {
      this.problem('discovery', `Discovery refused: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab: read the API, publish the devices again. */
  async rediscover() {
    this.published = null;
    await this.pollAll();
  }

  /** The user added a device: its states sent before were dropped by Gladys. */
  async onDeviceCreated(device) {
    const record = this.records.get(profileIdOf(this.gladys, device.external_id));
    if (record) {
      await this.publishStates(record, { force: true });
    }
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  /** The name shown for a profile: the one given in Gladys, else the proposed one. */
  profileName(record) {
    const externalId = deviceIds(this.gladys, record.profile.id).device;
    const device = (this.gladys.devices ?? []).find((d) => d.external_id === externalId);
    return device?.name || profileDeviceName(record.profile);
  }

  // --- Reading the API -----------------------------------------------------------

  /** Read the account now. Concurrent calls share the read. */
  pollAll({ stats = false } = {}) {
    if (this.polling) {
      return this.polling.then(() => (stats ? this.pollAll({ stats }) : undefined));
    }
    this.polling = this.read({ stats }).finally(() => {
      this.polling = null;
    });
    return this.polling;
  }

  /** Gladys asks for a refresh (onPoll): read the account now. */
  async pollDevice() {
    await this.pollAll();
  }

  async read({ stats }) {
    if (!this.client) {
      this.records.clear();
      await this.publishDevices();
      await this.afterChanges();
      return;
    }
    const generation = this.generations();
    let profiles;
    let devices;
    try {
      [profiles, devices] = await Promise.all([
        this.client.getProfiles(),
        this.client.getDevices().catch((err) => err),
      ]);
    } catch (err) {
      if (!err.kind) {
        throw err;
      }
      // After a token change the list is empty: no stale profile to add.
      await this.publishDevices();
      await this.applyFailure(err);
      return;
    }
    if (devices instanceof Error) {
      if (!devices.kind) {
        throw devices;
      }
      // The counts stay as they were: a blip must not flap the feature.
      this.problem('devices', `Devices not read: ${devices.message}`);
      devices = null;
    } else {
      this.resolved('devices', 'Control D devices read again');
    }
    await this.applySuccess(
      parseProfiles(profiles),
      devices ? countDevices(devices) : null,
      generation,
    );
    if (this.config.statistics && (stats || this.now() - this.stats.at >= this.timings.statsMs)) {
      await this.readStatistics();
    }
    await this.afterChanges();
  }

  generations() {
    return new Map([...this.records].map(([id, record]) => [id, record.generation]));
  }

  async applySuccess(profiles, counts, generation) {
    if (this.account.error || this.account.reachable === null) {
      logger.info(this.account.error ? 'Control D answers again' : 'Connected to Control D');
    }
    this.account.error = null;
    this.account.reachable = true;

    const { selected, unknown } = selectProfiles(profiles, this.config.profiles);
    if (unknown.join() !== this.unknownProfiles.join() && unknown.length) {
      logger.warn(`Profiles not found in the account: ${unknown.join(', ')}`);
    }
    this.unknownProfiles = unknown;

    const now = this.now();
    const kept = new Map();
    for (const profile of selected) {
      const record = this.records.get(profile.id) ?? this.newRecord(profile);
      record.profile = { id: profile.id, name: profile.name };
      const next = {
        ...record.snapshot,
        ...this.filteringOf(profile, now),
        devices: counts ? (counts.get(profile.id) ?? 0) : record.snapshot.devices,
      };
      if (generation.has(profile.id) && generation.get(profile.id) !== record.generation) {
        // A command changed the filtering while this read was running: its
        // answer is newer than the profiles read here.
        next.filtering = record.snapshot.filtering;
        next.pausedUntil = record.snapshot.pausedUntil;
      }
      await this.filteringTransition(record, next);
      record.snapshot = next;
      kept.set(profile.id, record);
    }
    this.records = kept;
    await this.publishDevices();
    for (const record of this.records.values()) {
      await this.publishStates(record);
    }
    this.schedulePauseEnd();
  }

  newRecord(profile) {
    return {
      profile,
      snapshot: { filtering: null, pausedUntil: null, devices: null, stats: null },
      pausedAt: null,
      generation: 0,
    };
  }

  /** Paused or not: the API when it says, else the pause Gladys asked for. */
  filteringOf(profile, now) {
    const local = Number(this.saved.pauses[profile.id]) || 0;
    if (profile.disabledUntil !== null) {
      if (local && profile.disabledUntil <= now) {
        this.forgetPause(profile.id); // the API says it is over
      }
      return profile.disabledUntil > now
        ? { filtering: 'paused', pausedUntil: profile.disabledUntil }
        : { filtering: 'enabled', pausedUntil: null };
    }
    if (local > now) {
      return { filtering: 'paused', pausedUntil: local };
    }
    if (local) {
      this.forgetPause(profile.id);
    }
    return { filtering: 'enabled', pausedUntil: null };
  }

  rememberPause(profileId, until) {
    this.saved.pauses[profileId] = until;
    this.store.save(this.saved);
  }

  forgetPause(profileId) {
    if (profileId in this.saved.pauses) {
      delete this.saved.pauses[profileId];
      this.store.save(this.saved);
    }
  }

  async readStatistics() {
    const records = [...this.records.values()];
    try {
      if (!this.account.statsBase || this.now() - this.account.userAt >= this.timings.userMs) {
        const user = await this.client.getUser();
        this.account.userAt = this.now();
        this.account.statsBase = analyticsUrl(user.stats_endpoint ?? user.org?.stats_endpoint);
      }
      if (!this.account.statsBase) {
        throw Object.assign(new Error('The account has no analytics endpoint'), {
          kind: ERROR_KINDS.HTTP,
        });
      }
      const end = this.now();
      const start = end - STATS_WINDOW_MS;
      const results = await Promise.all(
        records.map(async (record) => {
          const counts = await Promise.all(
            Object.values(QUERY_ACTIONS).map((action) =>
              this.client.countQueries(this.account.statsBase, {
                profileId: record.profile.id,
                start,
                end,
                action,
              }),
            ),
          );
          return { record, counts };
        }),
      );
      for (const { record, counts } of results) {
        record.snapshot = {
          ...record.snapshot,
          stats: { queries: counts.reduce((a, b) => a + b, 0), blocked: counts[0] },
        };
        await this.publishStates(record);
      }
      this.stats = { at: this.now(), okAt: this.now(), error: null };
      this.resolved('stats', 'Control D statistics read again');
    } catch (err) {
      if (!err.kind) {
        throw err;
      }
      // Tried again at the next statistics time, not at every reading.
      const okAt = this.stats.okAt ?? 0;
      this.stats = { at: this.now(), okAt, error: err.kind };
      this.problem('stats', `Statistics not read: ${err.message}`);
      if (this.now() - okAt >= 2 * this.timings.statsMs) {
        // Too old to show: no more heartbeat for them, Gladys then shows
        // them as stale instead of old figures as current.
        for (const record of records) {
          record.snapshot = { ...record.snapshot, stats: null };
        }
      }
    }
  }

  async applyFailure(err) {
    const wasError = this.account.error?.kind;
    this.account.error = { kind: err.kind, message: err.message };
    this.account.reachable = false;
    if (wasError !== err.kind) {
      logger.warn(`Control D: ${err.message}`);
    } else {
      logger.debug(`Control D: ${err.message} (again)`);
    }
    await this.afterChanges();
  }

  /** Fire the trigger of a change; `gladys` for a command, else read from Control D. */
  async filteringTransition(record, next, { gladys = false } = {}) {
    const before = record.snapshot.filtering;
    const now = this.now();
    if (!['enabled', 'paused'].includes(before) || before === next.filtering) {
      return;
    }
    const own = gladys;
    if (next.filtering === 'paused') {
      record.pausedAt = now;
      await this.fire(TRIGGERS.PAUSED, record, {
        origin: own ? ORIGINS.GLADYS : ORIGINS.CONTROLD,
        duration_minutes: next.pausedUntil ? Math.ceil((next.pausedUntil - now) / 60_000) : 0,
      });
    } else {
      const previousEnd = record.snapshot.pausedUntil;
      const timerEnded = previousEnd !== null && now >= previousEnd - this.timings.pauseEndSlackMs;
      await this.fire(TRIGGERS.RESUMED, record, {
        origin: own ? ORIGINS.GLADYS : timerEnded ? ORIGINS.TIMER : ORIGINS.CONTROLD,
        paused_minutes: record.pausedAt === null ? 0 : Math.round((now - record.pausedAt) / 60_000),
      });
      record.pausedAt = null;
    }
  }

  async fire(key, record, data) {
    try {
      await this.gladys.publishSceneEvent(key, {
        device: deviceIds(this.gladys, record.profile.id).device,
        profile: this.profileName(record),
        ...data,
      });
      this.resolved('scene-event');
    } catch (err) {
      this.problem('scene-event', `Scene event ${key} refused: ${err.message}`);
    }
  }

  // --- Publishing to Gladys ----------------------------------------------------------

  async publishStates(record, { force = false } = {}) {
    const states = featureValues(this.gladys, record.profile.id, record.snapshot, this.options())
      .filter(({ value }) => value !== null)
      .map(({ externalId, value }) => ({ device_feature_external_id: externalId, state: value }));
    try {
      // The SDK keeps the last value per feature: only changes leave, plus
      // the heartbeat. A forced publication forgets them first.
      if (force) {
        this.gladys.forgetPublishedStates(deviceIds(this.gladys, record.profile.id).device);
      }
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      this.resolved('states');
    } catch (err) {
      this.problem('states', `States of profile ${record.profile.id} refused: ${err.message}`);
    }
  }

  /** Transports, status, and a widget refresh when what it shows changed. */
  async afterChanges(force = false) {
    await this.publishTransports();
    await this.publishConnectionStatus();
    const key = JSON.stringify([
      this.account.error?.kind ?? null,
      [...this.records.values()].map((record) => [
        record.profile,
        record.snapshot.filtering,
        record.snapshot.pausedUntil,
        record.snapshot.devices,
        record.snapshot.stats,
      ]),
    ]);
    if (force || key !== this.widgetKey) {
      this.widgetKey = key;
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  async publishTransports() {
    if (this.account.reachable === null) {
      return;
    }
    const transport = this.account.reachable
      ? DEVICE_TRANSPORTS.CLOUD
      : DEVICE_TRANSPORTS.UNREACHABLE;
    const entries = [];
    for (const record of this.records.values()) {
      const externalId = deviceIds(this.gladys, record.profile.id).device;
      if (this.transports.get(externalId) !== transport) {
        entries.push({ external_id: externalId, transport });
      }
    }
    if (entries.length === 0) {
      return;
    }
    try {
      await this.gladys.publishTransports(entries);
      for (const entry of entries) {
        this.transports.set(entry.external_id, entry.transport);
      }
      this.resolved('transports');
    } catch (err) {
      this.problem('transports', `Transports refused: ${err.message}`);
    }
  }

  connectionStatus() {
    if (!this.client) {
      return { connected: false, message: CONNECTION_TEXT.noToken };
    }
    if (this.account.error) {
      return {
        connected: false,
        message: inEveryLanguage((language) =>
          labelled('Control D', pick(ERROR_TEXT[this.account.error.kind], language), language),
        ),
      };
    }
    if (this.account.reachable && this.records.size === 0 && this.config.profiles.length) {
      return { connected: false, message: CONNECTION_TEXT.noProfile };
    }
    return { connected: true };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    if (this.account.reachable === null && status.connected) {
      return;
    }
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.resolved('connection-status');
    } catch (err) {
      this.problem('connection-status', `Connection status refused: ${err.message}`);
    }
  }

  // --- Commands --------------------------------------------------------------------------

  /**
   * The profiles a command targets: one device, or every followed profile.
   * @param {string|null|undefined} deviceExternalId
   */
  targets(deviceExternalId) {
    if (!this.client) {
      throw new ActionFailure(ACTION_TEXT.noToken);
    }
    if (this.records.size === 0 && this.account.error) {
      // Nothing read yet: say why rather than "no profile".
      throw new ActionFailure(this.connectionStatus().message);
    }
    if (!deviceExternalId) {
      if (this.records.size === 0) {
        throw new ActionFailure(ACTION_TEXT.noProfile);
      }
      return [...this.records.values()];
    }
    const record = this.records.get(profileIdOf(this.gladys, deviceExternalId));
    if (!record) {
      throw new ActionFailure(ACTION_TEXT.unknownProfile);
    }
    return [record];
  }

  /** Run `command` on each targeted profile; resolves with those that accepted. */
  async onProfiles(deviceExternalId, describe, command) {
    const records = this.targets(deviceExternalId);
    if (!this.config.allowPause) {
      throw new ActionFailure(ACTION_TEXT.pauseOff);
    }
    const results = await Promise.all(
      records.map(async (record) => {
        try {
          await command(record);
          logger.info(`Profile ${record.profile.id}: ${describe}`);
          return record;
        } catch (err) {
          if (!err.kind) {
            throw err;
          }
          logger.warn(`Profile ${record.profile.id}: ${describe} failed: ${err.message}`);
          return err;
        }
      }),
    );
    const failed = records
      .map((record, index) => ({ record, err: results[index] }))
      .filter(({ err }) => err instanceof Error);
    // Silence says something about the account; a refused write does not
    // (the next read tells whether the token itself is refused).
    const silence = failed.find(({ err }) => err.kind === ERROR_KINDS.UNREACHABLE);
    if (silence) {
      await this.applyFailure(silence.err);
    }
    await this.afterChanges(true);
    this.schedulePauseEnd();
    if (failed.length > 0) {
      // Even when other profiles accepted: Gladys shows it in red, with the
      // profiles that refused and why.
      throw new ActionFailure(
        inEveryLanguage((language) =>
          failed
            .map(({ record, err }) =>
              labelled(this.profileName(record), pick(ERROR_TEXT[err.kind], language), language),
            )
            .join(' · ')
            .slice(0, 200),
        ),
      );
    }
    return results;
  }

  /** Apply a filtering state answered by a command, without waiting for the next read. */
  async applyFiltering(record, filtering, pausedUntil) {
    record.generation += 1;
    const next = { ...record.snapshot, filtering, pausedUntil };
    await this.filteringTransition(record, next, { gladys: true });
    record.snapshot = next;
    await this.publishStates(record);
  }

  /** Pause the filtering of the targeted profiles; resolves with their number. */
  async pause(deviceExternalId, minutes) {
    const done = await this.onProfiles(
      deviceExternalId,
      `filtering paused for ${minutes} min`,
      async (record) => {
        const until = this.now() + minutes * 60_000;
        await this.client.setDisableUntil(record.profile.id, until / 1000);
        this.rememberPause(record.profile.id, until);
        await this.applyFiltering(record, 'paused', until);
      },
    );
    return done.length;
  }

  /** Resume the filtering of the targeted profiles (ends a pause). */
  async resume(deviceExternalId) {
    const done = await this.onProfiles(deviceExternalId, 'filtering resumed', async (record) => {
      await this.client.setDisableUntil(record.profile.id, 0);
      this.forgetPause(record.profile.id);
      await this.applyFiltering(record, 'enabled', null);
    });
    return done.length;
  }

  /** The filtering switch of a device. */
  async setValue(device, feature, value) {
    const profileId = profileIdOf(this.gladys, device.external_id);
    if (
      profileId === null ||
      feature.external_id !== deviceIds(this.gladys, profileId).feature(FEATURE_KEYS.FILTERING)
    ) {
      throw new Error(`Feature ${feature.external_id} cannot be controlled`);
    }
    try {
      if (Number(value) === 1) {
        await this.resume(device.external_id);
      } else {
        await this.pause(device.external_id, this.config.switchOffMinutes);
      }
    } catch (err) {
      // The switch moved in Gladys: put it back where Control D is.
      const record = this.records.get(profileId);
      if (record) {
        await this.publishStates(record, { force: true });
      }
      throw err;
    }
  }

  // --- Reports -------------------------------------------------------------------------------

  /** Minutes left in a pause, null when there is none. */
  pauseMinutesLeft(record) {
    const { filtering, pausedUntil } = record.snapshot;
    if (filtering !== 'paused' || !pausedUntil) {
      return null;
    }
    return Math.max(1, Math.ceil((pausedUntil - this.now()) / 60_000));
  }

  /** Whether the statistics are too old to answer a request (a minute). */
  statsStale() {
    return this.now() - this.stats.at >= this.timings.statsFreshMs;
  }

  /** "Test the connection": read the account now, one line per profile. */
  async testConnection() {
    await this.pollAll({ stats: this.statsStale() });
    const status = this.connectionStatus();
    if (!status.connected) {
      throw new ActionFailure(status.message);
    }
    return inEveryLanguage((language) => {
      const text = REPORT_TEXT[language];
      const lines = [text.ok(this.records.size)];
      for (const record of this.records.values()) {
        const { devices, stats } = record.snapshot;
        const left = this.pauseMinutesLeft(record);
        const parts = [left ? text.paused(left) : text.on];
        if (typeof devices === 'number') {
          parts.push(text.devices(devices));
        }
        if (this.config.statistics && stats) {
          const format = (value) => new Intl.NumberFormat(language).format(value);
          parts.push(text.stats(format(stats.queries), format(stats.blocked)));
        }
        lines.push(labelled(record.profile.name, parts.join(', '), language));
      }
      if (this.config.statistics && this.stats.error) {
        lines.push(text.noStats);
      }
      if (this.unknownProfiles.length) {
        lines.push(text.unknown(this.unknownProfiles.join(', ')));
      }
      if (!this.config.allowPause) {
        lines.push(text.pauseOff);
      }
      return lines.join('\n');
    });
  }

  /** Sum of the statistics of some profiles, null when none has any. */
  totals(records) {
    const counted = records.filter((record) => record.snapshot.stats);
    if (!this.config.statistics || this.stats.error || counted.length === 0) {
      return null;
    }
    const queries = counted.reduce((sum, r) => sum + r.snapshot.stats.queries, 0);
    const blocked = counted.reduce((sum, r) => sum + r.snapshot.stats.blocked, 0);
    return { queries, blocked, percent: blockedPercent({ queries, blocked }) };
  }

  /** "Read the statistics" scene action: read now, sum, say it in a sentence. */
  async statistics(deviceExternalId) {
    this.targets(deviceExternalId);
    if (!this.config.statistics) {
      throw new ActionFailure(ACTION_TEXT.noStats);
    }
    await this.pollAll({ stats: this.statsStale() });
    if (this.account.error) {
      throw new ActionFailure(this.connectionStatus().message);
    }
    const sums = this.totals(this.targets(deviceExternalId));
    if (!sums) {
      throw new ActionFailure(ACTION_TEXT.noStats);
    }
    const percent = Math.round(sums.percent * 10) / 10;
    const text = STATS_TEXT[this.language] ?? STATS_TEXT.en;
    return {
      sentence: text.sentence({ ...sums, percent }),
      queries_last_day: sums.queries,
      blocked_last_day: sums.blocked,
      blocked_percent: percent,
    };
  }

  /** What the widget shows: one profile, or every followed one. */
  view(deviceExternalId) {
    if (!deviceExternalId) {
      return [...this.records.values()];
    }
    const record = this.records.get(profileIdOf(this.gladys, deviceExternalId));
    return record ? [record] : [];
  }
}
