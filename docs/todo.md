# Open Todos

Planned work only, grouped by area. When an item is implemented, add its row to
[`changelog.md`](./changelog.md) and delete the item here in the same change.

State: backend 0.5.0 is live on PROD in legacy mode (2026-12-05; schema V8,
JWT key pair provisioned, 38 legacy accounts imported, claim gate closed).
The PROD frontend is still 0.4.5. Suggested order: frontend 0.5.0 release →
claim/cutover (slice 3) → slice 2 → slice 4.

## Frontend

- [ ] **DEV acceptance of frontend 0.5.0_rc7** (pending): auth gate (claim,
  login, register, demo), 401/expiry, Settings id saved on blur/Enter/hide,
  What's New, the Locate greeting with the account nickname, Arcade and
  Backgammon, Breakout's community high score (submit + offline dashes) and the
  World map view (pins, filter, drill-down) against the 0.5.0 backend.
- [ ] **Frontend 0.5.0 release build**: after acceptance, drop the `_rcX`
  suffix from `APP_VERSION` and `RELEASE_NOTES.version`, set the final
  `APP_BUILD`, bump every changed `?v=` in `frontend/index.html` and the
  `sw.js` `ASSETS` precache, finalise the What's New text (EN/DE/ES/FR) and
  update the website release notes. Deploy to PROD on top of the 0.5.0
  backend; the auth gate starts prompting, while `AUTH_LEGACY_USERID_AUTH`
  stays `true` until the migration push is complete.
- [ ] **Slice 2 — account self-service** (no backend change): a Settings account
  panel for the signed-in user — userId/nickname/recovery email, rename
  (`PUT /users/me`), change password (`PUT /users/me/password`, then clear the
  session and show the login panel because the credential generation invalidates
  the token), change recovery email (`PUT /users/me/recovery-email`, 409 on
  duplicates), an explicit **sign out** (login panel for the same id, demo one
  tap away), and make the user-id field read-only while a session exists.
  Optional but recommended now that tokens live 90 days: a **sign out
  everywhere** that bumps `auth_epoch` for the account.
- [ ] **Slice 3 — migration push and cutover**: a persistent "Secure your
  account" prompt for unmigrated users who chose "Not now" (Locate/Settings
  banner → claim); remove the free-text user-id field entirely (identity comes
  from the session, the login/claim panel, or demo). This is the prerequisite
  for flipping `AUTH_LEGACY_USERID_AUTH=false`.
  `LegacyFallbackDisabledIT` already covers the backend side.

## Backend

- [ ] **Slice 4 — email-based password reset**: `V9__create_password_reset_tokens`
  (`V8` is taken by the places country code), hashed single-use tokens with a
  30-minute expiry, `quarkus-mailer` SMTP delivery, implement
  `/auth/password-reset/*`, frontend reset page. Until this ships, the only
  recovery is the admin reset, which creates a password the admin knows and
  must hand over out of band.
- [ ] Decide the admin reset's fate once email reset exists: keep it as
  break-glass with a forced password change on first login, or remove it.
- [ ] `backend-st` system tests for register/login/claim against a live backend.
- [ ] Retire `ALLOWED_USER_IDS` from the PROD start script after the cutover
  (all legacy accounts claimed, fallback off); `AUTH_ADMIN_USER_IDS` stays.

## Games

- [ ] Decide how to use the stored `city` of the community high score (e.g.
  show it in the Breakout HUD) — it is recorded but not displayed yet.
- [ ] Optional: a one-time "import my local high score" action for accounts whose
  best only ever lived in the browser. Deliberately not automatic: the old
  localStorage key is per device, not per user, and could attribute another
  person's score.

## Ops / Cutover

- [ ] Revoke the exposed `probe123` token now: change its password via
  `PUT /api/users/me/password` (bumps `auth_epoch`, kills the token), then
  deactivate the probe account once an admin token exists.
- [ ] At the frontend cutover: enable claim, claim the admin (`dfoadmin`) and
  add a second admin (admin API or `AUTH_ADMIN_USER_IDS`), then verify
  `GET /api/users` and the `hasPassword` flags.
- [ ] Migration push: every legacy account claims (slice 3 prompt; watch
  `GET /api/users` until no account shows `hasPassword: false`), then set
  `AUTH_LEGACY_USERID_AUTH=false`; afterwards `AUTH_CLAIM_ENABLED=false` again
  (nothing is left to claim).
- [ ] Verify the 0.5.0 frontend on PROD: login, claim, register, demo,
  position CRUD, places, World map, the games and the greeting.
- [ ] Decide Swagger UI exposure in PROD
  (`quarkus.swagger-ui.always-include=true`).
- [ ] Consider Caddy edge rate limiting (TI-002) before public auth traffic.
