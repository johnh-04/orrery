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

The `.ktx2` files in `packages/core/public/textures/` were produced by `npm run textures` from the
public-domain NASA images below (NASA images are not copyrighted in the United States; NASA asks to
be credited and not to be implied as endorsing the product). Where NASA's own site was not
reachable, the identical NASA file was taken from the GitHub repository listed, unmodified.

| Texture keys                                                                                                  | Source image                                                                                | Obtained from                                                                              | Credit                                   |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------- |
| `earth_day`, `earth_spec` (derived ocean mask)                                                                | Blue Marble (NASA Visible Earth), 4050×2025                                                 | [nasa/virgo](https://github.com/nasa/virgo) `src/virgo/images/earth/earth_4050x2025.png`   | NASA Earth Observatory                   |
| `earth_night` (city lights extracted)                                                                         | Black Marble 2016, `BlackMarble_2016_3km.jpg`                                               | GitHub mirror SnowingFox/space-engine `assets-src/raw/nasa/`                               | NASA Earth Observatory / Suomi NPP VIIRS |
| `earth_clouds`                                                                                                | Blue Marble cloud layer, `cloud_combined_8192.png`                                          | GitHub mirror Prograda/Skybolt `Assets/Globe/Environment/Cloud/`                           | NASA Goddard Space Flight Center         |
| `moon_day`                                                                                                    | LRO colour map `lroc_color_poles_4k.jpg` (CGI Moon Kit, svs.gsfc.nasa.gov/4720)             | [nasa/virgo](https://github.com/nasa/virgo) `src/virgo/images/moon/`                       | NASA's Scientific Visualization Studio   |
| `mars_day`, `phobos_day`, `deimos_day`                                                                        | NASA 3D Resources — Mars, Phobos, Deimos                                                    | [nasa/NASA-3D-Resources](https://github.com/nasa/NASA-3D-Resources) `Images and Textures/` | NASA/JPL-Caltech/USGS                    |
| `jupiter_day`, `io_day`, `europa_day`, `ganymede_day`, `callisto_day`                                         | NASA 3D Resources — Jupiter and Galilean moons (Io = “Io (B)”)                              | nasa/NASA-3D-Resources                                                                     | NASA/JPL-Caltech/USGS                    |
| `saturn_day`, `mimas_day`, `enceladus_day`, `tethys_day`, `dione_day`, `rhea_day`, `titan_day`, `iapetus_day` | NASA 3D Resources — Saturn and moons                                                        | nasa/NASA-3D-Resources                                                                     | NASA/JPL-Caltech/Space Science Institute |
| `miranda_day`, `ariel_day`, `umbriel_day`, `titania_day`, `oberon_day`                                        | NASA 3D Resources — Uranian moons (Voyager 2; unimaged regions filled with the mean colour) | nasa/NASA-3D-Resources                                                                     | NASA/JPL-Caltech/USGS                    |
| `neptune_day`, `triton_day`                                                                                   | NASA 3D Resources — Neptune, Triton (Voyager 2; unimaged regions filled)                    | nasa/NASA-3D-Resources                                                                     | NASA/JPL-Caltech/USGS                    |
| `pluto_day`, `charon_day`                                                                                     | NASA 3D Resources — Pluto, Charon (New Horizons)                                            | nasa/NASA-3D-Resources                                                                     | NASA/JHUAPL/SwRI                         |

The Sun, Mercury, Venus (its visible surface is cloud), Uranus, Amalthea, Nereid, the other dwarf
planets, Halley's nucleus and Saturn's, Uranus' and Neptune's rings use procedural shaders.

## Software

three.js (MIT) · Vite and vite-plugin-pwa (MIT) · Workbox (MIT) · Electron, electron-builder,
electron-updater, electron-store (MIT) · Capacitor and plugins (MIT) · KTX-Software / Basis Universal
transcoder (Apache-2.0) · ktx2-encoder (MIT, Basis Universal WASM) · sharp (Apache-2.0) · png2icons (MIT).

The ambient soundtrack is synthesised in real time with Web Audio; it contains no recordings.
