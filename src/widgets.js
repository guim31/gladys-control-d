// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `controld`.
//
// The use case: "this website does not load" → pause the filtering for a
// quarter of an hour from the wall tablet. So the widget shows the state of
// each profile and the day's figures, and offers direct buttons: Pause
// 15 min, Pause 1 h and Resume (only when pausing is allowed in the
// configuration).
//
// Every followed profile by default, or the one chosen in the widget
// settings. Two settings hide the statistics tiles and the buttons.
//
// Budget (8 components): three tiles (queries, blocked, share blocked over
// the last 24 hours), one status list (one row per profile, devices) and
// three buttons. The figures are sent as values, not bound to device
// features, so the widget works before the devices are added to Gladys and
// sums several profiles.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { ERROR_KINDS } from './controld/client.js';
import { WIDGET_KEY } from './hub.js';
import { ActionFailure, inEveryLanguage, pick } from './texts.js';

// Action keys of the buttons: permanent once published (unique, the core
// drops a button whose key is taken).
export const ACTIONS = Object.freeze({
  PAUSE_SHORT: 'pause_15',
  PAUSE_LONG: 'pause_60',
  RESUME: 'resume',
});
export const SHORT_PAUSE_MINUTES = 15;
export const LONG_PAUSE_MINUTES = 60;

const ACTIVE_ICON = 'check-circle';
const MAX_PROFILE_ROWS = 6;

export const TEXT = {
  pick: {
    en: 'Enter your Control D API token in the configuration of the integration.',
    fr: "Saisissez votre jeton d'API Control D dans la configuration de l'intégration.",
    de: 'Gib dein Control-D-API-Token in der Konfiguration der Integration ein.',
    es: 'Introduzca su token de API de Control D en la configuración de la integración.',
  },
  unknown: {
    en: 'This profile is no longer followed: choose another one in the widget settings.',
    fr: "Ce profil n'est plus suivi : choisissez-en un autre dans les réglages du widget.",
    de: 'Dieses Profil wird nicht mehr verfolgt: Wähle ein anderes in den Widget-Einstellungen.',
    es: 'Este perfil ya no se sigue: elija otro en la configuración del widget.',
  },
  noAnswer: {
    en: 'Control D cannot be read: see the Configuration screen of the integration.',
    fr: "Control D ne peut pas être lu : voir l'écran Configuration de l'intégration.",
    de: 'Control D kann nicht gelesen werden: Sieh dir die Konfiguration der Integration an.',
    es: 'No se puede leer Control D: consulte la pantalla de configuración de la integración.',
  },
  queries: { en: 'Queries 24 h', fr: 'Requêtes 24 h', de: 'Anfragen 24 h', es: 'Consultas 24 h' },
  blocked: { en: 'Blocked 24 h', fr: 'Bloquées 24 h', de: 'Blockiert 24 h', es: 'Bloqueadas 24 h' },
  share: { en: 'Share blocked', fr: 'Part bloquée', de: 'Anteil blockiert', es: 'Proporción' },
  devices: { en: 'Devices', fr: 'Appareils', de: 'Geräte', es: 'Dispositivos' },
  more: {
    en: 'Other profiles',
    fr: 'Autres profils',
    de: 'Weitere Profile',
    es: 'Otros perfiles',
  },
  enabled: { en: 'Filtering', fr: 'Filtrage actif', de: 'Filterung aktiv', es: 'Filtrado activo' },
  paused: { en: 'Paused', fr: 'En pause', de: 'Pausiert', es: 'En pausa' },
  unreachable: {
    en: 'Unreachable',
    fr: 'Injoignable',
    de: 'Nicht erreichbar',
    es: 'Inaccesible',
  },
  error: { en: 'Error', fr: 'Erreur', de: 'Fehler', es: 'Error' },
  waiting: { en: 'Waiting…', fr: 'En attente…', de: 'Warte…', es: 'Esperando…' },
  pauseShort: { en: 'Pause 15 min', fr: 'Pause 15 min', de: 'Pause 15 min', es: 'Pausa 15 min' },
  pauseLong: { en: 'Pause 1 h', fr: 'Pause 1 h', de: 'Pause 1 h', es: 'Pausa 1 h' },
  resume: { en: 'Resume', fr: 'Réactiver', de: 'Fortsetzen', es: 'Reactivar' },
};

// Toasts after a tap (≤ 200 characters).
export const DONE_TEXT = {
  en: {
    paused: (minutes, count) => `Filtering paused for ${minutes} min on ${count} profile(s).`,
    resumed: (count) => `Filtering resumed on ${count} profile(s).`,
  },
  fr: {
    paused: (minutes, count) => `Filtrage en pause pour ${minutes} min sur ${count} profil(s).`,
    resumed: (count) => `Filtrage réactivé sur ${count} profil(s).`,
  },
  de: {
    paused: (minutes, count) => `Filterung für ${minutes} min auf ${count} Profil(en) pausiert.`,
    resumed: (count) => `Filterung auf ${count} Profil(en) fortgesetzt.`,
  },
  es: {
    paused: (minutes, count) => `Filtrado en pausa durante ${minutes} min en ${count} perfil(es).`,
    resumed: (count) => `Filtrado reactivado en ${count} perfil(es).`,
  },
};

const t = (text, language) => pick(text, language);
const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const on = (value) => value === true || value === 'true';

function message(text, language) {
  return {
    ttl_seconds: 300,
    components: [{ type: 'text', variant: 'body', text: t(text, language) }],
  };
}

/** The status row of one profile: its filtering state. */
function profileRow(hub, record, language) {
  const label = fit(hub.profileName(record), 40);
  if (hub.account.error) {
    const unreachable = hub.account.error.kind === ERROR_KINDS.UNREACHABLE;
    return {
      label,
      icon: 'alert-triangle',
      value: t(unreachable ? TEXT.unreachable : TEXT.error, language),
      color: WIDGET_COLORS.DANGER,
    };
  }
  const { filtering } = record.snapshot;
  if (filtering === 'enabled') {
    return {
      label,
      icon: 'shield',
      value: t(TEXT.enabled, language),
      color: WIDGET_COLORS.SUCCESS,
    };
  }
  if (filtering === 'paused') {
    const left = hub.pauseMinutesLeft(record);
    return {
      label,
      icon: 'shield-off',
      value: left ? `${t(TEXT.paused, language)} · ${left} min` : t(TEXT.paused, language),
      color: WIDGET_COLORS.WARNING,
    };
  }
  return { label, icon: 'clock', value: t(TEXT.waiting, language), color: WIDGET_COLORS.NEUTRAL };
}

export function buttons(records, language) {
  const allEnabled = records.length > 0 && records.every((r) => r.snapshot.filtering === 'enabled');
  return [
    {
      type: 'button',
      label: t(TEXT.pauseShort, language),
      icon: 'pause',
      style: 'secondary',
      action: { key: ACTIONS.PAUSE_SHORT, params: { minutes: SHORT_PAUSE_MINUTES } },
    },
    {
      type: 'button',
      label: t(TEXT.pauseLong, language),
      icon: 'pause',
      style: 'secondary',
      action: { key: ACTIONS.PAUSE_LONG, params: { minutes: LONG_PAUSE_MINUTES } },
    },
    {
      type: 'button',
      label: t(TEXT.resume, language),
      // Filtering on everywhere: the check mark says so (never the style:
      // `primary` is invisible in dark mode).
      icon: allEnabled ? ACTIVE_ICON : 'play',
      style: 'secondary',
      action: { key: ACTIONS.RESUME },
    },
  ];
}

async function get(hub, { settings = {}, language = 'en' }) {
  if (!hub.client) {
    return message(TEXT.pick, language);
  }
  const records = hub.view(settings.device);
  if (records.length === 0) {
    return message(hub.account.error ? TEXT.noAnswer : TEXT.unknown, language);
  }
  const components = [];
  const sums = on(settings.hide_statistics) ? null : hub.totals(records);
  if (sums) {
    components.push(
      { type: 'value', value: sums.queries, label: t(TEXT.queries, language), icon: 'activity' },
      {
        type: 'value',
        value: sums.blocked,
        label: t(TEXT.blocked, language),
        icon: 'slash',
        color: WIDGET_COLORS.PRIMARY,
      },
      {
        type: 'value',
        value: Math.round(sums.percent * 10) / 10,
        unit: '%',
        label: t(TEXT.share, language),
        icon: 'pie-chart',
      },
    );
  }
  const items = records
    .slice(0, MAX_PROFILE_ROWS)
    .map((record) => profileRow(hub, record, language));
  if (records.length > MAX_PROFILE_ROWS) {
    items.push({
      label: t(TEXT.more, language),
      icon: 'more-horizontal',
      value: `+${records.length - MAX_PROFILE_ROWS}`,
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  const devices = records
    .map((record) => record.snapshot.devices)
    .filter((count) => typeof count === 'number');
  if (devices.length && !hub.account.error) {
    items.push({
      label: t(TEXT.devices, language),
      icon: 'smartphone',
      value: devices.reduce((a, b) => a + b, 0),
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  components.push({ type: 'status', items });
  if (hub.config.allowPause && !on(settings.hide_buttons)) {
    components.push(...buttons(records, language));
  }
  // A pause counts down: refresh sooner.
  const paused = records.some((record) => record.snapshot.filtering === 'paused');
  return { ttl_seconds: paused ? 60 : 300, components };
}

async function action(hub, { actionKey, settings }) {
  const device = settings?.device || null;
  if (actionKey === ACTIONS.RESUME) {
    const count = await hub.resume(device);
    return { message: inEveryLanguage((language) => DONE_TEXT[language].resumed(count)) };
  }
  const minutes = {
    [ACTIONS.PAUSE_SHORT]: SHORT_PAUSE_MINUTES,
    [ACTIONS.PAUSE_LONG]: LONG_PAUSE_MINUTES,
  }[actionKey];
  if (!minutes) {
    throw new ActionFailure(
      inEveryLanguage(() => `Unknown action ${String(actionKey).slice(0, 40)}`),
    );
  }
  const count = await hub.pause(device, minutes);
  return { message: inEveryLanguage((language) => DONE_TEXT[language].paused(minutes, count)) };
}

export const WIDGETS = {
  [WIDGET_KEY]: { get, action },
};
