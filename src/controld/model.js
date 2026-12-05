// -----------------------------------------------------------------------------
// Reading the Control D answers (pure functions, tested on the fixtures).
//
// The pause of a profile: the API sets it with `disable_ttl` (PUT /profiles),
// a Unix time in seconds, 0 to end it. The official reference does not list
// it in GET /profiles, and other clients report that some reads omit it
// (clementpoiret/dms-controld). So it is read when present (`disable_ttl`, or
// `disable` as ccpk1/controld-manager-ha also accepts), and the hub falls back
// on the end of the pauses Gladys asked for when it is not.
// -----------------------------------------------------------------------------

export const PROFILE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

// Device status (GET /devices): 0 pending, 1 active, 2 soft disabled, 3 hard disabled.
const ACTIVE = 1;

/** A Unix time (seconds, or milliseconds), a digit string or null → ms | null. */
function instant(value) {
  let number = null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    number = value;
  } else if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    number = Number(value.trim());
  }
  if (number === null || number < 0) {
    return null;
  }
  return number > 1e12 ? number : number * 1000;
}

/**
 * @param {unknown[]} list body.profiles of GET /profiles
 * @returns {Array<{ id: string, name: string, disabledUntil: number|null }>}
 *   disabledUntil: end of the pause in ms (0: no pause), null when the answer
 *   does not say
 */
export function parseProfiles(list) {
  const profiles = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    const id = typeof raw.PK === 'number' ? String(raw.PK) : raw.PK;
    if (typeof id !== 'string' || !PROFILE_ID_PATTERN.test(id)) {
      continue;
    }
    const name =
      typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 60) : id;
    let disabledUntil = null;
    for (const key of ['disable_ttl', 'disable']) {
      const value = raw[key] && typeof raw[key] === 'object' ? raw[key].ttl : raw[key];
      const parsed = instant(value);
      if (parsed !== null) {
        disabledUntil = parsed;
        break;
      }
    }
    profiles.push({ id, name, disabledUntil });
  }
  return profiles;
}

const profileIdOf = (value) =>
  value && typeof value === 'object' && value.PK !== undefined && value.PK !== null
    ? String(value.PK)
    : null;

/**
 * Active Control D devices per profile (a device counts for its profile and
 * for its second profile, if any).
 * @param {unknown[]} list body.devices of GET /devices
 * @returns {Map<string, number>}
 */
export function countDevices(list) {
  const counts = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== 'object' || Number(raw.status) !== ACTIVE) {
      continue;
    }
    const ids = new Set([profileIdOf(raw.profile), profileIdOf(raw.profile2)]);
    for (const id of ids) {
      if (id) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
  }
  return counts;
}

/**
 * The profiles to follow: every one when the list is empty, else those whose
 * id or name (any case) is listed. Also says which entries match nothing.
 * @param {Array<{ id: string, name: string }>} profiles
 * @param {string[]} wanted
 */
export function selectProfiles(profiles, wanted) {
  if (wanted.length === 0) {
    return { selected: profiles, unknown: [] };
  }
  const matches = (profile, entry) =>
    profile.id === entry || profile.name.toLocaleLowerCase() === entry.toLocaleLowerCase();
  return {
    selected: profiles.filter((profile) => wanted.some((entry) => matches(profile, entry))),
    unknown: wanted.filter((entry) => !profiles.some((profile) => matches(profile, entry))),
  };
}
