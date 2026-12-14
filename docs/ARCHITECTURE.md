# Architecture

## One codebase, four shells

```
                ┌──────────────────────── packages/core (Vite · TS · Three.js) ────────────────────────┐
                │  astro/  ──►  app/App  ──►  render/  (WebGL2)          ui/  (DOM, glass panels)      │
                │                 ▲   ▲                                                                │
                │          camera/   input/            platform/ detect · storage · native             │
                └─────────────────────────────────────────────┬──────────────────────────────────────┘
         vite build --mode pages │            vite build --mode app (base "./", no SW)
                    ┌────────────┴─┐        ┌───────────────┴───────────────┐
                    │ PWA / Pages  │        │ apps/desktop (Electron)        │ apps/mobile (Capacitor)
                    │ SW + manifest│        │ app:// protocol, preload bridge│ iOS (SPM) · Android (Gradle)
                    └──────────────┘        └────────────────────────────────┘
```

- **Platform detection** (`platform/detect.ts`) decides shell (`electron`/`capacitor`/`web`), OS,
  device class (desktop/tablet/phone) and touch. It drives the UI layout (`layout-desktop` vs
  `layout-phone`), quality presets and input options.
- **Persistence** (`platform/storage.ts`): one async key/value API; adapters for electron-store
  (through the preload bridge), Capacitor Preferences and `localStorage` (try/catch, memory fallback).
- **Native bridge** (`platform/native.ts`): screenshots (save dialog / Photos / Gallery / download),
  haptics, status bar, splash, app pause, desktop menu and auto-update events.

## Simulation (`src/astro`)

- `time.ts` — the clock (UTC ms, rate, pause) and `SimTime` (UT and TT days since J2000).
- `bodies.ts` — catalogue: physical data, ephemeris source, rotation model, presentation hints.
- `ephemeris.ts` — heliocentric ICRF positions in km (float64) and body-fixed → ICRF matrices:
  - astronomy-engine for planets, Pluto, the Moon (geocentric) and the Galilean moons;
  - `kepler.ts` mean elements in the Laplace plane / parent equator / ecliptic with sidereal mean
    motion and nodal/apsidal precession for the other moons; two-body elements for small bodies;
  - rotation: IAU (`RotationAxis`) for the Sun, planets, Moon and Pluto; IAU WGCCRE formulae with
    periodic terms for satellites, Ceres and Charon; Earth = Rz(GAST) then precession–nutation.
- `info.ts` — osculating orbit, % of orbit since periapsis, seasons from the sub-solar latitude
  trend, distances, light time, debug values. `events.ts` — eclipses, transits, oppositions,
  equinoxes and solstices, lunar phases via astronomy-engine searches.

Nothing is animated by hand: libration, ring tilt, seasons and phases are consequences of the
positions and orientations.

## Rendering (`src/render`)

- **Floating origin**: the camera lives in float64 (`CameraController.pos`); each frame every object
  is placed at `display − camera` and converted to float32, so the camera is always at the origin
  and nothing jitters near a surface even 40 AU from the Sun.
- **Logarithmic depth buffer** + adaptive near plane (30 % of the altitude): a 2 m surface view and
  a 50 AU overview fit in one frustum.
- **Lighting**: the Sun is the only light; irradiance ∝ 1/d². Lambert for bodies with atmospheres,
  Lommel–Seeliger for airless regolith; earthshine/planetshine as a small directional term from the
  parent. HDR render target → UnrealBloom → ACES tone mapping with **auto-exposure** that partially
  compensates the inverse-square law (like a camera). Overlays (orbits, grid, lines) cancel the
  exposure so they keep their colour.
- **Shadows** are analytic in the fragment shader: up to six spherical occluders per body with
  penumbra (eclipses, Galilean shadow transits), ring shadows on the planet (ray–plane + ring
  opacity profile) and the planet's shadow on the rings (ray–sphere).
- **Sky**: real stars (RA/Dec, flux from V magnitude, colour from B–V → temperature → RGB), the Milky
  Way computed in galactic coordinates (IAU ICRF→galactic matrix), constellation lines, ecliptic.
- **Belts**: instanced points whose Kepler elements are solved in the vertex shader (they orbit).
- **Comet**: coma sprite, ion tail along the anti-solar direction, curved dust tail mixed with −v;
  activity grows as the heliocentric distance shrinks.
- **Textures**: KTX2/Basis (`textures.ts`), two tiers, lazy-loaded when a body exceeds ~20 px and
  disposed after 15 s of not being needed; procedural shader fallback for every body.

## Camera and input

`CameraController` modes: **orbit** (damped azimuth/elevation/log-distance around the focus, pan,
twist roll), **free** (6-DOF quaternion, speed ∝ altitude of the nearest body, position stored
relative to an anchor body so you move with it), **surface** (lat/lon on the body, heading/pitch or
gyroscope in local East-North-Up), **fly-to** (slerped direction + log-interpolated distance relative
to the moving target, eased).

`Input` merges pointer events (mouse, trackpad, Apple Pencil as `pen`, touch with pinch/pan/twist,
double-tap, long-press), keyboard, the virtual thumbstick and the Gamepad API into one per-frame
`CameraInput`. `Gyro` converts DeviceOrientation (W3C Z-X'-Y'' angles, screen orientation, iOS
compass calibration) into a camera quaternion.

## Performance

- Quality presets (`quality.ts`) chosen per device: sphere segments, texture tier, bloom, render
  scale, belt particle counts.
- Dynamic resolution: the renderer watches frame times and scales the pixel ratio between 50 % and 100 %.
- Frame-rate cap 30/60/120; **render on demand**: when time is paused and nothing moves, frames are skipped.
- Rendering stops while the app is in the background (visibility / Capacitor `appStateChange`).
