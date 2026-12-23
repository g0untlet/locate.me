# Open Todos

Planned work only, grouped by area. When an item is implemented, add its row to
[`changelog.md`](./changelog.md) and delete the item here in the same change.

State: backend 0.5.0 and frontend 0.5.0 are live on PROD since 2026-12-11
(schema V9, JWT key pair provisioned, 38 legacy accounts imported, claim gate
enabled, `AUTH_LEGACY_USERID_AUTH=true`, Gotify notifications on, World Map
disabled). `df22` and `dfoadmin` are claimed, and the second admin `dfoadmin1`
is active; the remaining ACTIVE legacy accounts still need to claim. The 0.5.0
website release notes are live. Suggested order: migration push/cutover →
slice 2 → slice 4 → the USP roadmap below; R1 is frontend-only and may ship at
any time.

## Product Roadmap — Differentiators (USP)

Why: the app currently competes on Google Maps' feature axis (save a place,
weather, POIs, distance), where it cannot win. These slices move it onto the
axis Google cannot copy — *your* places, *your* moment, *your* server — and
each one is independently shippable. R1 (the moment sentence), R2 (local save
time), R3 (photo per moment), R4a (owner-only collections) and R4b (public
read-only collection link) shipped with 0.6.0; next: **R4c**.

Guardrail: every Google-parity feature (more weather widgets, more POI filters)
dilutes the differentiator and re-invites "I can do that with Google Maps too".
Work in this section takes precedence over widening the checklist.

- [ ] **R4 — collection recap, follow-up (backend + frontend)**: R4a and R4b
  shipped with 0.6.0 — **collections** (`V13__create_collections.sql`:
  `collections` + `collection_positions`, CRUD, bulk add/remove, Collections
  bottom-nav page with counter, list cards, stats header, day-grouped timeline with local
  save time, photos/moments and numbered Leaflet markers) plus public
  read-only links (`share_links` `kind = 'collection'` live reference, preview
  dialog with live-link notice, copy/share/revoke/regenerate UI, public Qute
  page with live stats header, journey timeline/Leaflet markers/token-scoped
  photos and `no-store` caching, `share-photo` bucket). Remaining slice:
  - [ ] **R4c — community visibility (S)**: `visibility = 'community'` (new
    column on `collections`) shows the collection to all logged-in users; a
    per-user ACL is overkill for this trusted small user base.

- [ ] **R5 — Collection Story Card (frontend-only, S–M)**: turn a collection
  into a shareable keepsake image generated entirely on the device (Canvas, no
  backend/schema change, no server upload). Entry from the collection Share
  dialog ("Create story card") → preview modal with **Save image** and native
  file share (`navigator.share`, download fallback). One polished 9:16 story
  card to start: collection name/date range, key stats, minimal route outline
  drawn from the coordinates (no map tiles), up to 3–4 photos, one or two
  data-driven details (highest point, longest leg, a comment), and a subtle
  locate.me footer (optional tiny short-link/QR bridge to the live collection).
  Localized EN/DE/ES/FR, light/dark themes, DPR export. This is the emotional
  payoff/USP: a deliberate static keepsake next to the live, revocable share
  link — private by default, no social feed and no live tracking.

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

- [ ] **Slice 4 — email-based password reset**: `V14__create_password_reset_tokens`
  (`V8` is the places country code, `V9` its backfill, `V10` the share links,
  `V11` the saved local time, `V12` the photo key, `V13` the collections),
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

State (0.6.0): a share row lives **forever** — `expires_at` is never set. Collection
shares have an in-app preview/copy/revoke/regenerate dialog; place shares still have
no in-app revoke (just `DELETE /api/shares/{token}` via curl). The read path already
honours an expiry (`ShareLinks.isReadable` → 404 via `findPublic`, hidden in
`GET /api/shares`), so enforcement is in place; only the lifecycle is missing.

- [ ] **Default expiry**: `share.expiry-days` (0 = forever) and set `expires_at` on
  create; the public page and the share list already filter on it. Consider per-kind
  defaults (place long, collection short) and exposing `expiresAt` in the API response so
  the app could show "expires in …".
- [ ] **Collision-safe create** (must ship *with* expiry): an expired row still holds
  the unique `(user_id, kind, source_id)` key, so re-sharing that position would
  violate the constraint and answer 500. Delete/replace the expired row inside
  `create()` before inserting.
- [ ] **Prune expired rows**: lazy (`DELETE … WHERE expires_at < now()` at the start of
  `create()`, no new dependency) or a daily job (`quarkus-scheduler` +
  `QuarkusTransaction.requiringNew()` in a control — `@Transactional` stays
  boundary-only by ArchUnit). Until then, expired rows accumulate unreachable.
- [ ] **Revoke UI for place shares / all links**: collection shares can be revoked
  from their detail dialog, but place shares have no in-app revoke. `GET /api/shares`,
  `DELETE /api/shares/{token}` and `apiDeleteShare()` already exist — a Settings
  panel listing the caller's links closes the remaining gap.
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

- [ ] Migration push: the remaining ACTIVE legacy accounts claim through the
  0.6.0 frontend (notes → claim); watch `GET /api/users` until no ACTIVE
  account shows `hasPassword: false` and follow the Gotify claim messages. Then
  set `AUTH_LEGACY_USERID_AUTH=false`; afterwards `AUTH_CLAIM_ENABLED=false`
  again (nothing is left to claim).
- [ ] Enable the World Map on PROD when ready: `WORLD_MAP_ENABLED=true` and
  restart; the 0.6.0 frontend then shows the World map in Settings. Decide at that point
  whether to announce it in the app/website release notes (currently
  deliberately omitted).
- [ ] Decide Swagger UI exposure in PROD
  (`quarkus.swagger-ui.always-include=true`).
- [ ] **Fix the apex HTTPS (`locate-me.net`)**: the apex is not in the Caddyfile —
  it resolves to `217.160.0.120` (IONOS forwarding), which answers HTTP with a
  302 to `https://www.locate-me.net/` but has no certificate, so TLS-first
  browsers show a certificate error on the bare domain. `www.locate-me.net` and
  `app.locate-me.net` are CNAMEs to `folger.home64.de` and carry a Let's
  Encrypt cert from the PROXY64 edge, so only the apex is affected. Fix: move the apex DNS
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
  **PROXY64 edge** (add the host there; node64 manages Let's Encrypt) — so the apex must
  resolve to the edge (ALIAS/ANAME preferred) or the hoster must forward to
  `https://www…` itself. Only then consider HSTS — not before the
  apex cert is verified. All app/website links already use `www`, so this only
  affects people typing the bare domain.
- [ ] Consider edge rate limiting (TI-002) at the PROXY64 edge (its built-in visitor
  limits / CDN64) before public auth traffic.
- [ ] **Verify `X-Forwarded-For` after the edge migration (PROXY64 → origin Caddy →
  Quarkus)**: the per-IP buckets (`share-page`/`share-photo`, login/registration/demo in
  `AuthRateLimits`) key on the client address resolved through
  `quarkus.http.proxy.proxy-address-forwarding=true`. Confirm PROXY64 forwards the real
  client address and that different devices do not collapse into one bucket (e.g. hit
  `/s/<token>` 61 times from one device and verify another device still gets a 200); if
  they do, inspect the forwarded chain and `quarkus.http.proxy.trusted-proxies`.
