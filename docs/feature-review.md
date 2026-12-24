# Feature review, 2026-12-24

Every feature, followed through the code from input to result, looking for errors, missing handling and gaps in the tests. No code was changed; this is a report only.

## How it was checked

| Check | Result |
|---|---|
| Hook tests and `scripts/trace.test.mjs` | 18 of 18 passed |
| `pnpm trace` | 28 of 28 requirements named by a test |
| `pnpm test` (simulator 14, console 27) | passed |
| `pnpm typecheck` | passed |
| Java service tests (`ingest`, `api`, `gateway`, `tools/mcp`) | **not run**: no Java runtime in the review environment |
| Stack smoke test, browser tests, drills, CMS check | **not run**: Docker was not available |

Findings come from reading the code unless a line says "reproduced". Nothing below was observed on a running stack.

## Features

| # | Feature | Entry point | Result |
|---|---|---|---|
| F1 | Sensor telemetry MQTT → Kafka | `services/ingest/.../telemetry/TelemetryBridge.java` | problem: 7 |
| F2 | Invalid telemetry → dead-letter topic | `.../telemetry/TelemetryCheck.java` | no problem found |
| F3 | ADS-B polling and publishing | `.../adsb/AdsbPoller.java`, `PollCycle.java`, `StateVectorMapper.java` | problem: 6 |
| F4 | Live OpenSky source with a credit budget | `.../adsb/CreditBudget.java` | no problem found; HTTP 429 mapping untested |
| F5 | Simulator and replay server | `tools/simulator/src/main.ts` | problem: 15 |
| F6 | Storing telemetry | `services/api/.../telemetry/TelemetryListener.java` | problems: 2, 6 |
| F7 | Storing aircraft states | `.../aircraft/AdsbListener.java` | problem: 6 |
| F8 | REST: sensors and telemetry series | `.../telemetry/SensorController.java` | problem: 2 |
| F9 | REST: current aircraft and track | `.../aircraft/AircraftController.java` | no problem found |
| F10 | Sensor status detection, events, outbox | `.../status/SensorStatusMonitor.java`, `outbox/` | problems: 2, 12 |
| F11 | WebSocket subscription and fan-out | `services/gateway/.../LiveEndpoint.java`, `LiveFeed.java` | no problem found |
| F12 | Slow clients and heartbeat | `.../ClientSession.java` | problem: 5 |
| F13 | Live aircraft map | `apps/web/components/MapView.tsx` | problem: 1 |
| F14 | Aircraft details and track | `AircraftCard.tsx`, `MapView.tsx` | problem: 4 |
| F15 | Data age and stale marking | `apps/web/lib/age.ts`, `Console.tsx` | problems: 2, 5 |
| F16 | Connection state, reconnect, loading stored data | `apps/web/lib/connection.ts`, `Console.tsx` | problem: 3 |
| F17 | Sensor panel and charts | `SensorPanel.tsx`, `SensorCharts.tsx` | problems: 4, 13, 14 |
| F18 | Sensor event list | `SensorEvents.tsx` | see 3 (the list stays empty if loading fails) |
| F19 | Health and metrics | health checks, `FeedAge.java`, `LiveFeed.java` | no problem found |
| F20 | Read-only MCP server | `tools/mcp/.../KafkaReader.java`, `TopicTools.java` | no problem found |
| F21 | Optional CMS: notices and sensor sites | `cms/src/index.ts`, `apps/web/app/api/cms` | problems: 9, 10, 11 |
| F22 | Verify, smoke, drill, trace scripts | `scripts/` | problem: 17 |
| F23 | Development hooks | `.claude/hooks/` | problems: 8, 18 |
| F24 | Demo recording | `apps/web/demo/record.mjs` | no problem found (read only) |

## Findings

Impact: **3** the user cannot use it or is misled in a way that matters, **2** wrong or inconvenient result, **1** small.

### Impact 3

**1. If the background map style does not load, the console never subscribes to live data.**
`MapView.tsx:124-130` sends the map area only on the map's `load` or `moveend`; the gateway is subscribed from that call (`Console.tsx:121`). MapLibre fires `load` only after the style has loaded (`maplibre-gl/src/ui/map.ts:4597`), so with OpenFreeMap unreachable (no internet) nothing is subscribed until the user pans or zooms. If the map cannot be created at all (no WebGL), never. The connection shows "Connected" because heartbeats arrive, the stored data is loaded once and then ages, and the banner says "Aircraft and sensors are still shown". `README.md:127` says the console works without internet.
*Reproduce:* set `MAP_STYLE_URL` to an unreachable URL, open the console, do not touch the map.
*Fix direction:* subscribe with a default area as soon as the console starts, independently of the map; add a browser test with an unreachable style.

**2. One reading with a future timestamp freezes a sensor as "online".**
`TelemetryCheck.java` accepts any date-time. `SensorRepository.java:21` replaces the latest reading only with a newer `ts`, and `SensorStatusRule.java:21` calls a negative age "online". After one reading dated, say, a year ahead, every later correct reading is ignored as older, the panel keeps showing the old values as current, and the sensor is not reported offline until that date passes. The console does the same (`lib/store.ts` `withSensors`, `lib/age.ts` `ageSeconds` clamps to 0). This breaks R-UI-02 and R-OPS-01. The README mentions wrong sensor clocks, but not that the state stays wrong after the clock is corrected.
*Reproduce:* publish one valid reading for `gs-test` with `ts` a year ahead, then normal readings, then stop.
*Fix direction:* dead-letter readings dated more than a small tolerance ahead of the receiver's clock (requirement first); decide how to repair a row already poisoned.

### Impact 2

**3. A failed load of stored data is never retried.** `Console.tsx:51-61` runs `reload` only on connect and on an area change. If the API is briefly unavailable at that moment, the "Stored data could not be loaded" banner stays while live data flows, and the event list stays empty. One failing endpoint also discards the other two answers (`Promise.all`).
*Fix direction:* retry with a delay while `loadError` is set; use `Promise.allSettled`.

**4. After a reconnect, the chart and track of the selection are not fetched again.** `SensorCharts.tsx:17-31` fetches only when the sensor changes, `MapView.tsx:220-243` only when the selected aircraft changes. After a feed outage the chart shows a gap although the database has the readings, and the track joins the two sides with a straight line that looks like measured positions.
*Fix direction:* pass a "connection generation" into both effects.

**5. Delivery delay is hidden by the clock correction.** `connection.ts` sets the clock offset to `heartbeat.ts - Date.now()` on arrival (`Console.tsx:81`). If messages arrive L seconds late (congested link, slow client), the console's clock is moved back by L and the data looks L seconds fresher than it is.
*Fix direction:* estimate the offset from the smallest delay seen (keep the largest offset over a window), and mark the feed as lagging when a heartbeat falls far behind it.

**6. A record the database can never accept blocks its partition for ever.** `AppConfig.java:30-34` retries every storage error without limit. One way to get such a record: `originCountry` containing a NUL character passes `StateVectorMapper.java:54` and the contract (ADS-B messages are not validated before publishing), but PostgreSQL rejects it in a `text` column.
*Fix direction:* retry connection errors for ever, send data errors (`DataIntegrityViolation`, invalid encoding) to a dead-letter topic.

**7. Readings published while `ingest` is down are lost, which the documentation does not say.** `services/ingest/src/main/resources/application.properties:39-49` sets no persistent MQTT session (the library default is a clean session), and `infra/mosquitto/mosquitto.conf:5` has `persistence false`. `README.md:419` calls MQTT → Kafka delivery "at least once". Not verified: whether the MQTT client acknowledges a message before Kafka has accepted it, as opposed to after it (the class comment in `TelemetryBridge` says after). If before, readings in flight during a crash are lost too.
*Fix direction:* either set `auto-clean-session=false` and test a restart of `ingest`, or document the loss.

**8. The safety hook misses several forms it is meant to block** (from reading `block-dangerous.mjs:34-64`; not run): a recursive delete whose broad target is in quotes; a forced push written with a global git option between `git` and `push`; a `DELETE` without `WHERE` on a schema-qualified table; `TRUNCATE` without the word `TABLE`. The README calls the hooks a safety net, not a sandbox.
*Fix direction:* add each form to `block-dangerous.test.mjs` first, then widen the rules.

### Impact 1

9. **`pnpm stack:up` after `pnpm cms:up` silently disconnects the console from the CMS**: `compose.yaml:203` defaults `CMS_URL` to empty and the web container is recreated without it, while the CMS keeps running.
10. **Deleted example content comes back**: `cms/src/index.ts:37-44` seeds notices and sites whenever their count is zero, so deleting every notice restores the demo notice at the next restart.
11. **Two of the three "cannot change content" checks prove nothing**: `scripts/cms.sh:41` sends `PUT` and `DELETE` to the collection URL, which has no such routes whatever the permissions. Sensor sites are not checked at all.
12. **A Kafka outage delays status detection**: the outbox publisher and the status monitor share Spring's single default scheduler thread, and a send can block for 10 s or more (`Outbox.java:48`).
13. **Charts can cut off data**: `SensorCharts.tsx:19` asks for 600 readings; with an interval under 1.5 s the first part of the 15 minutes shows as missing.
14. **A sensor marker never moves**: `MapView.tsx:201` sets its position only when the marker is created.
15. **Simulator input handling** (reproduced in isolation with Node): a non-numeric `SIM_INTERVAL_MS` such as `2s` becomes a 1 ms interval; a request target such as `//` makes `new URL` in `opensky-mock.ts:24` throw inside the request handler, which would end the process.
16. **Optional fields left out of a message show as `NaN`**: the contract lets `headingDeg`, `velocityMs` and the altitudes be absent, `isAdsbState` accepts that, and the formatting checks only for `null`. The services in this repository always send `null`, so it affects other producers only.
17. **A failing service test leaves the stack stopped**: `scripts/verify.sh` pauses the stack and, under `set -e`, has no trap to start it again.
18. **The README check ignores `cms/`**: it is not in `WATCHED` in `readme-check.mjs:13`.

## Gaps in the tests

| Missing test | Related finding |
|---|---|
| Map style unreachable: live data still arrives | 1 |
| Reading dated in the future | 2 |
| Stored-data load fails, then succeeds | 3 |
| Chart and track after a reconnect | 4 |
| Delayed heartbeats | 5 |
| A record that cannot be stored does not block the next one | 6 |
| Restart of `ingest` with sensors publishing; Kafka write failure (`nack` path) | 7 |
| The HTTP 429 answer is turned into `RateLimitedException` (only the exception itself is tested) | F4 |
| The console's `/api/v1` and `/api/cms` routes (path rejection, upstream down) | F16, F21 |
| Components (`Console`, `MapView`, `SensorCharts`) outside the browser tests, which need the whole stack | F13 to F17 |

## Suggested order

1. Findings 1 and 2: they show data as current or live when it is not.
2. Findings 3 and 4: small console changes that fit together.
3. Findings 6 and 7: what can be lost or stuck between the brokers and the database.
4. The rest.
