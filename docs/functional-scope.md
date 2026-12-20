# Functional Scope: locate.me

## 1. Functional Areas

### 1.1. User Management
- Every user is identified by a permanent `userId`, which is also the login name. A `userId` never changes, so all saved locations stay attached to it.
- The `userId` is stored in the browser's local storage.
- A default `userId` of "user123" is used if none is set. `user123` is a shared demo identity: it needs no registration, password or recovery email, and its saved locations are shared demo data.
- Normal accounts live in the H2 database. Registration needs a `userId`, a password and a recovery email; the recovery email is used only for password recovery and is never a login name.
- Existing users from the legacy `allowed.user.ids` list are imported as unmigrated accounts. Such a user migrates once by choosing an optional name, a password and a recovery email; the `userId` and all existing saved locations are preserved. In the app, an unmigrated id is offered a "Secure your account" panel on launch; **Not now** keeps the old behaviour and the panel appears again on the next launch.
- Authentication is stateless: registration, migration and login return a signed JWT that is sent as `Authorization: Bearer <token>`. There are no sessions, cookies, refresh tokens or logout.
- A new user can create an account from the same panel (or from Settings) by choosing a permanent `userId`, a password and a recovery email; the chosen id becomes the login name. The shared demo `user123` never prompts, and all flows keep working for users who have not migrated yet while the legacy fallback is enabled.
- The app stores the token locally; it stays valid for 90 days, so a device does not ask for the password on every visit. An expired token, or one invalidated by a password change/reset, shows the login panel again; the user-id switch in Settings clears the stored session and re-evaluates the active identity. Every password field has a show/hide toggle, and a rate-limited request tells the user how long to wait (from the `Retry-After` value) instead of a generic error.
- Password recovery by email is not implemented yet (HTTP 501); the recovery email is already stored for the later implementation. Until then an administrator can reset a password for a user who forgot it or lost access to the recovery email.
- Changing or resetting a password signs out all devices of that account: every token issued before the change stops working.
- The legacy `userId` query parameter is still accepted for the shared demo user and, during the transition, for legacy accounts that have not been migrated yet. Migrated and newly registered users must use their token.
- Administrators can create, list, update, deactivate and reset the password of accounts, set a user's recovery email and may grant the ADMIN role. Accounts are deactivated rather than deleted, so business data is never orphaned, and the last active administrator cannot be deactivated or demoted.
- Administrator accounts are provisioned operationally through `AUTH_ADMIN_USER_IDS` (an existing account, granted at the next backend start), not through public registration. The account list shows whether an account still needs migration (`hasPassword`), and the operator can temporarily disable the one-time claim while the frontend migration screen is not yet available.
- If an account or token is suspected to be compromised, an administrator deactivates the account (all its requests are blocked immediately), resets the password and reactivates it; tokens issued before the reset stay invalid.

### 1.2. Geolocation
- The application can fetch the user's current geographical coordinates (latitude and longitude).
- The coordinates are used to display the user's location on a map.
- The coordinates are also used to fetch weather and address information.

### 1.3. Location History
- Users can save their current location.
- Saved locations are stored in a history.
- The history can be viewed as a list or on a map.
- Users can delete locations from their history.
- The list can be filtered by a single tag (single-select chips) that is actually set on the loaded entries and/or a free-text search over the address and the comment; the two combine with AND and apply to the list and the map alike. The tag chips are derived from the entries every time they are loaded — canonical order (`HOME`, `WORK`, …), legacy/custom tags included and matched case-insensitively — and the TAG row is hidden when no entry carries a tag; deleting an entry updates the chips, and if the active tag disappears the filter is cleared. A chip in the collapsed filter header shows the active filter(s) and clears tag and text in one tap, and only appears while a filter is set.
- For each saved location, the straight-line distance and the estimated travel times for walking, biking and driving are displayed.

### 1.4. Weather Information
- For a given location, the application fetches and displays the current temperature and weather conditions.
- The current UV-Index is also fetched and displayed.
- The Locate view can additionally show a short hourly forecast for the next few hours (configurable via `weather.forecast-hours`, default 4). Each slice shows the local time, a condition icon (day/night-aware), the temperature (°C, rounded), the UV index (rounded) and the precipitation probability.
- The forecast is fetched together with the current weather from Open-Meteo and is display-only — it is never saved.
- This is done by an external API (Open-Meteo).

The condition shown (current and for each forecast hour) is mapped from the WMO weather code — and the day/night flag returned by Open-Meteo — to an icon as follows:

| WMO code(s) | Condition | Day icon | Night icon |
|-------------|-----------|----------|------------|
| 0 | Clear sky | sun | moon |
| 1 | Mainly clear | sun + cloud | cloud + moon |
| 2 | Partly cloudy | sun + cloud | cloud + moon |
| 3 | Overcast | cloud | cloud |
| 45, 48 | Fog | fog lines | fog lines |
| 51–55 | Drizzle | rain cloud | rain cloud |
| 56, 57 | Freezing drizzle | rain cloud | rain cloud |
| 61–65 | Rain | rain cloud | rain cloud |
| 66, 67 | Freezing rain | rain cloud | rain cloud |
| 71–75 | Snow fall | snowflake | snowflake |
| 77 | Snow grains | snowflake | snowflake |
| 80–82 | Rain showers | rain cloud | rain cloud |
| 85, 86 | Snow showers | snowflake | snowflake |
| 95 | Thunderstorm | thunder cloud | thunder cloud |
| 96, 99 | Thunderstorm with hail | thunder cloud | thunder cloud |

### 1.5. Elevation Information
- For a given location, the application fetches and displays the elevation (meters above sea level).
- The elevation is retrieved from the Open-Meteo API together with the weather data.
- In the Locate view it is shown as a separate value below the address. In the History view it becomes one fragment of the **moment sentence** in the tile (e.g. `521 m above sea level`), not a pill of its own.

### 1.6. Geocoding
- For a given location, the application fetches and displays the corresponding address.
- This is done by an external API (OpenStreetMap/Nominatim).
- Only the core address is shown: road + house number, city and country. POI names (shop, restaurant, sight, …) are never displayed, even when Nominatim answers with the POI of the building the coordinates fall on (`addresstype=shop`, e.g. a butcher at Viktualienmarkt 2) — POIs are covered by the Places Around Me feature instead.
- The city falls back to `town`, `village` or `municipality` when Nominatim returns no `city` (rural addresses). If the response carries no road or city at all (park, motorway, …), the raw Nominatim display name is shown as a fallback.

### 1.7. Places Around Me (POI Discovery)
- For a given location, the backend can fetch points of interest (POIs) around it from the Geoapify Places API. The default category groups are `catering,commercial,healthcare,leisure,entertainment,sport.fitness` and `accommodation.hotel,tourism.sights`.
- `geoapify.categories` may contain `|`-separated category groups. Each group triggers its own Geoapify request (using `geoapify.limit`); the results are combined, deduplicated by place ID and served nearest-first, so groups such as shops/restaurants no longer compete with tourism for the same result budget.
- Only categories listed in `geoapify.categories` are used for a place's primary/secondary category; any other category in the Geoapify response (e.g. `access` / `access.yes`) is ignored. Wheelchair information is still read from the raw category list.
- Secondary categories listed in `aroundme.exclude-categories` (currently `playground`) are excluded: such places are neither returned nor cached.
- Fetched places are cached in the database (deduplicated by the Geoapify place ID) and served nearest-first; a cache hit avoids a repeated external request. If one category group fails, the successful groups are still returned and cached; if every group fails, the request fails with `503`.
- The client renders every place returned by the backend (it no longer truncates the list to 20 rows). The places list scrolls internally when the grouped result set is larger. Tourism sights (`tourism.sights`, including subcategories such as `tourism.sights.museum`) and the legacy `tourism.attraction` use a dedicated camera icon; other tourism subcategories keep the generic tourism icon.
- The client groups the loaded places by their primary category into a single-select, icon-only filter row above the list: one chip per category present (canonical order `catering`, `commercial`, `healthcare`, `leisure`, `entertainment`, `sport`, `accommodation`, `tourism`, `service`, unknown categories last), each chip showing the icon of that category. A category the app has no dedicated glyph for keeps the generic pin; `public_transport` (only present with a custom `geoapify.categories` or in older cache rows) uses the bus glyph, and categories without a label fall back to the localized generic name (`places.category.other`, e.g. “Other”/“Sonstige”) instead of the raw Geoapify identifier. Selecting a chip hides all other categories without any backend request; the active chip grows into a pill that also shows the localized category name, and tapping it again or the pinned × at the row end clears the filter. The row only appears when the result contains at least two categories. The counter switches to `shown of total` while a filter is active. Every new fetch (Refresh, GPS re-fetch, last-known-fix fallback) starts unfiltered; if the filter hides the currently selected place, the chooser falls back to the resolved address. Idle chips stay language-neutral (icon only); the name is used for the active chip, the tooltip and the accessible name.
- Each place row can be expanded in place: tapping a row selects it and unfolds its details (chevron indicator) — phone (`tel:`), website, opening hours and wheelchair access, rendered by the same builder as the saver's PLACE DETAILS card. Tapping the same row again closes the panel but keeps the selection; only one panel is open at a time and only rows that carry at least one detail are expandable (rows without details still select as before). The panel is dropped when the filter changes, the resolved address is selected or a new fetch starts. It lives inside the scrolling list, so the places card, the header and the pinned action row never move.
- `aroundme.read-from-cache` (default `false`) toggles whether places are served from the H2 cache: when `false` every request fetches fresh from Geoapify and forwards the result to the client, while the cache is still written (kept populated) but never read. Setting it to `true` restores the cache-first behavior.
- Each cached place records the origin of the fetch that produced it — the user's request coordinates (`fetch_lat`/`fetch_lon`) — so a coverage-aware cache-read algorithm can be built later. This metadata is internal and never returned to the client.
- Each returned place has a non-blank Geoapify name. Features without a usable `name` property are discarded during import and are neither returned nor cached.
- The client language (from the HTTP `Accept-Language` header) is passed to Geoapify so POI names can be returned in the user's language.
- Each place response includes the straight-line `distance` (meters) and an 8-point compass `direction` (`N, NE, E, SE, S, SW, W, NW`) from the requested coordinate — computed in the backend from the request lat/lon (the user's position); a place essentially at the user's location has an empty direction. The API always answers with the English abbreviation; the client maps it to the user's language (`direction.*` keys) before rendering, so a German, Spanish or French user sees `O`/`NO`/`SO` where English shows `E`/`NE`/`SE`.
- **Status:** fully integrated into the Locate view (0.4.0): all places returned by the backend (up to `aroundme.max-places` per category group) are shown with their distance and direction (e.g. `301 m NW`); the user can adopt a place as the location — its coordinates and label ("Name, street houseNumber") are then saved.

### 1.8. Installation (PWA)
- The application is installable as a Progressive Web App (web app manifest + service worker).
- Chrome/Brave on Android no longer show a native install banner; when the browser signals installability (`beforeinstallprompt`) the app shows its own dismissible banner at the top with an "Install" action that opens the native install dialog.
- The promotion is suppressed when the app already runs in standalone display mode or after the user has dismissed it (or installed it).
- On iOS Safari, which never fires `beforeinstallprompt`, a one-time "Add to Home Screen" hint is shown instead.
- The promotion text follows the application language (browser-detected on a first visit, otherwise the language chosen in Settings).

### 1.9. Release Notes ("What's New")
- The app keeps a compact, app-local summary of the latest release in all app languages (EN/DE/ES/FR); unsupported languages fall back to English.
- On app start, if the exact `APP_VERSION` differs from the last seen version, a native modal shows the latest release once. It appears **before** the authentication gate: a user who is asked to claim or log in reads the explanation first, and the claim/login panel opens only after the dialog is closed. The first-ever launch never shows it; existing app state is recognised so upgrades are not mistaken for a fresh install. The install banner no longer suppresses it at startup — the modal takes precedence and the banner can appear afterwards. Build-only changes (`APP_BUILD`) do not trigger it.
- The dialog uses a fixed header and footer with an internally scrolling body, so longer release notes stay app-like and the close/action controls remain reachable.
- The dialog links to the full website release notes (EN/DE/ES); French users are linked to the English page.
- The application version shown in Settings is a button: tapping it re-opens this dialog on demand at any time, bypassing the once-per-version check (a second dialog is never stacked while one is open).

### 1.10. Games (Easter Egg)
- The Settings VERSION row links to a hidden **Arcade hub** (`frontend/games/index.html`) with two cabinet cards: Breakout and Backgammon. The hub is pure standalone HTML/CSS (plus a tiny theme handoff script) and passes the current theme to the games. Neither game is announced in What's New or on the website.
- Breakout (`frontend/games/breakout/`) is a standalone, dependency-free arcade game. It imports nothing from the app and keeps working offline.
- Backgammon (`frontend/games/backgammon/`) is a standalone vanilla HTML/CSS/JS game with a responsive CSS/DOM board, 24 accessible point buttons, CSS triangles/checkers, center bar, bear-off trays and CSS dice. It implements standard setup (15 checkers each), two dice with doubles ×4, mandatory bar entry, blocked points, blot hits, exact and higher-roll bear-off, the larger-die rule, undo within the turn, and win/gammon/backgammon detection. No doubling cube.
- The board uses three clearly separated tones — a rail/background colour around the playfield plus two alternating point colours — so the points never merge with the board, and the light and dark checkers are rimmed to stay readable on both point colours.
- Backgammon supports **vs AI** (default) and **2 Players** local pass & play. The heuristic AI evaluates legal turn sequences, prioritising bar entries, hits, made points/primes, low pip count, fewer exposed blots and bearing off; sub-moves are shown with a short delay. Controls include Roll, Undo, End Turn, mode toggle, New Game, **Quick**, fullscreen and a persistent mute.
- **Quick** deals a mid-game position to finish: the game replays 12–24 random legal turns from the standard setup and only keeps boards where neither side sits on the bar, both sides are still far from bearing off and the pip counts are within 25 of each other, so the deal is always legal, plausible and balanced. The status line says how many turns in the deal is and who leads on pips, and the turn starts with a normal roll. Quick games are **practice only** — the result is never submitted and never touches the personal/community cards (a mid-game win would otherwise be an easy gammon and dwarf every full game). "Play again" on the win overlay deals another quick game; New Game returns to the standard setup.
- A **rotate** button in the game header toggles a landscape board for more space: the board moves to the left at full height and the status, dice and controls move into a compact column on the right. Because the installed PWA is locked to `portrait-primary` (and iOS Safari has no orientation lock API), the landscape screen is rotated into the portrait viewport with a CSS transform rather than changing the device orientation. The mode is not persisted — leaving Backgammon always returns to portrait, and the rest of the app is unaffected. If the viewport is already landscape (browser tab, desktop), the button only switches to the two-column layout without rotating.
- The game keeps a **personal high score per account and game** in the backend, so it survives a cleared browser, a reinstall or a second device. The browser's local value is only an offline fallback.
- Breakout's HIGH card shows the account's personal best. **COMMUNITY HIGH** and **COMMUNITY HERO** show the best score of all accounts and the nickname of the account that set it; an account without a display name appears as `anonymous`. If the backend cannot be reached at startup, both cards show a dash and the game uses the local fallback.
- Backgammon's high score is a combined result: `winType × 1000 + loserRemainingPips`, with winType 1 = normal win, 2 = gammon, 3 = backgammon. It is displayed as e.g. “Backgammon · 142” and is submitted only once, only in vs-AI mode when the human wins; local 2-player games are unscored.
- A new personal best is submitted once at game over. Only a strictly higher score replaces the stored one, and the backend uses its own timestamp, so a stale device can never overwrite a better score.
- A city for the score is already part of the data model and the API for later use; the games do not send it, so it stays empty.
- The endpoints are rate-limited, but scores are client-supplied and cannot be verified — there is no anti-cheat (acceptable for a private easter egg). The shared demo user and unmigrated legacy accounts may submit anonymously.

### 1.11. Account Notifications (Operator)
- The operator can receive Gotify push notifications for account lifecycle events: a new self-registration, a legacy claim, an admin-created account, a password change or admin reset, a recovery-email change, an admin status/role update, a deactivation, the first lock after repeated failed logins, and a startup summary when the legacy bootstrap imported accounts.
- Notifications are asynchronous — they never delay or fail the account operation — and off by default. They are enabled with `GOTIFY_ENABLED=true`, a Gotify base URL and an application token; delivery is best-effort and a failure is only logged.
- A message carries only the account's userId (and the imported count for the bootstrap summary) — never an email address, nickname, password, token or client IP.

### 1.12. Photos (per moment)
- Each saved position can carry **one optional photo**. It is compressed in the browser before upload (long edge at most 1600 px, JPEG, usually 150–400 KB) — the original file is never sent; `canvas` re-encoding also drops EXIF metadata and applies the EXIF orientation, so photos come out upright.
- The server validates the upload (it must decode as an image, header dimensions at most 4096 px per side and 12 MP, body at most `photo.max-upload-bytes`, default 2 MB — larger bodies answer `413`, unusable data `400`), scales it to at most 1600 px, re-encodes it as JPEG and derives a 400 px thumbnail. Only those two compressed JPEGs are stored (under `photo.directory`, default `./data/photos`, named after a random key); nothing full-resolution ever lands on disk.
- Photos are owner-only: they are fetched with the same identity policy as positions, never served as a public file. Uploading again replaces the photo (a new key, the old files are deleted); removing a photo keeps the position; deleting the position deletes its photo files.
- A position shared from the saved history shows its current photo on the public share page as a hero image and uses it as the preview (`og:image`); without a photo (unsaved share, removed photo, deleted position) the page falls back to the brand card.

### 1.13. Collections (timeline and public link)
- A **collection** is a named, owner-only group of saved positions — a trip ("Hawaii") or any other curated set ("Best photo spots", "Restaurants"). Tags remain per-place labels; a position keeps its tag and can belong to **any number of collections** (join table), so collections and tags complement each other.
- Collections are managed from the third segment of the History view toggle (List / Map / Collections). Creating, listing, renaming and deleting are available; deleting a collection only unlinks its stops, the positions stay in History. Stops can be removed from a collection without deleting the position, and adding a stop that is already a member is idempotent.
- Collection list cards show the name, stop count, date range of the stops and up to three photo thumbnails of member stops that carry a photo; each card offers rename and delete (delete confirms that the places stay in History).
- The collection detail is a timeline: a header with back/share/rename/delete, a stats row (days, stops, straight-line distance sum between consecutive stops in timestamp order, distinct cities, distinct countries, highest elevation), a Leaflet map with numbered markers and a polyline through the stops in timestamp order (a straight trace, no routing provider), and day sections grouped by each stop's local save date (`savedLocalTime`, falling back to the timestamp when absent). Each stop shows its time, address, moment sentence, photo thumbnail (tap opens the full photo viewer), comment and a remove-from-collection action.
- **Add places** opens a multi-select picker of the account's saved positions not yet in the collection and bulk-adds the selected stops. From an expanded History tile, **Add to collection** opens a dialog with one checkbox per collection (toggling adds or removes the stop immediately) and an inline field to create a new collection and add the stop to it.
- A collection detail offers **Share**: a "what will be visible" preview first shows the collection name, stop count, photo/comment counts, up to four stop addresses with dates, and a warning that anyone with the link will see the places, addresses, coordinates, timestamps, comments and photos. Creating the link answers a short `https://www.locate-me.net/s/<token>` URL with copy and native-share actions; the link can be **revoked** at any time (it stops working immediately) and a revoked link can be regenerated with a new token. Re-sharing a still-active collection returns the same link.
- The shared snapshot is frozen on the server from the caller's owned collection (never from client-supplied stop data): renaming, editing or deleting the collection afterwards does not rewrite an already-sent link; the snapshot keeps up to 200 stops in timestamp order with address, coordinates, local time/timestamp, tag and comment (payload cap 64 KB). Photos stay live from the owner's positions: removing a photo or deleting a position removes it from the page while the snapshot text remains.
- The public collection page shows the collection name, a localized description (place count via `Accept-Language` EN/DE/ES/FR), a Leaflet map with numbered markers and a straight polyline in timestamp order, day sections grouped by each stop's local save date (legacy stops without local time fall back to the UTC timestamp), and per stop: local time, address, rounded coordinates, tag, comment and a lazily loaded thumbnail that links to the full photo. The link preview uses the first stop's current photo (full URL) as `og:image`, or the brand card when none exists. Labels follow the visitor's language; the page is `noindex`, cached for 60 s and rate-limited per client address with the `share-page` bucket; photos are served only through the token-scoped `/s/{token}/photo/{positionId}` route and only for stops present in the snapshot. Unknown, expired and revoked tokens answer `404` without distinction; the token is never logged by application log lines (rate-limit logs redact it).
- Collections remain owner-managed; the public link is read-only and requires no account for recipients. Community visibility is still a later slice; the list API exposes member `positionIds` (and up to three photo-bearing position ids) for the assignment/cover UI, and the detail API returns full position JSON ordered by timestamp.
- Validation: names are trimmed and must be 1–100 characters; every operation is scoped to the resolved owner, a foreign or unknown collection answers `404`, and a bulk add containing a foreign or unknown position id is rejected with `400` without adding anything. Sharing requires at least one stop; a foreign/unknown collection source is rejected with `400` like a foreign position source.

## 2. User Interface

The application is a single-page application (SPA) with three main views:

### 2.1. Locate View
- This is the main view of the application.
- On first open — and whenever no step is displayed (idle, GPS search or error) — it shows a muted, inert **outline of the chooser** (a ghost of the weather/address card and the "Places around me" list) with a short hint, so the view is never blank; the "Fetch Location" button sits at the bottom of this start screen.
- The status line greets by time of day — Good morning (05:00–11:59), Good afternoon (12:00–17:59), Good evening (18:00–04:59), from the device clock — and appends the account's nickname when one is set (`Good morning, Alex`). Accounts without a display name (demo user, unmigrated legacy accounts, or a cleared session) see the plain greeting. It is refreshed on a language or identity change, when the cached profile arrives, and whenever the Locate tab is shown again or the app returns to the foreground, as long as the line is still idle.
- Fetching runs a GPS accuracy loop; once a fix is found, the view splits into two steps:
  - **Chooser step:** shows the current weather (temperature, condition, UV-Index), a selectable **Resolved Address** row (with elevation; always reserves two lines so the row height is stable) and a **"Places around me"** list of all POIs returned by the backend (up to `aroundme.max-places` per category group; the client renders every row and the list scrolls internally; category icon + name + distance in m/km and the 8-point direction in the user's language). Tourism sights and the legacy `tourism.attraction` rows use a dedicated camera icon; other tourism subcategories keep the generic tourism icon. `public_transport` rows use the bus glyph (shared with OSM bus stops); any other unmapped category keeps the generic pin. Above the list, when at least two categories are present, a single-select icon-only filter row narrows the list to one category (see 1.7); the active chip shows its localized name and every new fetch starts unfiltered. Tapping a place selects it and unfolds its details (phone, website, opening hours, wheelchair) inside the list; tapping it again closes them while keeping the selection. The resolved address is selected by default. The user either keeps it or taps one of the place rows to adopt it as the location label — a chosen place is shown as `Name, <street> <houseNumber>`. A "Continue" button proceeds to the save step; the fetch button (now labelled "Refresh") shares the bottom row with it, on the left, and re-runs the GPS + preview fetch from the current coordinates. The places card stretches to fill the remaining space and the "Continue" button stays pinned at the bottom of the view; the places list scrolls internally only when its rows overflow, so the page itself never scrolls. The weather box is tappable: it expands a compact forecast grid (one column per forecast hour; rows TEMP / UV / RAIN — or SNOW when every hour is a snow code) and collapses again on a second tap; condition icons reflect day/night (sun/moon, sun+cloud, cloud+moon, cloud).
  - The **"Places around me"** header shows a small compass needle that points north while the user turns the device (device orientation). Without sensor data or permission it stays hidden; a one-time watchdog hint is logged to the console in that case.
  - **Save step:** shows the collapsible "Tag & Comment" section, the weather again, a **LOCATION** row with the chosen location (resolved address or adopted place) and the elevation (from the fetched weather data), and an OpenStreetMap snippet of the position that will be saved. When an adopted place carries contact data, a separate compact **PLACE DETAILS** box appears below the location/elevation card: phone (tap to call via `tel:` on Android/iOS), website (external link, displayed as its hostname), opening hours and wheelchair accessibility, each with an icon; the box stays hidden when none of these fields is present. On this step the fetch/refresh button is hidden (it is parked with the idle outline) and the "Preview from …" status line is hidden — the "Back" button returns to the chooser where a fresh fetch is available. "Save Location" persists the position; a "Back" button (same width, left of Save) returns to the chooser step without reloading data from the backend. Above the weather card the save step also offers an optional **PHOTO** section, a collapsed accordion row like Tag & Comment (collapsed by default; the header shows “Photo attached” while a photo is staged): **Take photo** opens the camera (`capture="environment"`) and **Choose photo** opens the normal gallery/files picker (desktop shows only Choose photo, since browsers ignore `capture` there), the chosen image is compressed in the browser and previewed with a remove button; it is uploaded right after the position is saved (if the upload fails, the position stays saved and a toast reports it).
  - **Saved step:** after saving, a dedicated read-only confirmation card shows the persisted data in the same style — the tag (pill) and comment (read-only), weather, the **LOCATION** label, elevation and the map — with the fetch button (relabelled "Fetch Location") shown to the right of the "Back" button. A fresh fetch restarts the flow; the saved step fills the page, so its action row is pinned directly above the bottom navigation like the other steps. The "Preview from …" status line stays pinned at the top of the view on this step. When the saved position carries a photo, the confirmation card shows it above the weather rows.
- The saved coordinates are the GPS fix by default; when the user adopts a place, the saved coordinates are that place's coordinates (its latitude/longitude) and the label is set to `Name, street houseNumber` (`osmName`), plus `displayName` and the place's road, house number, city and country. Weather, elevation and accuracy always come from the GPS preview.
- A location can be shared **before it is saved**: an icon at the right of the selected address row (chooser) and next to the LOCATION label (save step) sends exactly the same message and short share link as a History share — the currently selected location (resolved address or adopted place) with its coordinates and moment — without creating a history entry. Before the first successful fetch there is nothing to share, so the icons only exist inside the chooser and save views.
- Before saving, a collapsible "TAG & COMMENT" section allows the user to select a single predefined tag and optionally enter a comment in a two-row field (max. 75 characters, single line; longer text scrolls inside the field).

### 2.2. History View
- This view displays the user's saved locations.
- It has three modes: a list view, a map view and the **Collections** view (list of collections and, on opening one, its timeline; see §1.13). The History filter bar and pull-to-refresh apply only to the list view.
- The list view shows a chronological list of saved locations.
- Each entry shows the resolved address across the full width of the tile.
- Below the address each entry shows its **moment**: a muted sentence built from the data stored with the entry — condition, temperature, UV level and elevation, e.g. `Clear sky, 25 °C, UV high, 521 m above sea level`. It is composed deterministically from the stored fields (no AI, no request) and skips anything the entry does not carry, so entries saved before UV-Index and elevation existed still show their weather. The weather icon leads the line. Collapsed, the sentence may use two lines and only truncates beyond that (the German and French wordings need the second line); an expanded tile always shows it in full.
- A tile can be expanded into a **details section** (rendered above the Map / Share / Delete buttons): the photo actions, an **Add to collection** action (opens the collection assignment dialog described in §1.13), the place-details block (if any) and a GPS line with a small satellite icon, the raw coordinates rounded to four decimals (e.g. `48.1372, 11.5755`) and — only when the fix was poor — the GPS accuracy pill (amber, worse than 30 m). A good fix shows no accuracy at all. Only one tile is expanded at a time; tapping it again collapses it. The section animates to its natural height (grid `0fr → 1fr`), so long content is never clipped.
- An entry with a photo shows a 60 px rounded **thumbnail button** to the right of its address/moment block in the collapsed tile (tiles without a photo render no thumbnail element), loaded lazily when it scrolls into view. Tapping the thumbnail opens the full compressed photo in a full-screen viewer (`<dialog>`, closed by tapping the backdrop, the × button or Escape) — the expanded tile reserves no space for the picture. The expanded details carry only the photo actions: **Take photo**, **Choose photo** and, when a photo exists, **Remove photo** (camera hidden on desktop). The chosen image is compressed in the browser before upload; the card is rebuilt in place with its expanded state and the active filter kept.
- When the entry was saved from a place the user picked in "Places around me" and that place carried contact data, the details section starts with a compact **place-details block** above the GPS line: phone (`tel:` link), website (external link), opening hours and wheelchair access, rendered by the same builder as the saver's PLACE DETAILS card. Entries without such data look and behave exactly as before.
- Each entry shows a tag as a pill next to the date and the comment as a line below the address (list mode only).
- **Share** (list tiles and map popups) creates a short link on the backend and hands over that link — `https://www.locate-me.net/s/<token>` — instead of the raw Google Maps link, so the recipient needs no account and the message stays clean. The native share sheet sends a short lead-in in the **sender's app language** ("A place for you:" / "Ein Ort für dich:" / "Un lugar para ti:" / "Un lieu pour vous :") plus the URL; the chat app unfurls the link into the page's preview card, which already names the place and the moment, so repeating them in the text would show everything twice. The link is a frozen snapshot stored server-side: the page shows the address, the moment, the coordinates and a map, with two side-by-side buttons — **Google Maps** and **locate.me** — and it keeps working after the entry is deleted (revoking a link is a separate, explicit action). Re-sharing the same saved entry reuses its link. The page labels follow the recipient's browser language (EN/DE/ES/FR). Where the browser's share sheet is unavailable (desktop Firefox, embedded browsers) there is no preview, so the readable `address — moment` message plus the link is copied to the clipboard and the button briefly confirms with "Copied!"; if the link cannot be created, a toast asks the user to try again.
- Each entry header shows a **direction badge** (list mode only): a small arrow pointing at the stored entry and the 8-point direction in the user's language (e.g. `NO` in German). The arrow points at the entry relative to the user's current position — the same GPS fix that the distance chip in the header and the travel times in the travel row are calculated from — so all three describe one and the same move; the letters are quantized to 8 points. The tooltip/accessible name names the direction in full (e.g. "Richtung: Nordosten"). The badge is omitted when no position is available (location permission denied or unavailable) and for an entry within 50 m of the user, where the 8-point letter is not meaningful and the arrow would only reflect GPS jitter; that range check is re-evaluated live as the user moves, so the badge reappears once they walk away. The distance chip (header) and the travel-time chips (travel row) are unaffected and stay visible.
- The direction arrows are **live while the History view is open**: they track the phone's orientation the same way the Locate needle does, and they follow the user as they walk. Turning the phone sweeps every arrow toward the screen edge the entry lies on, so the list behaves like a set of compass needles; walking re-aims them. Only the arrow moves with the phone — the letters stay absolute (a true compass direction), and so does the tooltip. Nothing is fetched: the arrows are recalculated from the entries already loaded, so they also work offline.
  - On iOS the motion-sensor permission is requested when the History tab is opened (the system prompt is unavoidable to enable this; it appears once).
  - If the motion-sensor permission is denied or the device has no compass sensor, the arrows stay fixed at the initial direction instead of failing — the rest of the list is unaffected.
  - Position updates are filtered: a new GPS fix is only used when it is reasonably accurate and the user actually moved a noticeable distance, so standing still does not drain the battery. Position tracking stops as soon as the user leaves the History view or switches to another app.
- Each entry header shows the distance to the saved location as a chip in front of the direction badge, formatted as metres below 1 km (`300 m`), one decimal up to 300 km (`1.2 km`) and rounded with a tilde from 300 km on (`~437 km`).
- Each entry shows a travel row with the walking, biking and driving times (mode icon + duration); from 300 km on the times are shown compactly with a tilde (e.g. `~7h`) — the same threshold as the distance chip, so both switch together. Walking and biking assume a steady speed; the driving time grows less than proportionally with distance (a trip across town is not charged at motorway speed, and a long trip not at city speed) and includes a congestion allowance, so it is a plausible estimate rather than a navigation promise.
- Dates are shown relative to today: `Today`/`Yesterday`, then weekday names for the two following days (e.g. `Tuesday, 14:32`), and the full date for anything older. The displayed time and calendar day are the **location's local time when the position was saved** (`savedLocalTime`, sent by the app from the device clock) — a place saved at 19:32 in Hawaii reads `19:32` and stays on its own day when the history is opened in Germany. Entries saved before that field existed carry no local time and keep being rendered in the viewer's timezone.
- The map view shows all saved locations as markers on a map.
- Each location in the list can be deleted.

### 2.3. World View
- The World page is a top-level page in the bottom navigation, directly to the right of History, with a globe icon and the label **World** (Welt / Mundo / Monde). It is rendered only while the backend reports the feature as enabled (`/system/info` → `features.worldMap`, property `world.map.enabled`); when it is off, no navigation entry is shown and `GET /places/cities` answers 404.
- It shows one dot per city where locate.me has been used, taken from the anonymous places cache (no user, no timestamp and no count is displayed; tapping a dot shows "City, Country"). The dots sit at the mean of the request origins that produced the cache rows — i.e. where people actually used the app, not where the cached POIs are — rounded to about 1 km, so a single visit never pinpoints an exact position. Cities are grouped by city and country so same-named cities stay separate; places without a city are omitted and `world.map.min-places` (default 1) can suppress one-off entries.
- Below the map, an **All** chip and one chip per country navigate the view: selecting a country filters the pins to it and fits its bounds, and **All** returns to the whole world. Countries are grouped by the stable Geoapify ISO country code, so a city cached as "Germany" and one as "Deutschland" belong to the same chip; the chip and popup labels are localized to the app language (`Intl.DisplayNames`), rows from older caches without a code fall back to the cached country name, and cities with neither land in an **Unknown** chip. The code is stored with each cache row (`places.country_code`, Flyway `V8`); Flyway `V9` backfills the existing rows from their stored raw Geoapify payload (rows without a usable code keep the cached name fallback), and rows fetched later carry it directly.
- The page requires a logged-in account: the demo user and unmigrated legacy ids see a short explanation with a **Log in** button that opens the account panel. The map starts empty on a fresh cache and fills up as the app is used; a cached city disappears only when the places cache is cleared. The History view's filter and pull-to-refresh do not apply to this page.

### 2.4. Settings View
- This view allows the user to configure the application.
- The user can set their `userId`. It is stored when leaving the field, on Enter and when the app is hidden/closed — so there is no save button, and typing alone never switches the identity. A value outside letters, digits, hyphens and underscores (at most 32 characters) is rejected inline and the previously stored id stays active; an empty field means the demo user `user123`. Changing the id clears any stored login session and re-evaluates the account state (claim/login). An **Account** button in the same section opens the account panel to log in, create an account or switch to the demo. Dark mode and language persist on interaction as well.
- The user can toggle between light and dark mode.
- The user can select the application language — English (default), German, Spanish or French. On a first visit without a stored choice the language is auto-detected from the browser (`navigator.languages`/`navigator.language`, reduced to the primary subtag; English is the fallback) and is not persisted, so it keeps following the browser until the user makes an explicit choice. The choice is stored locally (`lang`) and applied in place (no page reload — a full reload in the installed Android PWA left the viewport mis-measured and clipped the bottom navigation until the app was killed); static and dynamic UI text is translated from flat JSON dictionaries (`frontend/locales/en.json`, `de.json`, `es.json`, `fr.json`) via a lean, framework-free lookup (`frontend/js/i18n.js`). Missing keys fall back to English. The app name "locate.me" and the predefined tag vocabulary (`HOME`, `WORK`, …) stay in English (the backend only understands the English tags); the selected language is additionally sent as `Accept-Language` for the "Places around me" request so POI names come back localized.
- The view also displays the application version and links to the used services (OpenStreetMap, Leaflet, Open-Meteo). Tapping the version re-opens the release notes dialog.
- Below the backend version/"online since" information it shows the server origin the app talks to (e.g. `https://app.locate-me.net` in production, `http://localhost:8090` for the local dev backend) — plain text, also visible while the backend is unreachable.

### 2.5. Install Prompt
- A dismissible banner appears at the **top** of the app (over the header) to promote installation. On Android Chrome/Brave it is driven by the browser's `beforeinstallprompt` event; tapping "Install" opens the native install dialog and hides the banner. The event is captured in `index.html` before the module loads and consumed by `frontend/js/ui/install.js`.
- Dismissal and successful installation are remembered (`localStorage`); the banner is never shown when the app already runs in standalone display mode.
- On iOS Safari a one-time hint explains "Tap Share, then Add to Home Screen" (dismissal also remembered). The hint is not shown in an already-installed (standalone) window.
- The banner/hint text follows the current application language: browser-detected on a first visit, otherwise the Settings choice.

## 3. Backend Services

The backend provides a REST API with the following endpoints. Until the frontend adopts authentication, the position and place endpoints keep accepting the legacy `userId` query parameter for the shared demo user and for unmigrated legacy accounts; a request that carries a bearer token is executed for the token's `sub` instead. The account endpoints (`/auth/register`, `/auth/login`, `/auth/claim`, `/auth/migration-status/{userId}`, `/users/me`, `/users`) are described in §1.1 and the technical landscape; password recovery is not implemented yet (HTTP 501).

- `POST /positions?userId={userId}`: Persists a new position for a user. The full position data (coordinates, address, weather, UV index, elevation, tag/comment and — for an adopted place — its contact details) is supplied by the client in the request body; the backend stores it as-is without server-side resolution. The optional `savedLocalTime` is the location's wall-clock time as an ISO local date-time without offset (`2026-12-14T19:32:00`, from the device clock) and is used for displaying and day-grouping the entry; a value whose implied UTC offset falls outside UTC−12:00…UTC+14:00 cannot belong to the entry's `timestamp` and is dropped (stored as null) instead of rejecting the save.
- `DELETE /positions/{id}?userId={userId}`: Deletes a position by its ID.
- `GET /positions?userId={userId}&lat={lat}&lon={lon}`: Retrieves all positions for a user. If `lat` and `lon` are provided, it also calculates the distance and travel times (walking, biking, driving) to each position.
- `GET /positions/current?userId={userId}&lat={lat}&lon={lon}`: Resolves the address (Nominatim) and weather/UV/elevation plus a short hourly forecast (Open-Meteo) for the given coordinates and returns a preview without persisting it. This is used by the Locate view to fetch the current location before saving.
- `GET /places?userId={userId}&lat={lat}&lon={lon}`: Returns cached places around the given coordinate, nearest-first. On a cache miss the backend fetches from the Geoapify Places API — one request per `|`-separated category group — combines the results (deduplicated by place ID) and stores them. An optional `Accept-Language` header selects the language of POI names. Each place includes a response-only `distance` (meters) to the given coordinate.
- `GET /places/cities`: Login-only (bearer token; the demo user and unmigrated legacy ids get `401`). Returns the anonymous world map: one entry per `(city, country code or country name)` from the places cache as `[{"city": ..., "country": ..., "countryCode": ..., "latitude": ..., "longitude": ...}]`, ordered by city. The coordinates are the mean of the fetch origins of the city's cache rows, rounded to `world.map.coordinate-decimals` (2 ≈ 1 km); `country`/`countryCode` are omitted when the cache has none, city-less rows are skipped, and the code-based grouping merges the same city cached under different localized country names. No user, timestamp or count is included. `world.map.min-places` sets the minimum number of cached places a city needs. Answers `404` while `world.map.enabled=false`; rate-limited with the `pwa-standard` bucket.
- `GET /positions/stats?adminKey={adminKey}`: Admin-only. Returns the total number of stored positions together with the number per user as `{"total": ..., "perUser": [{"userId": ..., "locations": ...}]}` (`perUser` ordered by `userId`). Requires the `adminKey` query parameter to match the configured `admin.key` (overridable via the `ADMIN_KEY` environment variable); a missing or mismatched key returns `401 Unauthorized`. Not rate-limited.
- `GET /places/stats?adminKey={adminKey}`: Admin-only. Returns the number of entries in the places cache together with a per-city breakdown as `{"count": ..., "perCity": [{"city": ..., "places": ...}]}` (`perCity` ordered by `city`). Places without a city are included in `count` but omitted from `perCity`. Requires the `adminKey` query parameter (same check as above); a missing or mismatched key returns `401 Unauthorized`. Not rate-limited.
- `GET /games/{game}/highscore?userId={userId}`: Public. Returns the caller's personal best (`personal`) and the community best (`community`) for one game. A game without scores answers `personal.score: 0` and `community.score: 0` with `nickname: "anonymous"`. The winner's nickname is resolved from the account on every read (never stored in the score row), so a later rename is reflected.
- `POST /games/{game}/highscore?userId={userId}`: Records `{score, city?}` as the caller's personal best — only a strictly higher score replaces the stored one, with a server timestamp — and returns the same shape as the GET. Identity follows the position/place policy (token, shared demo or unmigrated legacy account); a request without an identity is rejected. `game` matches `[a-z0-9_-]{1,32}` and `score` must be between 1 and 1,000,000,000.
- `POST /shares?userId={userId}`: Creates a share link and answers `201` with `{"token", "kind", "sourceId"?, "url", "createdAt", "expiresAt"?}` (same shape for both kinds). Place body: `{"kind":"place","sourceId":<positionId>?,"payload":{"title","subtitle","lat","lon"}}`; the payload is a frozen snapshot (title ≤ 200 characters, subtitle ≤ 200, valid coordinates, ≤ 64 KB); `sourceId` is optional and binds the link to a saved position that must exist and belong to the caller (`400` otherwise). Collection body: `{"kind":"collection","sourceId":<collectionId>}` — `sourceId` is mandatory, the collection must belong to the caller and contain at least one stop (`400` otherwise), and the server builds the frozen snapshot itself (collection name title ≤ 200, ordered stops, ≤ 200 stops, ≤ 64 KB; any client-supplied `payload` is ignored). Re-sharing the same position or collection returns the existing link with `200` instead of minting a second token. Any other kind is rejected (`400`). Identity follows the position/place policy; rate-limited with `pwa-critical`.
- `GET /shares?userId={userId}`: Lists the caller's active share links (place and collection) as an array of the same shape (expired links are omitted).
- `DELETE /shares/{token}?userId={userId}`: Revokes a share link (owner only) and answers `204`; an unknown token or another account's token answers `404`. Revocation is a hard delete, so the token stops rendering immediately and the source may be shared again (a new token is minted on the next share).
- `GET /s/{token}`: **Public HTML** share page (no authentication), dispatched by the link's `kind`. Place shares render the frozen snapshot: address, moment, coordinates, an OpenStreetMap embed and two side-by-side buttons — **Google Maps** and **locate.me** (brand names, untranslated so they fit one row on narrow phones); a current photo is shown as hero and `https://…/s/{token}/photo` as `og:image`/`twitter:image`, otherwise the brand card is used. Collection shares render the frozen collection page: name, localized place count description, Leaflet map with numbered markers and a straight polyline in timestamp order, day sections with local time/address/coordinates/tag/comment/photo thumbnails, and a **locate.me** button; the first current stop photo is used as `og:image`/`twitter:image`, otherwise the brand card. Labels follow the visitor's `Accept-Language` (EN/DE/ES/FR, English fallback). Both responses are `noindex` (`meta` + `X-Robots-Tag`), cached for 60 s and rate-limited per client address with the `share-page` bucket. Unknown and expired tokens answer `404` without telling them apart; a corrupt collection snapshot also answers `404`. The reverse proxy exposes this path as `https://www.locate-me.net/s/{token}`; `share.public-base-url` is what the API returns as `url`.
- `POST /positions/{id}/photo?userId={userId}`: Uploads or replaces the photo. The request body is the compressed image itself with its image `Content-Type` (`image/jpeg`, `image/png` or `image/webp`) — no multipart. Answers `200` with the updated position JSON (including `photoKey`), `400` for data that is not a decodable image or has dimensions above 8000×8000, `413` above `photo.max-upload-bytes` (default 2 MB), `404` for an unknown id or another user's position. The stored copies are a JPEG no larger than 1600 px and a 400 px thumbnail; the original upload is discarded.
- `DELETE /positions/{id}/photo?userId={userId}`: Removes the photo files and clears `photoKey`; the position stays. `204`, or `404` for a foreign/unknown position (idempotent for a position without a photo).
- `GET /positions/{id}/photo?userId={userId}&thumb={bool}`: Returns the owner's photo as `image/jpeg` (full, or the thumbnail with `thumb=true`), `Cache-Control: private, max-age=300`; `404` when the position has no photo or belongs to someone else. Identity follows the position policy; writes use `pwa-critical`, reads have their own `photo` budget (60 per 30 s per user) so a history with many thumbnails does not run into the 10-read API limit.
- `GET /s/{token}/photo?thumb={bool}`: Public photo of a **place** share (no authentication): resolves the share (must be `kind=place`), then its `sourceId`'s position; `404` when the share has no source, is another kind, the position has no photo or the photo was deleted. Rate-limited with the `share-photo` bucket (120/min per client address) and cached for 60 s.
- `GET /s/{token}/photo/{positionId}?thumb={bool}`: Public photo of a stop in a **collection** share: requires a `kind=collection` token, verifies that `positionId` is present in the frozen collection snapshot, then serves the owner's current full or thumbnail photo for that position; `404` for any other kind, position not in the snapshot, foreign ownership, missing photo or deleted file. Rate-limited with the `share-photo` bucket and cached for 60 s.
- `GET /collections?userId={userId}`: Lists the caller's collections as `[{"id", "name", "createdAt", "stopCount", "startedAt"?, "endedAt"?, "positionIds":[...], "photoPositionIds":[...]}]`, newest first. `positionIds` are ordered by stop timestamp (id tie-break); `photoPositionIds` carries up to three photo-bearing member position ids for the card covers; `startedAt`/`endedAt` are the earliest/latest stop timestamps and are omitted while empty. Owner-only; `pwa-standard`.
- `POST /collections?userId={userId}`: Creates a collection from `{"name"}` (trimmed, 1–100 characters) and answers `201` with its summary (`Location: /collections/{id}`); invalid/blank names answer `400`. `pwa-critical`.
- `GET /collections/{id}?userId={userId}`: Returns the collection (`id`, `name`, `createdAt`) plus `positions`: the full position JSON of its members ordered by `timestamp` ascending (id tie-break). A foreign or unknown id answers `404`. `pwa-standard`.
- `PUT /collections/{id}?userId={userId}`: Renames the collection from `{"name"}` and returns the updated summary; `400` invalid name, `404` foreign/unknown. `pwa-critical`.
- `DELETE /collections/{id}?userId={userId}`: Deletes the collection and its memberships; the positions survive. `204`, or `404` for a foreign/unknown id. `pwa-critical`.
- `POST /collections/{id}/positions?userId={userId}`: Bulk-adds stops from `{"positionIds":[...]}` (1–500 unique positive ids) and returns `{"added": <new memberships>}`; adding an existing member is skipped, any foreign/unknown position id rejects the whole call with `400`, a foreign/unknown collection answers `404`. `pwa-critical`.
- `DELETE /collections/{id}/positions/{positionId}?userId={userId}`: Removes the membership (idempotent, `204`); the position stays in History; `404` for a foreign/unknown collection. `pwa-critical`.

Collection endpoints follow the position identity policy (bearer token, shared demo user or unmigrated legacy account); every query and mutation is owner-scoped, so another account's collection is indistinguishable from an unknown one.

Position responses include the persisted weather-related fields `temperature`, `weatherCode`, `uvIndex`, and `elevation`. They also include `savedLocalTime` (formatted `yyyy-MM-dd'T'HH:mm:ss`) when the entry carries it; older rows omit it. An entry with a photo includes `photoKey` (a server-generated random key; never accepted from client JSON); entries without one omit it. The `/positions/current` preview additionally returns a response-only `isDay` flag for the current conditions and a `forecast` array with the next `weather.forecast-hours` future hours (the current hour is skipped); each slice carries `time`, `temperature`, `weatherCode`, `uvIndex`, `precipitationProbability` and `isDay`. Neither `isDay` nor `forecast` is persisted, and they are not returned by the other endpoints. No new endpoints were introduced for UV-Index and elevation; they are persisted and returned by the existing endpoints above.

`tag` and `comment` are optional fields: when set on a save (`POST /positions`) they are persisted verbatim and returned in position responses; when absent they are simply not stored. The same applies to `phone`, `website`, `openingHours` and `wheelchair`: the Locate view only sends them when the saved location was an adopted place that carries them, and position responses omit them when they were never set.

Geocoding/weather enrichment happens only when fetching (`GET /positions/current`). Saving (`POST /positions`) persists the client-provided data verbatim – the Locate view sends back exactly the enriched preview data it already fetched, so the backend never re-resolves an already-fetched location.

**Rate limiting:** to protect the backend from request flooding, the read operations
(`GET /positions`, `GET /positions/current`, `GET /places`) and the write/delete
operations (`POST /positions`, `DELETE /positions/{id}`) are rate-limited per user
(token-bucket). When a limit is exceeded the backend answers
`429 Too Many Requests` with a `Retry-After` header and a JSON body
(`{"error":"TOO_MANY_REQUESTS","status":429}`); the frontend shows a friendly
message and keeps the backend status online. `GET /api/system/info` is exempt so
the online/offline status indicator stays reliable, and the admin-only stats
endpoints (`GET /positions/stats`, `GET /places/stats`) are exempt as they require
the secret `adminKey`. Limits:
`pwa-standard` = 10 reads / 30 s, `pwa-critical` = 5 writes+deletes / 30 s, both as
shared pools keyed by `userId`. The game endpoints use the same buckets
(`GET /games/{game}/highscore` reads, `POST /games/{game}/highscore` writes), as
does the world map (`GET /places/cities`, reads) and the collection endpoints
(reads `pwa-standard`, writes/deletes `pwa-critical`). The unauthenticated public
share routes are keyed per client address instead: HTML pages use `share-page`
(60/min) and photos use `share-photo` (120/min).

On top of these per-user request limits, outgoing calls to external services are
protected by **global** token buckets shared by all users, because the providers
limit per API key or source IP: Geoapify 2 calls/s (below its 3 calls/s limit),
Nominatim 1 call/s and Open-Meteo 5 calls/s. A call may wait up to 5 s for a
token; if the wait is exhausted, the request returns the same
`429 Too Many Requests` response. The external limits are configurable via the
`external-api.*` properties.

## 4. Business Objects

The main business object is the `Position` entity, which has the following attributes:

- `id`: The primary key.
- `userId`: The user who owns this position.
- `latitude`, `longitude`: The coordinates of the position.
- `accuracy`: The accuracy of the coordinates.
- `displayName`: A human-readable name for the position — the address composed from road + house number, city and country; for a position adopted from "Places around me" it is the place's formatted Geoapify address.
- `temperature`, `weatherCode`: Weather information.
- `uvIndex`: The current UV-Index at the position.
- `elevation`: The elevation of the position in meters.
- The `/positions/current` preview's `forecast` array and `isDay` flag are display-only and are not attributes of the persisted `Position`.
- `timestamp`: When the position was recorded.
- `savedLocalTime`: The wall-clock date and time at the place when the position was saved (ISO local date-time without offset, supplied by the client from its device clock and stored in `saved_local_time`). Optional and nullable: entries saved before it existed have none and fall back to `timestamp` in the viewer's timezone. Ordering always uses `timestamp`.
- `photoKey`: Random key of the optional photo pair stored in `photo.directory` (`<key>.jpg` and `<key>_thumb.jpg`), or null/absent when the position has no photo. Server-managed only — never read from client JSON.
- `osmCategory`, `osmType`, `addressType`, `houseNumber`, `road`, `city`, `country`: Geocoding information from OpenStreetMap (the POI metadata drives the location icon, while the address parts feed `displayName` and the short address).
- `osmName`: The label of a place the user adopted from "Places around me" (`Name, street houseNumber`); it is not filled by reverse geocoding, so geocoding never stores a POI name.
- `tag`: An optional predefined tag for the position (`HOME`, `WORK`, `PARKING`, `SHOPPING`, `EATING`, `LEISURE`, `FRIENDS`, `HEALTH`).
- `comment`: An optional user-provided comment (max. 75 characters in the UI, 255 in the database).
- `phone`, `website`, `openingHours`, `wheelchair`: A snapshot of the contact details of the place the user picked from "Places around me" (empty for a plain GPS save). Stored on the position instead of referenced from the `places` cache, because that cache is re-written on every Geoapify fetch and may be absent — history must show what was saved, not today's cache row. Column names and lengths mirror `Place` (64 / 512 / 512 / 64).

A second business object is the `Place`, which represents a cached point of interest fetched from Geoapify:

- `placeId`: The primary key (the Geoapify place ID).
- `cachedAt`: When the place was last (re-)fetched.
- `geohash`: A 9-character geohash of the coordinates.
- `latitude`, `longitude`: The coordinates of the place.
- `name`: The Geoapify display name; never blank. Features without a usable `name` are discarded during import, so no synthetic fallback names are stored.
- `primaryCategory`, `secondaryCategory`: The POI category (e.g. leisure / playground).
- `formattedAddress`, `street`, `houseNumber`, `postcode`, `city`, `country`: Address attributes.
- `phone`, `website`, `openingHours`, `wheelchair`: Additional POI metadata.

A third business object is the `GameHighscore`, the best score of one account in one game:

- Stored once per `(userId, game)` with a surrogate `id`. The **community** high score is derived from these rows (highest score; the earliest achievement wins a tie) — there is no separate leaderboard record that could drift from the personal bests.
- `game`: A plain text key (e.g. `breakout`), not an enum, so future games need no schema change.
- `score`: The personal best; only a strictly higher submission replaces it.
- `achievedAt`: Server timestamp of the score that currently counts.
- `city`: The city of that score, nullable and not shown yet.
- The nickname is **not** stored; it is resolved from the account on read, so a rename is reflected and a missing name falls back to `anonymous`.

A fourth business object is the `Collection`, a named, owner-only group of saved positions:

- `id`: The primary key.
- `userId`: The owner; collections are private and every access is owner-scoped.
- `name`: Trimmed, 1–100 characters.
- `createdAt`: Server timestamp.
- The stops are represented by `CollectionEntry` rows (join table): one row per `(collectionId, positionId)` with `id` and `addedAt`. A position can belong to several collections; deleting a collection removes its entries but never the positions, and deleting a position removes its entries. The timeline stats (stop count, date range, distance, cities/countries, highest elevation) are derived from the member positions on read, not stored.
- A collection's public share is a separate frozen snapshot in `share_links` (`kind = 'collection'`, `source_id = collection.id`): it copies the collection name and ordered stop fields (address, coordinates, timestamp/local time, tag, comment, photo flag) but is not a property of the `Collection` entity; subsequent collection changes do not alter the snapshot.

### 4.1. Managing the Tag Vocabulary (`PositionTag`)

The selectable tags are defined by the `PositionTag` enum on the backend and mirrored in the `PREDEFINED_TAGS` list in the frontend (`frontend/js/pages/locate.js`).

**Important – the database column type:** Since 0.4.0 the schema is managed by Flyway and `V1__baseline.sql` defines `tag` as `VARCHAR(32)` directly, so adding tags no longer requires a column conversion. For **pre-0.4.0** databases (converted during the 0.3.0 rollout) the column is already `VARCHAR(32)`. Note: on those older databases the column originally existed as an H2 native `ENUM` whose allowed values were fixed at column creation — changing the vocabulary did not update the column and saving a new tag value failed with HTTP 500. The column was converted to a plain `VARCHAR` once per existing database (backend stopped first, the H2 file is locked while it runs):

```sql
ALTER TABLE positions ALTER COLUMN tag SET DATA TYPE VARCHAR(32) USING (CAST(tag AS VARCHAR));
```

**Adding a tag**
1. Add the new value to the `PositionTag` enum (backend, `locator/entity` package). No database change is needed — the `tag` column is `VARCHAR(32)`.
2. Add the same value to `PREDEFINED_TAGS` in `frontend/js/pages/locate.js` — the tag chips in the Locate view are generated from this list.
3. Redeploy backend and frontend together (backend first). The backend rejects unknown tags with `400 Bad Request`, so a tag can only be saved once both sides know it.

**Removing a tag**
Removing the enum constant is only safe once no saved position still uses the tag: the backend maps the stored value back to the enum on every read, and an unknown value breaks loading the affected history entries.
- Recommended: remove the tag only from `PREDEFINED_TAGS` (frontend). It can then no longer be selected for new saves, while already-saved entries keep their tag pill (the History view shows the stored value without checking the list).
- Full removal: first clear the existing values in the database (`UPDATE positions SET tag = NULL WHERE tag = '<TAG>'`), then remove the enum constant from the backend.

## 5. BCE Architecture

The backend is structured according to the BCE (Boundary-Control-Entity) principle:
every functional area is implemented as a set of boundaries (REST resources),
controls (business logic) and entities (business objects). This documentation
describes the system from a functional point of view; the complete technical
component breakdown lives in `docs/technical-landscape.md` → ECB Architecture.
Each feature — `locator` for positions, `aroundme` for places, `users` for accounts,
`game` for the game high scores, `sharing` for share links and the public share
pages and `collections` for named groups, their owner timeline and the collection
share snapshots — is a separate BCE component.

## 6. Change Log

The change log has moved to [docs/changelog.md](changelog.md) → [Functional Change Log](changelog.md#functional-change-log).
