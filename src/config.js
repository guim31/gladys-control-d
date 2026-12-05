// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Refresh intervals offered in the configuration, in seconds. Control D is a
// cloud API: one minute at the fastest.
export const POLL_INTERVALS = ['60', '120', '300', '600'];

// What turning the filtering switch off does: a pause of that many minutes.
// The API only knows a pause with an end (`disable_ttl`, a timestamp).
export const SWITCH_OFF_MINUTES = ['5', '15', '30', '60', '240', '1440'];

export const DEFAULT_CONFIG = {
  api_token: '',
  profiles: '',
  allow_pause: false,
  statistics: true,
  poll_interval: '300',
  switch_off_minutes: '15',
  language: 'fr',
};

/**
 * The profiles typed by the user: names or ids, separated by commas or
 * semicolons. Empty: every profile of the account.
 * @param {unknown} raw
 * @returns {string[]}
 */
export function parseProfileList(raw) {
  if (typeof raw !== 'string') {
    return [];
  }
  return [
    ...new Set(
      raw
        .split(/[,;\n]/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const text = (key) => (typeof source[key] === 'string' ? source[key].trim() : '');
  const pick = (key, list) => {
    const value = source[key] === undefined || source[key] === null ? '' : String(source[key]);
    return list.includes(value) ? value : DEFAULT_CONFIG[key];
  };
  const flag = (key) =>
    source[key] === undefined || source[key] === null || source[key] === ''
      ? DEFAULT_CONFIG[key]
      : source[key] === true || source[key] === 'true';

  return {
    token: text('api_token'),
    profiles: parseProfileList(source.profiles),
    allowPause: flag('allow_pause'),
    statistics: flag('statistics'),
    pollIntervalMs: Number(pick('poll_interval', POLL_INTERVALS)) * 1000,
    switchOffMinutes: Number(pick('switch_off_minutes', SWITCH_OFF_MINUTES)),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
