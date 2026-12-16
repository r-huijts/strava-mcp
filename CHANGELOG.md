# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Fixed
- Use one uniform sample grid for all activity streams, keeping alignment and coverage consistent for negative, zero and noisy data (#93).

### Added
- Add the workout data schema for the planned `create-zwift-workout` tool, with power limited to 0.3–2.0 of FTP (or of threshold pace for runs), messages that must fall within their block, a 6-hour maximum, and unknown fields rejected (#89).
- Add the `.zwo` generator for the planned `create-zwift-workout` tool: it writes every block type with cadence and `<textevent>` messages, and XML-escapes all text (#89).
- Add the `create-zwift-workout` tool: it checks a structured workout against the workout schema, returns a short summary (total time, blocks, average power, in watts when the FTP is set) and the `.zwo` XML, and its description tells Claude to read recent training first, confirm the plan, and present the workout as a suggestion (#89).
- Report `normalized_power_estimated` next to `normalized_power`, true when the median gap between recorded points in the `time` stream is more than 5 s, so a caller can present a value built mostly from interpolation as an estimate instead of exact (#99).

### Removed
- Remove the source of the `format-workout-file` tool, which was never registered with the server, so no client could call it. A structured replacement is planned in #89 (#96).

### Changed
- Fetch the `time` stream for the normalized-power calculation when `watts` is requested without it, and leave the time stream out of the response unless the caller asked for it, so `normalized_power` is available without changing the shape that was requested (#99).

## 1.5.0 - 2026-12-07

### Added
- Show the athlete's FTP in `get-athlete-profile` (#88).
- Set MCP tool annotations on every tool, so a client can tell tools that only read data from tools that change something and ask before running them. `update-athlete-weight`, `star-segment`, `connect-strava`, `disconnect-strava` and the route export tools are marked as not read-only, and `openWorldHint` shows which tools call the Strava API (#97).

### Fixed
- Measure normalized power over a 30-second window on the time stream instead of 30 data points, so a `low` or `medium` resolution stream no longer reports a value averaged over a longer interval, fill the seconds inside a pause with zero power instead of interpolating across the stop, and leave the value out when no time stream is available (#94).

### Security
- Write `~/.config/strava-mcp/config.json` with mode `0600` and create its folder with mode `0700`, so other users on the same computer cannot read the client secret and tokens. A file or folder left by an earlier version is tightened the next time the config is saved (#86).
- Harden the local setup server that `connect-strava` starts: it now listens on `127.0.0.1` only, refuses requests for other host names, and requires a per-session token for the setup form and the reset link, so other devices on the network and other web pages cannot change the saved credentials.
- Send a random `state` value with the Strava authorization request and refuse a callback that does not return it, so a sign-in that this setup page did not start cannot connect another Strava account.
- Log failed requests as method, path, status and Strava's message only. Before, some logs contained the full request, which could include the access token, the client secret and the refresh token.

### Documentation
- State in the contributing guide that contributors can start on an issue right after commenting, without waiting for a reply or an assignment, and should check with anyone who already claimed it.
- Move the contributing guide out of the collapsed developer section, and state that AI tools are welcome as long as contributors take responsibility for what they submit.
- Update the README: compare this server with Strava's official connector, fix the Claude Code command, explain the `ROUTE_EXPORT_PATH` setting, correct the config priority and tool count, replace examples that need Extended Access, and expand the contributing guide. Make `TROUBLESHOOTING.md` a general page.

## 1.4.0 - 2026-12-06

### Added
- Add `get-activity-comments` tool that lists the comments on an activity, with cursor-based pagination (#47).

### Changed
- Require `@modelcontextprotocol/sdk` 1.32.2 or later, the version tested with Zod 4, and update locked dependency versions (#76).
- Set the `license` field in `package.json` to `MIT`, matching the `LICENSE` file (it said `ISC`).

### Fixed
- Keep segment-effort IDs exact. `list-segment-efforts` and `get-segment-effort` no longer round IDs above 2^53, and `get-segment-effort` accepts the ID as a string so it can be copied back from the list (#56).
- `explore-segments` keeps its `minCat` and `maxCat` climb-category filters when it retries after refreshing an expired access token; the retry used to drop them and return unfiltered segments (#79).
- `get-activity-comments` no longer fails validation when Strava returns an activity or comment ID above 2^53 (#82).

### Security
- Upgrade `zod` to `^4.6.7` to resolve GHSA-mrhx-c7xc-m3w5 and migrate Strava response schemas and validation error logging to Zod 4 (#77).

### Documentation
- Note in the README that Strava requires a subscription for API access (#64).

## 1.3.0 - 2026-12-05

### Added
- Add `get-athlete-shoes` tool (#31), `get-segment-leaderboard` tool (#34), `update-athlete-weight` tool (#36) and `get-activity-kudoers` tool (#49).
- Add `get-gear` tool that fetches a bike or pair of shoes by gear ID (`GET /gear/{id}`), and show the gear ID in `get-activity-details` so it can be passed to `get-gear`.
- Show Relative Effort (suffer score) in `get-activity-details` (#26).
- Add a `summary_only` mode to `get-activity-streams` (#33).
- `get-recent-activities` respects the athlete's measurement preference (#29).
- Show an icon that matches the activity's sport type (#41).
- Add an ESLint configuration, so `npm run lint` works (#71).
- Add Vitest test runner and regression tests for `get-all-activities` filtering and schema preservation.
- Add a stdio-based MCP smoke test script to validate tool behavior against the built `dist/server.js`.
- Add `perceived_exertion` data in activity detailed model.

### Changed
- `get-activity-streams` now defaults to `low` resolution to keep responses small (#33).

### Fixed
- `explore-segments` now returns a clear message when Strava refuses `segments/explore` (401/403): since September 1, 2026 the endpoint needs Strava Extended Access. Other errors are reported as before.
- Fix `get-all-activities` filtering by `activityTypes` by preserving `type` and `sport_type` fields from the Strava `athlete/activities` response schema.
- Handle Strava's 64-bit Activity and Athlete identifiers (effective June 1, 2027). IDs are now read from `id_str` and shown exactly instead of as a rounded JavaScript number, and tools that take an activity or athlete ID accept it as a string. A numeric ID beyond the safe integer range is rejected with a message asking for a string, rather than silently querying the wrong object.
- Show route IDs from `id_str` in `list-athlete-routes` and `get-route` so they can be passed back exactly.
- Show correct local start times for activities (#35).
- Restore swim and climb stats in `get-athlete-stats` (#27).
- Offer a way to recover from incorrect OAuth client credentials (#25).
- Accept athlete profiles without a `weight` field (#46).

### Security
- `scripts/setup-auth.ts` no longer prints access and refresh tokens (#58).
- Remove a debug log that wrote part of the access token to stderr (#69).

### Documentation
- Installation steps for MCP clients (#22) and documentation for `disconnect-strava`, `format-workout-file` and `get-server-version` (#54).
- Mention that Node.js 18 or later is required (#42).
