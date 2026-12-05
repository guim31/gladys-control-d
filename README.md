# Control D for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration for
[Control D](https://controld.com), the DNS filtering service: follow each
profile of your account, pause its filtering from the dashboard or a scene, and
see its queries of the last 24 hours.

> **Developed without a Control D account: feedback welcome.** The code follows
> the official [API reference](https://docs.controld.com/reference/get-started)
> and was tested against a simulation of the API built from it, and against the
> real API with a wrong token (its answers are in the fixtures). Please report
> what does not work in the
> [issues](https://github.com/guim31/gladys-control-d/issues).

## Features

- **One device per profile**: _Filtering_ (switch), _Devices_ (active Control D
  devices using the profile), and with the statistics on, _Queries (24 h)_,
  _Blocked queries (24 h)_ and _Blocked queries (%)_.
- **Pause the filtering** with the switch (5 minutes to one day, set in the
  configuration), the widget or a scene. Off by default: Gladys only reads
  until you allow it, with a Write API token.
- **Widget**: state of each profile, the day's figures, _Pause 15 min_,
  _Pause 1 h_ and _Resume_ buttons.
- **Scene triggers**: filtering paused, filtering resumed, with their origin
  (Gladys, the Control D app, the end of the pause).
- **Scene actions**: pause, resume, read the statistics into a sentence.
- English, French, German and Spanish.

## Requirements

- Gladys Assistant 5.1.0 or later, with internet access.
- A Control D account and an API token (Preferences → API): Read to follow,
  Write to pause.
- For the statistics, the analytics turned on for your Control D devices.

## Installation

1. In Gladys, open **Integrations** → **Install from GitHub** and enter the
   address of this repository: `https://github.com/guim31/gladys-control-d`
   (or install **Control D** from the catalog once it is listed).
2. In **Configuration**, paste your API token, optionally list the profiles to
   follow, save, then click **Test the connection**.
3. Open the **Discover** tab and add the devices.

The user guide is in [`docs/en.md`](docs/en.md) (also in
[French](docs/fr.md), [German](docs/de.md) and [Spanish](docs/es.md)); Gladys
links it from the Configuration screen.

## How it works

The container reads `GET /profiles` and `GET /devices` of
`https://api.controld.com` at the chosen interval (5 minutes by default) and
publishes only the states that changed. A pause is
`PUT /profiles/{id}` with `disable_ttl`, the end of the pause as a Unix time
(0 ends it). The statistics are four counts per profile (blocked, allowed,
redirected, redirected locally) on the analytics host of the account
(`/v2/statistic/count`), every 15 minutes at most.

## Limitations

- The API reference does not say whether `GET /profiles` reports a running
  pause. When it does (`disable_ttl`), pauses made in the Control D app are
  followed; when it does not, only the pauses asked by Gladys are known, kept
  under `/data` across restarts.
- The analytics host is not in the official reference: its shape comes from
  the Home Assistant community integration
  [ccpk1/controld-manager-ha](https://github.com/ccpk1/controld-manager-ha).
- Control D publishes no API quota; a 429 is reported on the Configuration
  screen.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests run against the SDK's fake Gladys and an in-memory Control D
(`test/helpers/fakeControlD.js`); they never touch the network.

## Credits

- Request and answer shapes: the official
  [Control D API reference](https://docs.controld.com/reference/get-started),
  [baptistecdr/controld-go](https://github.com/baptistecdr/controld-go)
  (test fixtures), and, for the analytics counts and the pause field read
  back, [ccpk1/controld-manager-ha](https://github.com/ccpk1/controld-manager-ha)
  and [clementpoiret/dms-controld](https://github.com/clementpoiret/dms-controld).
  No code was copied from them.
- Same family as the NextDNS integration of
  [LM1LC3N7/gladys-nextdns](https://github.com/LM1LC3N7/gladys-nextdns): the
  feature names follow it.
- Cover: the Control D logo, from the official site
  ([controld.com](https://controld.com)).

## Disclaimer

Control D is a trademark of Control D Inc. This project is not affiliated
with, endorsed by or sponsored by Control D.

## License

[Apache-2.0](LICENSE)
