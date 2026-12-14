# Orrery

[![CI](https://github.com/johnh-04/orrery/actions/workflows/ci.yml/badge.svg)](https://github.com/johnh-04/orrery/actions/workflows/ci.yml)
[![Pages](https://github.com/johnh-04/orrery/actions/workflows/pages.yml/badge.svg)](https://johnh-04.github.io/orrery/)
[![Release](https://img.shields.io/github/v/release/johnh-04/orrery?sort=semver)](https://github.com/johnh-04/orrery/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

An immersive, scientifically accurate 3D explorer of the real Solar System — for **macOS, Windows,
iPhone, iPad, Android and the web**, from one TypeScript + Three.js codebase.

Every position, rotation and orientation is computed for the selected date and time: seasons, lunar
phases and libration, Saturn's ring tilt, eclipses and transits all _emerge from the geometry_.

| Earth                                | Saturn — ring shadows, planet shadow on the rings | iPhone                                 |
| ------------------------------------ | ------------------------------------------------- | -------------------------------------- |
| ![Earth](docs/screenshots/earth.jpg) | ![Saturn](docs/screenshots/saturn.jpg)            | ![iPhone](docs/screenshots/iphone.jpg) |

**Try it:** <https://johnh-04.github.io/orrery/> (installable PWA, works offline).
Download desktop and Android builds from [Releases](https://github.com/johnh-04/orrery/releases).

## Accuracy

| What                                  | Source                                                                 | Typical accuracy            |
| ------------------------------------- | ---------------------------------------------------------------------- | --------------------------- |
| Planets, Pluto                        | astronomy-engine (VSOP87, Pluto integration)                           | < 1″ (planets)              |
| Moon                                  | astronomy-engine (ELP/MPP02 subset)                                    | ~10 km (tested vs Horizons) |
| Io, Europa, Ganymede, Callisto        | astronomy-engine (L1.2)                                                | arc-seconds                 |
| Other moons                           | JPL mean elements + nodal/apsidal precession, phase fitted to Horizons | 0.1–3° along the orbit      |
| Ceres, Eris, Haumea, Makemake, Halley | JPL SBDB osculating elements (two-body)                                | good for years around epoch |
| Rotation of Sun, planets, Moon, Pluto | IAU 2015 (astronomy-engine `RotationAxis`)                             | IAU model                   |
| Rotation of satellites, Ceres, Charon | IAU WGCCRE elements incl. periodic terms (`src/astro/bodies.ts`)       | IAU model                   |
| Earth                                 | precession–nutation + Greenwich apparent sidereal time                 | sub-solar point < 0.05°     |

Time runs in UTC; the ephemerides use TT/TDB (ΔT from astronomy-engine). Frame: ICRF/J2000,
heliocentric, km, float64. The **debug panel** (Settings → Debug panel) shows, for the selected body,
heliocentric J2000 ecliptic longitude/latitude, distances in AU, geocentric RA/Dec, the sub-solar
point, the pole and the prime-meridian angle W, so you can compare with
[JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) (use _geometric_ states; Horizons observer tables
include light time).

Unit tests (`packages/core/test`) check the model against Horizons reference values.

## Project layout

```
packages/core     the whole app — Vite + TypeScript + Three.js (WebGL2)
  src/astro       time, catalogue, ephemerides, Kepler, IAU rotation, events, derived info
  src/render      renderer (log depth, HDR, ACES, bloom), body shaders, sky, belts, comet
  src/camera      orbit · free flight · surface · fly-to
  src/input       mouse/trackpad/pen, touch gestures, keyboard, thumbstick, gamepad, gyroscope
  src/ui          glass UI (desktop layout ↔ iPhone bottom sheet), debug panel
  src/platform    platform detection, persistence adapters, native bridge
apps/desktop      Electron wrapper (electron-builder, electron-updater)
apps/mobile       Capacitor wrapper (ios/ Xcode project, android/ Android Studio project)
scripts/          icons, stars, textures, version sync
.github/workflows ci.yml · pages.yml · release.yml
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design.

## Requirements

- **Node.js 24** (Capacitor 9's CLI requires it; the web and desktop builds also work on Node 22)
- macOS builds: a Mac with Xcode (latest stable) for iOS; any Mac for the `.dmg`
- Android: Android Studio (or the SDK) and **JDK 21** (required by Capacitor 9 / Android Gradle Plugin 9)
- Optional: [KTX-Software](https://github.com/KhronosGroup/KTX-Software/releases) (`toktx`) for 8K texture conversion

```bash
git clone https://github.com/johnh-04/orrery.git
cd orrery
npm ci
```

## Run in development

| Platform   | Command                                                                                      |
| ---------- | -------------------------------------------------------------------------------------------- |
| Web        | `npm run dev` → <http://localhost:5173> (also reachable from phones on the same Wi-Fi)       |
| Desktop    | `npm run dev` in one terminal, `npm run dev:desktop` in another (Electron loads the dev URL) |
| iOS        | `npm run cap:ios` → Xcode opens; pick a simulator or device and press ▶                      |
| Android    | `npm run cap:android` → Android Studio opens; press ▶                                        |
| Smoke test | add `?test-cube` to any URL to show a spinning cube (stage-1 check of a wrapper)             |

## Build

### macOS `.dmg` (universal: Apple Silicon + Intel)

```bash
npm run dist:mac        # → apps/desktop/release/Orrery-<version>-mac-universal.dmg (+ .zip for auto-update)
```

Unsigned builds open with right-click → **Open** the first time. To **sign and notarize** later:
get a _Developer ID Application_ certificate, then set `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`,
`APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` and run
`cd apps/desktop && npx electron-builder --mac --universal -c.mac.notarize=true`.
In CI this happens automatically when the secrets exist ([SECRETS.md](SECRETS.md)).

### Windows installer (NSIS, x64)

```bash
npm run dist:win        # → apps/desktop/release/Orrery-<version>-win-x64.exe
```

Build on Windows (or let the Release workflow do it). Without a code-signing certificate SmartScreen
shows a warning; set `WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD` to sign.

### iOS — run on a real iPhone/iPad

1. `npm run cap:ios` (builds the web app, syncs, opens `apps/mobile/ios/App/App.xcodeproj`).
2. In Xcode select the **App** target → _Signing & Capabilities_ → choose your Team (a free Apple ID
   works for your own devices; the App Store needs the paid Apple Developer Program).
3. If `com.gpmartello.orrery` is taken by another team, change the Bundle Identifier.
4. Connect the device, select it in the toolbar, press ▶. On the device, trust the developer in
   _Settings → General → VPN & Device Management_ the first time.

### Android APK / AAB

```bash
npm run android:apk     # → apps/mobile/android/app/build/outputs/apk/release/
npm run android:aab     # → apps/mobile/android/app/build/outputs/bundle/release/
```

To sign locally create `apps/mobile/android/keystore.properties` (git-ignored):

```properties
storeFile=/absolute/path/release.jks
storePassword=…
keyAlias=orrery
keyPassword=…
```

For a quick install on a phone: `npm run cap:sync && cd apps/mobile/android && ./gradlew installDebug`.

### PWA

```bash
npm run build:web       # → packages/core/dist (base "/")
npm run build:pages     # → base "/orrery/" for GitHub Pages
```

## Deploy the PWA to GitHub Pages

1. Repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Push to `main`: `.github/workflows/pages.yml` builds and deploys to
   `https://johnh-04.github.io/orrery/`. The manifest uses relative `start_url`/`scope` and the
   service worker is generated for the sub-path, so install and offline mode work there.

**Custom domain** (e.g. `orrery.gpmartello.com`): add a DNS `CNAME` record pointing to
`johnh-04.github.io`, then create `packages/core/public/CNAME` containing `orrery.gpmartello.com` and
set the domain in Settings → Pages. With the CNAME file present the workflow builds with base `/`.

## Releases, updates and CI

- **CI** (`ci.yml`, on pull requests and `main`): version sync check, typecheck, lint, Prettier,
  Vitest (ephemeris/rotation vs Horizons fixtures), web builds.
- **Release** (`release.yml`, on a new version in `package.json` pushed to `main`, or on tags `v*.*.*`): macOS `.dmg`/`.zip`, Windows `.exe`, Android
  `.apk`/`.aab`, iOS (signed `.ipa` + optional TestFlight upload when secrets exist, otherwise an
  unsigned compile check) — all attached to a GitHub Release with generated notes.
- **Auto-update**: the desktop app checks GitHub Releases (`electron-updater`) and shows an
  _Update available_ toast; the PWA shows _New version — tap to reload_ when the service worker updates.
- Signing secrets: [SECRETS.md](SECRETS.md). Publishing: [RELEASING.md](RELEASING.md).

## Textures

Real NASA maps (Blue Marble, Black Marble, Blue Marble clouds, LRO Moon, Mars, Jupiter, Saturn, the
Galilean moons, Saturn's and Uranus' moons, Triton, Pluto, Charon) ship as KTX2/Basis ETC1S in two
tiers: `hi` (4K, desktop) and `lo` (2K, phones). They load lazily when a body is large on screen,
are cached by the service worker on first use (offline afterwards) and are disposed when a body has
been tiny for a while (iOS WebGL memory limits). Bodies without a public-domain map use procedural
shaders. Sources and credits: [CREDITS.md](CREDITS.md).

To regenerate or add maps put equirectangular images in `assets/textures-src/<key>.jpg|png` and run
`npm run textures` (uses `toktx` if installed — which also enables 8K Earth maps — otherwise a
bundled WASM encoder).

## Controls

| Action                      | Desktop                                                                 | Touch                                          |
| --------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------- |
| Orbit / zoom / pan          | drag · wheel/pinch · right-drag or ⇧-drag                               | 1 finger · pinch · 2-finger drag, twist = roll |
| Select / fly to / info      | click · double-click · —                                                | tap · double-tap · long-press                  |
| Free flight                 | F, then WASD, R/C up/down, Q/E roll, ⇧ boost, mouse look (pointer lock) | thumbstick (left) + drag to look (right)       |
| Planets / moons             | 1–8 · Tab / ⇧Tab                                                        | system tree / search sheet                     |
| Orbit mode · overview       | O · Esc                                                                 | Follow button · —                              |
| Time                        | Space pause · [ ] speed · N now                                         | time pill (tap the date to expand)             |
| UI · search · photo         | H · ⌘F/Ctrl+F · P                                                       | ⋯ menu · ⌕ · Photo                             |
| Look around with the device | —                                                                       | Settings → Gyroscope (works in surface view)   |

Gamepads: left stick move/orbit, right stick look, triggers up/down or zoom, bumpers roll,
A fly to selection, B overview, Y free flight, X orbit, D-pad cycle moons.

## Store requirements

- **Apple App Store / TestFlight**: Apple Developer Program membership (99 USD/year), an App Store
  Connect app record for `com.gpmartello.orrery`, a _Distribution_ certificate and an _App Store_
  provisioning profile, an App Store Connect API key for CI uploads, privacy details (the app collects
  no data; location is used on-device only) and screenshots for each device size.
- **Mac App Store** is not configured (the `.dmg` is distributed directly with Developer ID + notarization).
- **Google Play**: Play Console account (one-time 25 USD), upload the **AAB**, enrol in Play App
  Signing (your keystore becomes the upload key), complete the Data safety form, content rating and
  target-API requirements.
- **Microsoft Store** (optional): electron-builder can also produce an `appx` target.

## Licence

Code: [MIT](LICENSE). Images and data keep their own licences — see [CREDITS.md](CREDITS.md).
