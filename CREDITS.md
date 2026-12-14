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

The repository ships **without** image textures; the app draws procedural surfaces until you add
them with `npm run textures`. The table lists public-domain sources (NASA and USGS images are not
copyrighted in the United States; credit is requested). Check each page's terms before you
redistribute, and record the exact file you used.

| Key                                                    | Source (public domain)                                                 | Credit line                              |
| ------------------------------------------------------ | ---------------------------------------------------------------------- | ---------------------------------------- |
| `earth_day`                                            | NASA Visible Earth — _Blue Marble: Next Generation_                    | NASA Earth Observatory                   |
| `earth_night`                                          | NASA Earth Observatory — _Black Marble / Earth at Night_               | NASA Earth Observatory / NOAA NGDC       |
| `earth_clouds`                                         | NASA Visible Earth — _Blue Marble_ cloud layer                         | NASA Goddard Space Flight Center         |
| `earth_spec`                                           | derived from the Blue Marble land/water mask (white = water)           | NASA Earth Observatory                   |
| `moon_day`                                             | NASA Scientific Visualization Studio — _CGI Moon Kit_ (LRO colour map) | NASA's Scientific Visualization Studio   |
| `mercury_day`                                          | USGS Astrogeology — MESSENGER MDIS global mosaic                       | NASA/JHUAPL/Carnegie Institution/USGS    |
| `mars_day`                                             | USGS Astrogeology — Viking MDIM 2.1 colourised global mosaic           | NASA/JPL/USGS                            |
| `jupiter_day`                                          | NASA Photojournal PIA07782 — Cassini global map of Jupiter             | NASA/JPL/Space Science Institute         |
| `saturn_day`, `saturn_rings`                           | NASA Photojournal — Cassini ISS global map and ring brightness profile | NASA/JPL-Caltech/Space Science Institute |
| `io_day`, `europa_day`, `ganymede_day`, `callisto_day` | USGS Astrogeology — Voyager/Galileo global mosaics                     | NASA/JPL/USGS                            |
| `titan_day`                                            | USGS Astrogeology — Cassini ISS global mosaic of Titan                 | NASA/JPL/Space Science Institute/USGS    |
| `triton_day`                                           | USGS Astrogeology — Voyager 2 mosaic of Triton                         | NASA/JPL/USGS                            |
| `pluto_day`                                            | NASA/USGS — New Horizons global mosaic of Pluto                        | NASA/JHUAPL/SwRI/USGS                    |

Venus, Uranus, Neptune, the dwarf planets other than Pluto and the small moons always use the
procedural shaders: there are no complete public-domain visible-light maps of their surfaces.

## Software

three.js (MIT) · Vite and vite-plugin-pwa (MIT) · Workbox (MIT) · Electron, electron-builder,
electron-updater, electron-store (MIT) · Capacitor and plugins (MIT) · KTX-Software / Basis Universal
transcoder (Apache-2.0) · sharp (Apache-2.0) · png2icons (MIT).

The ambient soundtrack is synthesised in real time with Web Audio; it contains no recordings.
