# Software stack

## Server

- OpenBSD with httpd and php-fpm. php-fpm runs chrooted to `/var/www`, so the application,
  its data and the SQLite file live below that directory.
- PHP 8.5 (8.4 at least, as composer.json requires) with pdo_sqlite, sqlite3, zip, simplexml, gd, intl, curl, xsl, and the core exif,
  fileinfo, zlib, xmlreader and xmlwriter extensions: gd makes the pictures the
  journal's images are shown as, at three sizes, fileinfo tells uploaded files' types, exif reads when and where a photo was
  taken (without exif, photos are kept but not placed), zlib checks that an uploaded
  recording is a compressed GPX file, xmlreader reads its line and start from it and the
  segments of rides that are merged, and
  xmlwriter writes the GPX exports.
- The journal's files and the days' media are uploads: httpd's `connection max request body` (1 MB by
  default, answered with 413 above it) and php-fpm's `upload_max_filesize` and
  `post_max_size` (2 MB and 8 MB by default) bound a photo's size, and that of a
  document kept with a day, which is sent as it is; phone photos need
  20 MB or so from all three, although a photo arrives as a JPEG of at most 2560 px made
  in the browser (see the frontend). JPEG, PNG and WebP are shown as images; a JPEG gets its
  EXIF placement. Making an image's pictures decodes it, which takes four bytes a pixel
  of php-fpm's `memory_limit`: some 20 MB for a photo as the browser sends it, 80 MB
  for the largest image that is decoded at all.
- A save sends the whole trip as one JSON body, so the same request body limits bound a
  trip's size. Tracks are stored as encoded lines of some six bytes a point: an imported
  trip of 1.5 million track points and 5,000 waypoints is an 8.4 MB body, which PHP
  checks and stores in about a second and under 100 MB.
- SQLite in WAL mode with foreign keys on, one database file.
- Mail over SMTP to the local smtpd at 127.0.0.1:25; PHP's `mail()` is not used (no
  sendmail inside the chroot).
- Composer packages: Slim 4.15 (routing, middleware, PSR-7 through slim/psr7 1.8), PHP-DI 7
  (container, autowiring), league/plates 3.6 (templates of the public pages), slim/csrf 1.5
  (form tokens), PHPMailer 7 (SMTP). PHPUnit 12 for tests.

## Frontend

- SolidJS 1.9 (UI and state), Vite 7 (build; see decisions.md for why not 8), TypeScript 7
  (type checking), Vitest 5 with jsdom for unit tests of the pure modules. Two entries:
  the planner app and the read-only trip page.
- MapLibre GL JS 6 (map rendering, Web Mercator).
- uPlot 1.6 (MIT): the charts of a recording, drawn on a canvas.
- Maki 8 and Temaki 5 (CC0), development dependencies: icons of both are bundled
  for the places' badges, Maki's traffic cone for the roadworks' sign, Temaki's
  motorcycle for the closures' sign.
- micromark 4 (MIT): renders the journal's Markdown, with HTML escaped and images off.
- Newsreader (SIL Open Font License) through `@fontsource-variable/newsreader` 5: the
  typeface of the trip's page, bundled with it as variable WOFF2 files, upright and
  italic, some 60 kB each for Latin.
- libheif-js 1.23 (libheif compiled to WebAssembly, LGPL): decodes a HEIC in browsers that
  cannot, loaded on demand as a chunk of its own, about 2 MB.
- Route tool, GPX reading, line simplification and polyline handling ported from Layer Slayer.
- Routing by the FOSSGIS Valhalla server (valhalla1.openstreetmap.de): at most one request
  per second, attribution shown. The profiles are Valhalla's motorcycle, bicycle and
  pedestrian costings by name; the motorcycle takes the `use_highways` option. The same
  server matches a recording to the roads (`trace_attributes`) for their surfaces, within
  the same limit.
- Garmin's waypoint symbol pictures from GPS Visualizer's copies
  (gpsvisualizer.com/google_maps/icons/garmin/24x24/), fetched once on the server by
  `make garmin-icons` into public/garmin-symbols, outside git: they are Garmin's artwork.
- Place search and the names of the places rides begin and end in, by Nominatim (nominatim.openstreetmap.org): at most one request per second,
  no search as you type, attribution shown.
- Overlays: roadworks as GeoJSON features (WFS) from Rhineland-Palatinate's Mobilitätsatlas
  (maps.mobilitaetsatlas.de, layers `mwvlw:baustelle`, `mwvlw:verlauf`, `mwvlw:umleitung`)
  and MobiData BW (api.mobidata-bw.de, `MobiData-BW:roadworks`), fetched by the browser;
  the motorcycle closures of mintelonline.de, a KMZ file fetched on the server by
  `make closures` and kept as GeoJSON in `public/closures.geojson`, outside git.
- Places (fuel stations, hotels and the like) from OpenStreetMap by the Overpass API
  (overpass-api.de, `overpass_url` in the configuration), asked by the server alone:
  `make places AREA=<code>` fetches a region or a country into the database, from cron.
  The planner reads the database.
- Base maps: OpenFreeMap's vector styles (Liberty, Bright, Positron, Dark) without an
  API key, and raster tiles from OpenTopoMap, OpenStreetMap, CyclOSM, the BKG's TopPlusOpen
  and Esri's World Imagery, each with its attribution; the choice is kept in the browser. The trip's page raises the ground by
  the AWS Terrain Tiles (Mapzen's elevation data, Terrarium-encoded, on S3 without a key).

## Targets

- Desktop and phone browsers with WebGL 2, which MapLibre GL JS 6 requires; the build
  targets ES2022 and uses the ES2024 library (`Map.groupBy`). Screens down to 360 px wide.
- The public pages work without JavaScript.
- English and German, by the browser's language or a choice in the planner's header. The
  texts are English in the code; `frontend/i18n/de.json` holds the German for the planner
  and the server alike. No i18n library: the browser's `Intl` writes numbers, dates and
  plural forms, PHP's `t()` is one function over the same file.

## Build and deployment

- `make check` runs `composer validate`, PHP syntax checks, PHPStan, PHPUnit, and the
  frontend's type check, tests and build; GitHub Actions runs it on every push.
- PHPStan 2.4 at level 5 (`phpstan.neon`) over `src`, `public`, `tests` and
  `bin/planner`. It is the release phar on the `PATH`, not a Composer package: GitHub
  Actions installs it with setup-php (`tools`), a development machine puts
  `phpstan.phar` of the same version on its `PATH` as `phpstan`. The server does not
  need it.
- The server deploys with `git pull` and `make build`: Composer dependencies without
  development packages, `npm ci` where `package-lock.json` changed since the last one, and
  the Vite build into `public/build`.
- The database, the file store, the sessions and the local configuration live outside the checkout.
  `make init` applies the schema (new tables only); `make recreate` drops everything and
  applies it afresh, which is how a schema change is deployed before the first release.
  `make vacuum` gives the room the database no longer uses back to the disk; SQLite
  reuses that room by itself, so this is for after much was deleted, not for every day.
- `make garmin-icons` fetches Garmin's symbol pictures into `public/garmin-symbols` once
  (with `php-8.5`; `PHP=` names another binary); a second run fetches only what is missing.
  httpd serves that directory as static files, as it serves `public/build`
  (`deploy/httpd.conf.example`).
- A new table reaches a deployed database with `make init`; `places`, `place_fetches` and
  `user_preferences` were added that way.
- `make places` lists the areas to pick from with what is kept of each;
  `make places AREA=<code>` fetches the places of one area, in place of what was kept for
  it: `AREA` is an ISO 3166-2 code of a region (`DE-RP`, `AT-7`, `FR-ARA`, `IT-25`) or an
  ISO 3166-1 code of a whole country (`CH`, `NL`, `BE`). One cron job per area, spread
  over the months; a large region takes minutes and tens of megabytes of answer. The
  table `place_fetches` holds the time of the last fetch per area and kind; `make places`
  ends its list with the areas fetched in part, to run again.
- `make closures` fetches the motorcycle closures into `public/closures.geojson`; a cron
  job repeats it, weekly is enough. httpd serves the file as it serves `public/build`.
- Node.js 22 with npm 10 and Composer 2 on the server and for development.
