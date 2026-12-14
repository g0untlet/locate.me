# Open Todos

Planned work only, grouped by area. When an item is implemented, add its row to
[`changelog.md`](./changelog.md) and delete the item here in the same change.

State: backend 0.5.0 and frontend 0.5.0 are live on PROD since 2026-12-11
(schema V9, JWT key pair provisioned, 38 legacy accounts imported, claim gate
enabled, `AUTH_LEGACY_USERID_AUTH=true`, Gotify notifications on, World Map
disabled). `df22` and `dfoadmin` are claimed; the remaining ACTIVE legacy
accounts still need to claim, and the second admin is deferred. The 0.5.0
website release notes are live. Suggested order: migration push/cutover →
slice 2 → slice 4 → the USP roadmap below; R1 is frontend-only and may ship at
any time.

## Product Roadmap — Differentiators (USP)

Why: the app currently competes on Google Maps' feature axis (save a place,
weather, POIs, distance), where it cannot win. These slices move it onto the
axis Google cannot copy — *your* places, *your* moment, *your* server — and
each one is independently shippable. R1 (the moment sentence) shipped with
frontend 0.6.0; order for the rest: **R2 → R3 → R4**.

Guardrail: every Google-parity feature (more weather widgets, more POI filters)
dilutes the differentiator and re-invites "I can do that with Google Maps too".
Work in this section takes precedence over widening the checklist.

- [ ] **R2 — local save time (backend + frontend, S; `V11__…`)**: day grouping
  and any time-of-day wording need the *location's* local time, but
  `Position.timestamp` is a UTC `Instant` with no offset. Add a nullable,
  client-supplied `saved_local_time` (or `offset_minutes` + `is_day`) set on
  save from the device clock; legacy rows stay null and simply skip
  time-of-day. Unblocks the "saved in the evening" fragment in R1 and correct
  day grouping in R4 (a Hawaii trip viewed from Germany must not shift days).
  No UI change on its own. Note: `V11` stays reserved for the password-reset
  tokens (V10 is the share links, see Backend).
- [ ] **R3 — photo per moment (backend + frontend, M; `V12__…`)**: one optional
  photo per position. A single `<input type="file" accept="image/*">` covers
  camera *and* gallery — no `capture` attribute, no media permissions. Compress
  on the client (canvas downscale ~1600 px, JPEG q0.8) plus a ~400 px thumbnail;
  canvas re-encoding strips EXIF deliberately, embedded GPS would contradict the
  privacy claim. Store files on disk in a configurable directory
  (`data/photos/` + path columns), not H2 BLOBs, and add the directory to the
  backup routine; validate server-side (MIME, size cap, decode). Delete paths:
  position delete → photo, explicit "remove photo" (keep the moment), account
  wipe. Serve through an authorized endpoint — `<img>` cannot send the bearer
  header, so fetch via `authorizedFetch` → `blob:` URL with
  `IntersectionObserver` lazy loading; design the check to also accept a share
  token later (R4b). One photo per position in v1; no gallery.
- [ ] **R4 — trip recap (backend + frontend, M/L; `V13__…`)**: group saved
  positions into a named trip ("Hawaii"). `trips` (id, user_id, name,
  created_at, nullable start/end, visibility, nullable share_token) plus
  `positions.trip_id` (nullable FK, `ON DELETE SET NULL`, indexed) — deleting a
  trip unlinks its stops, it never deletes them. Minimal CRUD:
  create/list/rename/delete and assign/unassign a stop (History action tray)
  with a bulk "assign these N" picker. Timeline page: day sections in local time
  (R2), each stop with time, address, moment sentence (R1), photo (R3) and
  note, a stats header (days, stops, distance sum, cities/countries, highest
  elevation) and a Leaflet polyline through the stops in timestamp order — a
  trace, not a route (no routing provider).
  - [ ] **R4a — owner-only timeline (M)**: the slices above; already a distinct
    product on its own.
  - [ ] **R4b — public read-only link (S–M)**: unguessable 128-bit token →
    read-only page, recipients register nothing. It exposes the whole trip
    (coordinates, addresses, timestamps, comments, photos) — show a "what will
    be visible" preview, make it revocable (regenerate/clear the token),
    rate-limit it, and let the photo endpoint accept the share token. The token
    in the path lands in the Caddy access log; never log it at DEBUG.
  - [ ] **R4c — community visibility (S)**: `visibility = 'community'` shows
    the trip to all logged-in users; a per-user ACL is overkill for this trusted
    small user base.

## Frontend

- [ ] **Slice 2 — account self-service** (no backend change): a Settings account
  panel for the signed-in user — userId/nickname/recovery email, rename
  (`PUT /users/me`), change password (`PUT /users/me/password`, then clear the
  session and show the login panel because the credential generation invalidates
  the token), change recovery email (`PUT /users/me/recovery-email`, 409 on
  duplicates), an explicit **sign out** (login panel for the same id, demo one
  tap away), and make the user-id field read-only while a session exists.
  Optional but recommended now that tokens live 90 days: a **sign out
  everywhere** that bumps `auth_epoch` for the account.
- [ ] **Slice 3 — migration push and cutover UI**: a persistent "Secure your
  account" prompt for unmigrated users who chose "Not now" (Locate/Settings
  banner → claim); remove the free-text user-id field entirely (identity comes
  from the session, the login/claim panel, or demo). Claim is already enabled
  and the 0.5.0 frontend is live; this UI work and the migration push are the
  prerequisites for flipping `AUTH_LEGACY_USERID_AUTH=false`.
  `LegacyFallbackDisabledIT` already covers the backend side.

## Backend

- [ ] **Slice 4 — email-based password reset**: `V11__create_password_reset_tokens`
  (`V8` is the places country code, `V9` its backfill, `V10` the share links),
  hashed single-use tokens with a 30-minute expiry, `quarkus-mailer` SMTP
  delivery, implement `/auth/password-reset/*`, frontend reset page. Until this
  ships, the only recovery is the admin reset, which creates a password the
  admin knows and must hand over out of band.
- [ ] Decide the admin reset's fate once email reset exists: keep it as
  break-glass with a forced password change on first login, or remove it.
- [ ] `backend-st` system tests for register/login/claim against a live backend.
- [ ] Retire `ALLOWED_USER_IDS` from the PROD start script after the cutover
  (all legacy accounts claimed, fallback off); `AUTH_ADMIN_USER_IDS` stays.

## Share Links

State (0.6.0): a share row lives **forever** — `expires_at` is never set and there is
no UI to revoke. `DELETE /api/shares/{token}` exists (owner-only, hard delete) but is
only reachable via curl. The read path already honours an expiry
(`ShareLinks.isReadable` → 404 via `findPublic`, hidden in `GET /api/shares`), so
enforcement is in place; only the lifecycle is missing.

- [ ] **Default expiry**: `share.expiry-days` (0 = forever) and set `expires_at` on
  create; the public page and the share list already filter on it. Consider per-kind
  defaults (place long, trip short) and exposing `expiresAt` in the API response so
  the app could show "expires in …".
- [ ] **Collision-safe create** (must ship *with* expiry): an expired row still holds
  the unique `(user_id, kind, source_id)` key, so re-sharing that position would
  violate the constraint and answer 500. Delete/replace the expired row inside
  `create()` before inserting.
- [ ] **Prune expired rows**: lazy (`DELETE … WHERE expires_at < now()` at the start of
  `create()`, no new dependency) or a daily job (`quarkus-scheduler` +
  `QuarkusTransaction.requiringNew()` in a control — `@Transactional` stays
  boundary-only by ArchUnit). Until then, expired rows accumulate unreachable.
- [ ] **Revoke UI**: no in-app way to take a link back. `GET /api/shares`,
  `DELETE /api/shares/{token}` and `apiDeleteShare()` already exist — a Settings
  panel listing the caller's links (or a toggle on the History tile) closes the gap.
- [ ] **Deactivated accounts**: their links keep rendering — the public page never
  looks at the owner's status. Decide whether to 404 shares of a disabled account.
- [ ] Optional: dedupe **unsaved** shares (each Locate-view share creates a row, no
  `sourceId`) via a payload hash column, if the table ever gets noisy.

## Games

- [ ] Decide how to use the stored `city` of the community high score (e.g.
  show it in the Breakout HUD) — it is recorded but not displayed yet.
- [ ] Optional: a one-time "import my local high score" action for accounts whose
  best only ever lived in the browser. Deliberately not automatic: the old
  localStorage key is per device, not per user, and could attribute another
  person's score.

## Ops / Cutover

- [ ] **Add the second admin `dfoadmin1`** (deferred, reminder): create it via
  `POST /api/users` with `roles:["ADMIN"]`, a strong password and a recovery
  email (no restart), or add it to `ALLOWED_USER_IDS` + `AUTH_ADMIN_USER_IDS`,
  restart and claim it. `dfoadmin` is the active admin; this is the
  admin-recovery safety net until slice 4.
- [ ] Migration push: the remaining ACTIVE legacy accounts claim through the
  0.5.0 frontend (notes → claim); watch `GET /api/users` until no ACTIVE
  account shows `hasPassword: false` and follow the Gotify claim messages. Then
  set `AUTH_LEGACY_USERID_AUTH=false`; afterwards `AUTH_CLAIM_ENABLED=false`
  again (nothing is left to claim).
- [ ] Enable the World Map on PROD when ready: `WORLD_MAP_ENABLED=true` and
  restart; the 0.5.0 frontend then shows the World page. Decide at that point
  whether to announce it in the app/website release notes (currently
  deliberately omitted).
- [ ] Decide Swagger UI exposure in PROD
  (`quarkus.swagger-ui.always-include=true`).
- [ ] **Fix the apex HTTPS (`locate-me.net`)**: the apex is not in the Caddyfile —
  it resolves to `217.160.0.120` (IONOS forwarding), which answers HTTP with a
  302 to `https://www.locate-me.net/` but has no certificate, so TLS-first
  browsers show a certificate error on the bare domain. `www.locate-me.net` and
  `app.locate-me.net` are CNAMEs to `folger.home64.de` and carry a Let's
  Encrypt cert from Caddy, so only the apex is affected. Fix: move the apex DNS
  to the server (prefer IONOS ALIAS/ANAME/CNAME-flattening to
  `folger.home64.de`, which survives the dynamic IP; otherwise an A record to
  the current address) and add a `locate-me.net` block to the origin Caddyfile that
  permanently redirects to `https://www.locate-me.net{uri}`, then
  `caddy validate` + `docker exec caddy caddy reload`. Verify
  `https://locate-me.net/` answers 308 and its cert SAN includes
  `locate-me.net`. If the domain product locks the apex DNS, the only
  alternative is the hoster's "forward with HTTPS" option.
  Mind the two-proxy topology: the redirect block belongs on the **origin** Caddy
  (`http://locate-me.net { redir https://www.locate-me.net{uri} permanent }`, scheme
  deliberate), while the certificate for `locate-me.net` has to be issued on the
  **edge** proxy — so the apex must resolve to the edge (ALIAS/ANAME preferred) or the
  hoster must forward to `https://www…` itself. Only then consider HSTS — not before the
  apex cert is verified. All app/website links already use `www`, so this only
  affects people typing the bare domain.
- [ ] Consider Caddy edge rate limiting (TI-002) before public auth traffic.
