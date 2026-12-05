# Control D fixtures

- `real/`: answers of the real API (`api.controld.com`, `europe.analytics.controld.com`)
  to an invalid token, recorded on 5 December 2026 (HTTP 400 with code 40001 on
  the main API, HTTP 401 on the analytics host).
- `profiles.json`, `devices.json`: built from the examples of the official API
  reference (`GET /profiles`, `GET /devices`) and of the Raycast extension
  types; ids are the reference's examples, addresses are Control D's public
  resolvers.
- `users.json`: shape of `GET /users` (`stats_endpoint` names the analytics
  host); the e-mail is fake.
- `statistic-count.json`: shape of `GET /v2/statistic/count` on the analytics
  host, as read by ccpk1/controld-manager-ha (not in the official reference).
- `put-profile.json`: answer of `PUT /profiles/{id}` (a list with the
  modified profile).
