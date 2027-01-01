# Vox Desktop

Vox Desktop is the macOS app for working with the Vox assistant. Talk to the assistant, capture meetings and review their transcripts and recaps, and link services in Connections to bring activity into Timeline. Meeting capture runs on the Mac. [Vox Core](https://github.com/vox-suite/vox-core) handles sign-in, connector sync, and saved records.

## Get started on macOS

1. Download the Apple Silicon `.dmg` from the [latest Desktop release](https://github.com/vox-suite/vox-desktop/releases/latest).
2. Open the disk image, drag **Vox** to **Applications**, then open it and sign in with Google.
3. Open **Meetings** to record or review a meeting, or **Connections** to link a service and send its activity to **Timeline**. Open **Settings → General → macOS permissions** to review microphone and system audio access before recording. The guide also covers optional location, notification and Slack access. It never starts capture.

Vox checks for signed releases on launch and hourly. Open **Settings → General → Software updates** to check immediately. Vox downloads and verifies updates automatically. Click the download icon beside Settings to install and restart once the update is ready. Installation and restart wait for you to retry after recording or transcription finishes. A push to main only changes the version. Clients receive an update once the signed release and its `latest.json` are published.

For a source checkout, follow [Local development](#local-development) below. It requires Node.js and npm, Rust, and the macOS build tools. For details on developer-distributed macOS builds, see the installation notes on the release page.

## App screenshots

Vox Desktop 0.1.21 with sample data.

### Meetings

Review a meeting recap, see how participants responded, and jump to supporting transcript excerpts.

![Vox Meetings showing a product planning recap, transcript references, and meeting details](docs/screenshots/meetings.webp)

### Timeline

See activity from connected services together and open individual events for details.

![Vox Timeline showing a day of meetings, listening, gaming, and other activity](docs/screenshots/timeline.webp)

### Connections

See how linked services connect to Vox and check each account’s sync status.

![Vox Connections showing the connector graph and a synced PlayStation account](docs/screenshots/connections.webp)

## Technical details

### Map home

Signed-in home is a **stylized dark 3D city map** (MapLibre + OpenFreeMap) — extruded buildings, wireframe streets, mission-control HUD — not photorealistic satellite. Vox can drive the map: scenes arrive as `map_scene` frames on the live socket (`GET /v1/me/map/scene` on start). See `docs/superpowers/specs/2026-10-04-map-scenes-design.md`.

Optional place naming uses the same **`GOOGLE_MAPS_API_KEY`** as Core via **Places API (New)** `searchNearby`:

```text
GOOGLE_MAPS_API_KEY=AIza…
```

Enable **Places API (New)** on that key if you want building/place labels. The map tiles themselves do not require Google.

### Auth model

Production Google sign-in uses the **app deep link** `vox://auth/callback` (not a localhost HTTP server).

Flow:

1. App opens the system browser to Supabase Google OAuth with **PKCE**.
2. After Google approves, the browser redirects to `vox://auth/callback?code=…&state=…`.
3. The OS delivers that URL to the Vox app (no public port, no `127.0.0.1` listener).
4. App verifies `state`, exchanges `code` + `code_verifier` for tokens, then calls Core `/v1/auth/exchange`.
5. Session is stored in the OS keychain.

Email OTP never uses a redirect URL.

In Supabase Auth → URL configuration, allow:

```text
vox://auth/callback
```

### Local development

1. Run `cp .env.example .env` and fill in the public settings for your development project. If Core serves Connectors at a separate origin, set `VOX_CONNECTOR_API_URL` too.
2. In Supabase Auth → URL configuration, allow **both**:
   ```text
   vox://auth/callback
   http://127.0.0.1:17843/auth/callback
   ```
3. Run from repo root:

```sh
npm ci
set -a
source .env
set +a
npm run tauri dev
```

Frontend is **React + Vite + Tailwind + shadcn**, using the shared Vox theme. Rust backend stays in `src-tauri/`.

Debug builds (`cargo tauri dev` / `npm run tauri dev`) use the loopback URL automatically. macOS routes `vox://` to `/Applications/Vox.app`, so deep-link login does not reach the debug binary — the localhost callback fixes that. Release builds keep `vox://auth/callback`.

Quit any other Vox window before signing in so port `17843` is free.

Nothing secret to Vox servers (service tokens, host secrets, JWT signing keys) is shipped in the app.

### Build locally

```sh
npm run build:app        # release build + installer (.app/.dmg, .msi, ...)
npm run build:app:debug  # faster, unoptimized build for local testing
```

Without the `VOX_*` variables from the table below exported first, the build picks up whatever's in `.env` (loopback dev values). Without an Apple signing cert configured locally, the output is unsigned — same Gatekeeper quarantine step as the CI builds below applies.

### Local meeting-recording prototype

The isolated [meeting prototype](tools/meeting-prototype/README.md) evaluates separate microphone/system capture and local Whisper transcription on macOS and Windows. It is developer-only and does not upload audio or change the shipping desktop UI. See its README for setup, explicit recording commands, and verification limits.

### Release pipeline

Each push to `main` triggers the [version workflow](.github/workflows/version.yml). It commits one patch bump across npm, Tauri and Cargo, including both lockfiles. Wait for the workflow and run `git pull --ff-only` before building locally or starting another change. Rebuilding the same checkout keeps its version. Run `node scripts/desktop-version.mjs check` to verify the version.

Include [release notes](RELEASE.md) with the changes on main. Wait for the version workflow and fast-forward main. To publish, dispatch the [Desktop release workflow](.github/workflows/release.yml) from main or push a stable tag matching the checked-in version, such as `v0.1.50`. Both paths require the current main commit. The workflow verifies the Apple Silicon installer and checks the updater signature against the embedded public key before publishing.

The release uses public application settings and the `production` GitHub environment:

| Name                     | Purpose                                     |
| ------------------------ | ------------------------------------------- |
| `VOX_SUPABASE_URL`       | Public Supabase project URL                 |
| `VOX_SUPABASE_ANON_KEY`  | Public Supabase anon / publishable key      |
| `VOX_API_URL`            | Core API origin set by the release workflow (`https://api.callvox.in`)  |
| `VOX_BRIDGE_URL`         | Bridge origin set by the release workflow         |
| `VOX_OAUTH_REDIRECT_URI` | Optional; defaults to `vox://auth/callback` |

Keep Apple/Tauri signing material in **secrets**, not variables.

Public config is injected at **build time** via `src-tauri/build.rs`. End users never set env vars.

### Production backend checklist

- Deploy Bridge + Core with desktop channel + Caddy `/v1/*` → Core.
- Core: `SUPABASE_URL` points at the same Supabase project (JWKS ES256 verify). Optional `SUPABASE_JWT_SECRET` only for legacy HS256 tokens.
- Remote control of the Mac is off by default. The user turns it on from the Desktop Link tile; every command still needs a spoken confirmation and is logged to `~/.config/vox/remote-commands.log`.

### Meeting recaps

The **Summary** tab shows the meeting recap, responses supported by transcript evidence, and improvement tips when those sections are available. **Transcript** shows the timed speaker turns. Capture and recovery jobs are local to the Mac. When cloud transcription is enabled, audio goes through the configured Core transcription service, and saved meetings belong to Core’s Database module.

### Speech tools

Open **Meetings → Speech tools** to save a consenting speaker’s voice on this Mac or benchmark Whisper Base and Gemini on a chosen sample. The two workflows have separate consent controls. See [voice matching, removal and benchmark metrics](docs/meeting-adapters.md#saved-voices-on-macos).

### Actions

Choose **Settings → Actions → New action**. Slide the icon strip, enter a name, optionally add a reason, then rotate the wheel to Mark, Count, Measure, Time or Choose. Actions sync through your Core account. Hiding an action removes it from the controls and preserves its encrypted entries.

On macOS 14 and later, add Actions from the widget gallery. Select a row and record directly in the widget. If confirmation fails, **Retry** sends the same operation. The widget reads a limited, 24-hour capability refreshed hourly by a signed-in Vox session. Open Vox to renew it after a longer absence. Sign-out removes the local capability. Settings → Home controls the in-app shortcut.

The bundle hook needs full Xcode, WidgetKit and App Intents metadata tools. Use a Core deployment with the Actions routes and a configured public key. Keep the original widget bundle identifier and kind so existing placements carry over.

## Local diagnostics

Desktop writes newline-delimited JSON to `~/.Vox/logs/desktop.jsonl`. Three numbered backups rotate at 2 MiB per file. Files are local to the OS user. No automatic upload. Quit the app before deleting these files.

Group events by `run` and the per-process call counter. UTC timestamps mark events. Monotonic millisecond counters measure bootstrap, first packet, playback, queue size, holds, server clears and disconnections. The health sample runs every five seconds. A deliberate hold pauses the stall timer. Benchmark events are labeled separately. Fields exclude audio, prompts, text, access tokens, device names and raw exception messages.

A panic records a source location. UI failures record a category. After abnormal termination the next startup can report an unclean exit, including force quits and power loss. This is a signal to inspect OS crash reports and does not identify a particular cause. Diagnostics are best effort. If the disk or writer is unavailable or its bounded queue is full, events can be lost.
