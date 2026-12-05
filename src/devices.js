// -----------------------------------------------------------------------------
// One Gladys device per followed Control D profile.
//
// Identity: the profile id Control D gives (`PK`, stable; the name can be
// renamed). Features (category/type couples of the core table, see
// test/gladys-rules.test.js):
//   - filtering: switch/binary, writable — 1 the profile filters, 0 it is
//     paused (turning it off pauses it for the length chosen in the
//     configuration, and only when pausing is allowed there);
//   - devices: counter-sensor/integer, the active Control D devices using
//     the profile (as first or second profile);
//   - with the statistics on: queries and blocked queries over the last
//     24 hours, and the share blocked (rounded: Gladys has no decimal
//     percentage sensor; the widget shows the decimal).
//
// Control D answering is the device transport (cloud / unreachable), not a
// feature. The devices are published with should_poll: false: the hub reads
// the API on its own timer, at the interval of the configuration.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';
import { PROFILE_ID_PATTERN } from './controld/model.js';

export const DEVICE_TYPE = 'profile';
export const PROFILE_PARAM = 'CONTROLD_PROFILE_ID';

// Suffixes of the feature external ids: permanent once published.
export const FEATURE_KEYS = Object.freeze({
  FILTERING: 'filtering',
  DEVICES: 'devices',
  QUERIES_DAY: 'queries_last_day',
  BLOCKED_DAY: 'blocked_last_day',
  BLOCKED_PERCENT_DAY: 'blocked_percent_last_day',
});

// Feature names, in the language chosen in the configuration (Gladys does not
// tell a device integration the user's language). Frozen at creation in Gladys.
// The same names as the NextDNS integration, where they mean the same thing.
export const NAMES = {
  en: {
    [FEATURE_KEYS.FILTERING]: 'Filtering',
    [FEATURE_KEYS.DEVICES]: 'Devices',
    [FEATURE_KEYS.QUERIES_DAY]: 'Queries (24 h)',
    [FEATURE_KEYS.BLOCKED_DAY]: 'Blocked queries (24 h)',
    [FEATURE_KEYS.BLOCKED_PERCENT_DAY]: 'Blocked queries (%)',
  },
  fr: {
    [FEATURE_KEYS.FILTERING]: 'Filtrage',
    [FEATURE_KEYS.DEVICES]: 'Appareils',
    [FEATURE_KEYS.QUERIES_DAY]: 'Requêtes (24 h)',
    [FEATURE_KEYS.BLOCKED_DAY]: 'Requêtes bloquées (24 h)',
    [FEATURE_KEYS.BLOCKED_PERCENT_DAY]: 'Requêtes bloquées (%)',
  },
  de: {
    [FEATURE_KEYS.FILTERING]: 'Filterung',
    [FEATURE_KEYS.DEVICES]: 'Geräte',
    [FEATURE_KEYS.QUERIES_DAY]: 'Anfragen (24 h)',
    [FEATURE_KEYS.BLOCKED_DAY]: 'Blockierte Anfragen (24 h)',
    [FEATURE_KEYS.BLOCKED_PERCENT_DAY]: 'Blockierte Anfragen (%)',
  },
  es: {
    [FEATURE_KEYS.FILTERING]: 'Filtrado',
    [FEATURE_KEYS.DEVICES]: 'Dispositivos',
    [FEATURE_KEYS.QUERIES_DAY]: 'Consultas (24 h)',
    [FEATURE_KEYS.BLOCKED_DAY]: 'Consultas bloqueadas (24 h)',
    [FEATURE_KEYS.BLOCKED_PERCENT_DAY]: 'Consultas bloqueadas (%)',
  },
};

// Display bounds (the core never applies them on write).
const COUNTER_MAX = 1_000_000_000;

const counter = (key, value, extra = {}) => ({
  key,
  definition: {
    category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
    type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
    read_only: true,
    has_feedback: false,
    keep_history: true,
    min: 0,
    max: COUNTER_MAX,
    ...extra,
  },
  value,
});

const withStatistics = (options) => options.statistics === true;

// Order = display order in Gladys.
const FEATURES = [
  {
    key: FEATURE_KEYS.FILTERING,
    definition: {
      category: DEVICE_FEATURE_CATEGORIES.SWITCH,
      type: DEVICE_FEATURE_TYPES.SWITCH.BINARY,
      read_only: false,
      has_feedback: true,
      keep_history: true,
      min: 0,
      max: 1,
    },
    value: (snapshot) =>
      snapshot.filtering === 'enabled' ? 1 : snapshot.filtering === 'paused' ? 0 : null,
  },
  counter(FEATURE_KEYS.DEVICES, (snapshot) => snapshot.devices ?? null, { max: 10_000 }),
  {
    ...counter(FEATURE_KEYS.QUERIES_DAY, (snapshot) => snapshot.stats?.queries ?? null),
    when: withStatistics,
  },
  {
    ...counter(FEATURE_KEYS.BLOCKED_DAY, (snapshot) => snapshot.stats?.blocked ?? null),
    when: withStatistics,
  },
  {
    ...counter(
      FEATURE_KEYS.BLOCKED_PERCENT_DAY,
      (snapshot) => {
        const percent = blockedPercent(snapshot.stats);
        return percent === null ? null : Math.round(percent);
      },
      { unit: DEVICE_FEATURE_UNITS.PERCENT, max: 100 },
    ),
    when: withStatistics,
  },
];

/** Share of the queries blocked, in %, null without statistics. */
export function blockedPercent(stats) {
  if (!stats || typeof stats.queries !== 'number' || typeof stats.blocked !== 'number') {
    return null;
  }
  return stats.queries > 0 ? (100 * stats.blocked) / stats.queries : 0;
}

/** External ids of a profile's device and features. */
export const deviceIds = (gladys, profileId) => gladys.externalIds(DEVICE_TYPE, profileId);

/** The profile id of a device external id, null when it is not one of ours. */
export function profileIdOf(gladys, externalId) {
  if (typeof externalId !== 'string') {
    return null;
  }
  const prefix = gladys.externalId(`${DEVICE_TYPE}:`);
  if (!externalId.startsWith(prefix)) {
    return null;
  }
  const id = externalId.slice(prefix.length);
  return PROFILE_ID_PATTERN.test(id) ? id : null;
}

/** The name proposed for a profile's device. */
export const profileDeviceName = (profile) => `Control D: ${profile.name}`;

const present = (feature, options) => !feature.when || feature.when(options);

/**
 * The discovery payload of a profile.
 * @param {object} gladys SDK client
 * @param {{ id: string, name: string }} profile
 * @param {{ language: string, statistics: boolean }} options
 */
export function buildDevice(gladys, profile, options) {
  const ids = deviceIds(gladys, profile.id);
  const names = NAMES[options.language] ?? NAMES.en;
  return {
    name: profileDeviceName(profile),
    external_id: ids.device,
    model: 'Control D profile',
    should_poll: false,
    params: [{ name: PROFILE_PARAM, value: profile.id }],
    features: FEATURES.filter((feature) => present(feature, options)).map(
      ({ key, definition }) => ({
        ...definition,
        name: names[key],
        external_id: ids.feature(key),
      }),
    ),
  };
}

/**
 * The value of every feature of a profile (null: nothing to publish).
 * @returns {Array<{ key: string, externalId: string, value: number|null }>}
 */
export function featureValues(gladys, profileId, snapshot, options) {
  const ids = deviceIds(gladys, profileId);
  return FEATURES.filter((feature) => present(feature, options)).map((feature) => ({
    key: feature.key,
    externalId: ids.feature(feature.key),
    value: feature.value(snapshot),
  }));
}
