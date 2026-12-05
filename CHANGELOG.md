# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-05

### Added

- One device per Control D profile: the filtering switch (on: the profile
  filters; off: a pause of the configured length), the active devices using
  the profile, and, from the Control D analytics, the queries, blocked queries
  and share blocked of the last 24 hours.
- Profiles to follow chosen by name or id; every profile by default.
- Pausing from Gladys only when allowed in the configuration (a Write API
  token); a Read token is enough to follow the profiles.
- Dashboard widget: state of each profile, the day's figures, Pause 15 min,
  Pause 1 h and Resume buttons, settings to hide the statistics and the
  buttons.
- Scene triggers: filtering paused, filtering resumed, with their origin
  (Gladys, Control D, end of the pause).
- Scene actions: pause the filtering, resume it, read the statistics into a
  sentence.
- "Test the connection" action, connection status and device transport
  (cloud / unreachable), texts and documentation in English, French, German
  and Spanish.

[Unreleased]: https://github.com/guim31/gladys-control-d/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-control-d/releases/tag/v1.0.0
