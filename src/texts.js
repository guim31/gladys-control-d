// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widget (src/widgets.js):
// connection status, errors, the "Test the connection" report, the sentence
// of the "Read the statistics" scene action, the errors of the actions. Four
// languages, the four of the Gladys interface; German says "du", Spanish
// "usted". test/i18n.test.js checks every table.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './controld/client.js';

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  noToken: {
    en: 'Enter your Control D API token in the configuration.',
    fr: "Saisissez votre jeton d'API Control D dans la configuration.",
    de: 'Gib dein Control-D-API-Token in der Konfiguration ein.',
    es: 'Introduzca su token de API de Control D en la configuración.',
  },
  noProfile: {
    en: 'None of the profiles listed in the configuration exists in your Control D account.',
    fr: "Aucun des profils indiqués dans la configuration n'existe dans votre compte Control D.",
    de: 'Keines der Profile aus der Konfiguration existiert in deinem Control-D-Konto.',
    es: 'Ninguno de los perfiles indicados en la configuración existe en su cuenta de Control D.',
  },
};

// One short explanation per error kind (src/controld/client.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'Control D does not answer',
    fr: 'Control D ne répond pas',
    de: 'Control D antwortet nicht',
    es: 'Control D no responde',
  },
  [ERROR_KINDS.AUTH]: {
    en: 'API token refused: create a new one',
    fr: "jeton d'API refusé : créez-en un nouveau",
    de: 'API-Token abgelehnt: Erstelle ein neues',
    es: 'token de API rechazado: cree uno nuevo',
  },
  [ERROR_KINDS.DENIED]: {
    en: 'refused: pausing needs a "Write" API token',
    fr: "refusé : la pause demande un jeton d'API « Write »",
    de: 'abgelehnt: Eine Pause braucht ein API-Token vom Typ „Write“',
    es: 'rechazado: la pausa requiere un token de API «Write»',
  },
  [ERROR_KINDS.RATE_LIMIT]: {
    en: 'too many requests: choose a longer refresh interval',
    fr: "trop de requêtes : choisissez un intervalle d'actualisation plus long",
    de: 'zu viele Anfragen: Wähle ein längeres Aktualisierungsintervall',
    es: 'demasiadas solicitudes: elija un intervalo de actualización más largo',
  },
  [ERROR_KINDS.HTTP]: {
    en: 'unexpected answer from Control D, see the logs',
    fr: 'réponse inattendue de Control D, voir les logs',
    de: 'unerwartete Antwort von Control D, sieh in den Protokollen nach',
    es: 'respuesta inesperada de Control D, consulte los registros',
  },
};

// The "Test the connection" report.
export const REPORT_TEXT = {
  en: {
    ok: (count) => `Control D answers: ${count} profile(s) followed.`,
    on: 'filtering on',
    paused: (minutes) => `paused, ${minutes} min left`,
    devices: (count) => `${count} device(s)`,
    stats: (queries, blocked) => `${queries} queries, ${blocked} blocked (24 h)`,
    noStats: 'Statistics unavailable: is analytics turned on for your devices?',
    unknown: (list) => `Profiles not found: ${list}`,
    pauseOff: 'Pausing from Gladys is off in the configuration.',
  },
  fr: {
    ok: (count) => `Control D répond : ${count} profil(s) suivi(s).`,
    on: 'filtrage actif',
    paused: (minutes) => `en pause, encore ${minutes} min`,
    devices: (count) => `${count} appareil(s)`,
    stats: (queries, blocked) => `${queries} requêtes, ${blocked} bloquées (24 h)`,
    noStats: 'Statistiques indisponibles : les analyses sont-elles activées sur vos appareils ?',
    unknown: (list) => `Profils introuvables : ${list}`,
    pauseOff: 'La pause depuis Gladys est désactivée dans la configuration.',
  },
  de: {
    ok: (count) => `Control D antwortet: ${count} Profil(e) verfolgt.`,
    on: 'Filterung aktiv',
    paused: (minutes) => `pausiert, noch ${minutes} min`,
    devices: (count) => `${count} Gerät(e)`,
    stats: (queries, blocked) => `${queries} Anfragen, ${blocked} blockiert (24 h)`,
    noStats: 'Statistiken nicht verfügbar: Sind die Analysen für deine Geräte aktiviert?',
    unknown: (list) => `Profile nicht gefunden: ${list}`,
    pauseOff: 'Die Pause aus Gladys ist in der Konfiguration ausgeschaltet.',
  },
  es: {
    ok: (count) => `Control D responde: ${count} perfil(es) seguido(s).`,
    on: 'filtrado activo',
    paused: (minutes) => `en pausa, quedan ${minutes} min`,
    devices: (count) => `${count} dispositivo(s)`,
    stats: (queries, blocked) => `${queries} consultas, ${blocked} bloqueadas (24 h)`,
    noStats: 'Estadísticas no disponibles: ¿están activados los análisis en sus dispositivos?',
    unknown: (list) => `Perfiles no encontrados: ${list}`,
    pauseOff: 'La pausa desde Gladys está desactivada en la configuración.',
  },
};

const number = (value, locale) => new Intl.NumberFormat(locale).format(value);

// The sentence of the "Read the statistics" scene action (a message, a TTS).
export const STATS_TEXT = {
  en: {
    sentence: ({ queries, blocked, percent }) =>
      `In the last 24 hours, Control D answered ${number(queries, 'en')} DNS queries and blocked ${number(blocked, 'en')} (${number(percent, 'en')} %).`,
  },
  fr: {
    sentence: ({ queries, blocked, percent }) =>
      `Sur les dernières 24 heures, Control D a reçu ${number(queries, 'fr')} requêtes DNS et en a bloqué ${number(blocked, 'fr')} (${number(percent, 'fr')} %).`,
  },
  de: {
    sentence: ({ queries, blocked, percent }) =>
      `In den letzten 24 Stunden hat Control D ${number(queries, 'de')} DNS-Anfragen beantwortet und ${number(blocked, 'de')} blockiert (${number(percent, 'de')} %).`,
  },
  es: {
    sentence: ({ queries, blocked, percent }) =>
      `En las últimas 24 horas, Control D recibió ${number(queries, 'es')} consultas DNS y bloqueó ${number(blocked, 'es')} (${number(percent, 'es')} %).`,
  },
};

// Errors of the scene actions, widget buttons and switch (shown in red).
export const ACTION_TEXT = {
  noToken: CONNECTION_TEXT.noToken,
  noProfile: {
    en: 'No Control D profile is followed.',
    fr: "Aucun profil Control D n'est suivi.",
    de: 'Kein Control-D-Profil wird verfolgt.',
    es: 'No se sigue ningún perfil de Control D.',
  },
  unknownProfile: {
    en: 'This Control D profile is no longer followed: check the configuration.',
    fr: "Ce profil Control D n'est plus suivi : vérifiez la configuration.",
    de: 'Dieses Control-D-Profil wird nicht mehr verfolgt: Prüfe die Konfiguration.',
    es: 'Este perfil de Control D ya no se sigue: revise la configuración.',
  },
  pauseOff: {
    en: 'Pausing from Gladys is off: turn on "Allow pausing the filtering" in the configuration.',
    fr: 'La pause depuis Gladys est désactivée : cochez « Autoriser la pause du filtrage » dans la configuration.',
    de: 'Die Pause aus Gladys ist aus: Aktiviere „Pause der Filterung erlauben“ in der Konfiguration.',
    es: 'La pausa desde Gladys está desactivada: marque «Permitir pausar el filtrado» en la configuración.',
  },
  failed: {
    en: 'Control D refused the command on every profile.',
    fr: 'Control D a refusé la commande sur tous les profils.',
    de: 'Control D hat den Befehl für alle Profile abgelehnt.',
    es: 'Control D ha rechazado la orden en todos los perfiles.',
  },
  noStats: {
    en: 'No Control D statistics: turn on "Read the statistics" and the analytics of your devices.',
    fr: 'Aucune statistique Control D : cochez « Lire les statistiques » et activez les analyses de vos appareils.',
    de: 'Keine Control-D-Statistiken: Aktiviere „Statistiken lesen“ und die Analysen deiner Geräte.',
    es: 'No hay estadísticas de Control D: marque «Leer las estadísticas» y active los análisis de sus dispositivos.',
  },
};

export const LANGUAGE_FALLBACK = 'en';

/** "Name: text", with the space French puts before a colon. */
export const labelled = (name, text, language) =>
  `${name}${language === 'fr' ? ' : ' : ': '}${text}`;
export const pick = (text, language) => text[language] ?? text[LANGUAGE_FALLBACK];

/** An error shown in red by Gladys, with its message in the four languages. */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

/** Build { en, fr, de, es } from a function of the language. */
export const inEveryLanguage = (render) =>
  Object.fromEntries(['en', 'fr', 'de', 'es'].map((language) => [language, render(language)]));
