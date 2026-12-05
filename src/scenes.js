// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+).
//
// The filtering switch is already a Gladys scene action ("control a device"),
// but it cannot say for how long, nor reach every profile at once. These can:
// pause one profile or all of them for a number of minutes, resume, and read
// the statistics into a sentence a following action can send or speak.
// An empty duration falls back on the default of the manifest.
// -----------------------------------------------------------------------------

import { DEFAULT_PAUSE_MINUTES, parseMinutes } from './hub.js';

export const SCENE_ACTIONS = {
  async pause_filtering(hub, { fields = {} }) {
    const minutes = parseMinutes(fields.minutes, DEFAULT_PAUSE_MINUTES);
    const profiles = await hub.pause(fields.device || null, minutes);
    return { profiles, minutes };
  },

  async resume_filtering(hub, { fields = {} }) {
    const profiles = await hub.resume(fields.device || null);
    return { profiles };
  },

  async read_statistics(hub, { fields = {} }) {
    return hub.statistics(fields.device || null);
  },
};
