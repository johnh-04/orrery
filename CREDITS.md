# Credits

The source code is MIT-licensed (see `LICENSE`). The data and images below are **not** covered by
that licence; they keep their own terms. Please keep this file with any redistribution.

## Ephemerides and reference data

- **Astronomy Engine** by Don Cross — MIT. Planetary (VSOP87), lunar and Galilean-moon theories,
  IAU 2015 rotation of the Sun, planets, Moon and Pluto, eclipse/transit/season searches.
  <https://github.com/cosinekitty/astronomy>
- **JPL Solar System Dynamics** (NASA/JPL-Caltech): planetary satellite mean elements
  (<https://ssd.jpl.nasa.gov/sats/elem/>), Small-Body Database orbits for Ceres, Eris, Haumea,
  Makemake and 1P/Halley, and Horizons reference states used in the unit tests.
- **IAU Working Group on Cartographic Coordinates and Rotational Elements** (Archinal et al.,
  reports 2009 and 2015): satellite pole and prime-meridian models.
- Physical data: **NASA NSSDCA** planetary and satellite fact sheets.

## Stars and constellations

- **d3-celestial** by Olaf Frohn — BSD-3-Clause (<https://github.com/ofrohn/d3-celestial>): star,
  star-name and constellation data, derived from the **HYG database** (David Nash; Hipparcos, Yale
  Bright Star and Gliese catalogues). `scripts/build-stars.mjs` extracts stars to V = 6.5.

## Textures

The textures in `packages/core/public/textures/` (hi = JPEG 4K/8K, lo = KTX2 2K) were produced by
`npm run textures` from the public-domain NASA/USGS images below (NASA and USGS images are not
copyrighted in the United States; credit is requested, and no endorsement is implied). Where the
agency's own site was not reachable, the identical file was taken from the GitHub repository listed:
[alexmensch/stellata](https://github.com/alexmensch/stellata) documents source, licence and URL of
each file in `data/textures/src/README.md`. Corrections applied (orientation, gap fill,
desaturation of enhanced-colour mosaics) are listed in `scripts/textures.mjs`.

| Texture key                                                                                                                                                | Source                                                                                                                    | Credit                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `earth_day`, `earth_spec` (derived ocean mask)                                                                                                             | Blue Marble Next Generation, April 2004, 8192 px (NASA Earth Observatory) — via stellata                                  | NASA Earth Observatory                       |
| `earth_night` (city lights extracted)                                                                                                                      | Black Marble 2016 `BlackMarble_2016_3km.jpg` — GitHub mirror SnowingFox/space-engine                                      | NASA Earth Observatory / Suomi NPP VIIRS     |
| `earth_clouds`                                                                                                                                             | Blue Marble cloud layer `cloud_combined_8192.png` — GitHub mirror Prograda/Skybolt                                        | NASA Goddard Space Flight Center             |
| `moon_day`                                                                                                                                                 | NASA SVS CGI Moon Kit, LRO LROC WAC colour map (svs.gsfc.nasa.gov/4720) — via stellata                                    | NASA's Scientific Visualization Studio       |
| `mercury_day`                                                                                                                                              | MESSENGER MDIS global mosaic, PIA15063 — via stellata                                                                     | NASA/JHU-APL/Carnegie Institution            |
| `mars_day`                                                                                                                                                 | USGS Viking MDIM 2.1 colourised global mosaic — via stellata                                                              | NASA/JPL/USGS                                |
| `jupiter_day`                                                                                                                                              | Cassini global map, PIA07782 — via stellata                                                                               | NASA/JPL/Space Science Institute             |
| `io_day`, `europa_day`, `ganymede_day`, `callisto_day`                                                                                                     | USGS Voyager–Galileo SSI global mosaics — via stellata                                                                    | NASA/JPL/USGS (Ganymede also DLR)            |
| `mimas_day`, `enceladus_day`, `tethys_day`, `dione_day`, `rhea_day`, `iapetus_day`                                                                         | Cassini ISS global colour mosaics PIA18437, PIA18435, PIA18439, PIA18434, PIA18438, PIA18436 (Schenk 2014) — via stellata | NASA/JPL-Caltech/Space Science Institute/LPI |
| `triton_day`                                                                                                                                               | Voyager 2 global colour mosaic PIA18668 (Schenk 2014) — via stellata                                                      | NASA/JPL-Caltech/LPI                         |
| `pluto_day`                                                                                                                                                | New Horizons global mosaic PIA11707 — via stellata                                                                        | NASA/JHU-APL/SwRI                            |
| `saturn_day`, `titan_day`, `neptune_day`, `phobos_day`, `deimos_day`, `charon_day`, `miranda_day`, `ariel_day`, `umbriel_day`, `titania_day`, `oberon_day` | [nasa/NASA-3D-Resources](https://github.com/nasa/NASA-3D-Resources) `Images and Textures/`                                | NASA/JPL-Caltech/USGS/SSI/JHU-APL/SwRI       |

The Sun, Venus (its visible face is cloud), Uranus, Amalthea, Nereid, Ceres, Eris, Haumea,
Makemake, Halley's nucleus and the rings of Saturn, Uranus and Neptune use procedural shaders.

## Software

three.js (MIT) · Vite and vite-plugin-pwa (MIT) · Workbox (MIT) · Electron, electron-builder,
electron-updater, electron-store (MIT) · Capacitor and plugins (MIT) · KTX-Software / Basis Universal
transcoder (Apache-2.0) · ktx2-encoder (MIT, Basis Universal WASM) · sharp (Apache-2.0) · png2icons (MIT).

The ambient soundtrack is synthesised in real time with Web Audio; it contains no recordings.
