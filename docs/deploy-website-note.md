# locate.me – Website: Deployment & Serving (DEV + PROD)

This note explains how to deploy the static marketing/install website (`./website`).
In DEV it is served under `https://locateme-dev.folger.home64.de/website/`; in PROD it
is served at `https://locateme.srv64.de/website/` and via `https://www.locate-me.net/`.

The website is deployed to a **dedicated folder** (`/home/gauntlet/homelab/locate.me.dev/website/`)
next to the frontend. Nothing of the app (frontend, backend, data) is touched.
A section below covers the PROD setup (`locate-me.net` + `locateme.srv64.de/website/`).

> **Domains & hosting:** The **app** (DEV: `locateme-dev.folger.home64.de`, PROD:
> `locateme.srv64.de`) is a separate thing from the **static website**. In PROD the
> website's content is physically hosted at `https://locateme.srv64.de/website/`. The
> `locate-me.net` hoster does **not** allow uploading static content, so `locate-me.net`
> is configured via a `CNAME` for `www.locate-me.net` (→ `locateme.srv64.de`) plus a
> hoster-side forward for the apex `locate-me.net` → `www`. The origin Caddy then serves
> the same folder at the root of `https://www.locate-me.net/` (TLS happens at the PROXY64 edge).

## Topology (read this first)

Two proxies are chained:

```
browser --HTTPS--> PROXY64 edge (node64 Docker, separate VM; TLS, Let's Encrypt, 80→443) --HTTP--> origin Caddy (this Caddyfile, homelab)
```

- The **edge** is **PROXY64** (a module of node64, running as Docker in a separate VM on
  the homelab). It terminates TLS, holds the Let's Encrypt certificates and redirects
  plain HTTP to HTTPS. It forwards every path unchanged, so a new route never needs a
  change there. Its built-in access lists / blocklists replaced fail2ban.
- The **origin** Caddy is the Docker container with this Caddyfile. It only speaks HTTP,
  so its site addresses are written **with an explicit `http://` scheme**
  (`http://www.locate-me.net`, `http://locateme-dev.folger.home64.de`, …). Dropping the
  scheme would enable automatic HTTPS on the origin, which cannot obtain a certificate
  for a name terminated in front, and it would break the site.
- Consequences: `caddy validate`/`reload` only affect the origin; TLS certificates, HSTS
  and the HTTP→HTTPS redirect belong to PROXY64; the edge sets `X-Forwarded-For`, the
  origin appends its peer, and the backend's per-client buckets rely on that chain; the
  edge's logs/blocking see the real client IPs (the origin logs show the edge).

## Prerequisites

- The origin Caddy runs as a Docker container (bind mounts are defined in its `docker-compose.yml`). PROXY64 at the edge is a separate node64 container in its own VM.
- `deploy-website-dev.sh` is executable and run from the project root.
- The website folder is currently **not** mounted into the Caddy container – only the
  frontend folders are. This is fixed in Step 2.

## Step 1 – Deploy the website files

From the repository root:

```bash
./deploy-website-dev.sh
```

This rsyncs `./website/` to `gauntlet@192.168.178.88:/home/gauntlet/homelab/locate.me.dev/website/`.

Verify on the server:

```bash
ssh gauntlet@192.168.178.88 'ls -la /home/gauntlet/homelab/locate.me.dev/website/'
```

## Step 2 – Expose the folder to the Caddy container (DEV)

Edit the Caddy service in your `docker-compose.yml` (the directory containing the
Caddy service) and add this volume next to the frontend mounts:

```yaml
      - /home/gauntlet/homelab/locate.me.dev/website:/var/www/locate.me.dev/website  #locate.me dev website
```

Then recreate the container so the new mount becomes active:

```bash
docker compose up -d
```

> **Note:** Bind mounts are fixed at container creation – a plain `caddy reload`
> cannot add a new volume. The container must be recreated (`up -d` handles this).

## Step 3 – Add the Caddy route (DEV block only)

In your `Caddyfile`, edit the `http://locateme-dev.folger.home64.de` block and insert the
following **between** `handle /api* { ... }` and the fallback `handle { file_server }`:

```
    # Statische Website (Marketing/Installations-Seite) im Unterpfad
    handle_path /website/* {
        root * /var/www/locate.me.dev/website
        file_server
    }

    # Ohne abschließenden Slash direkt auf /website/ weiterleiten
    handle /website {
        redir /website/ permanent
    }
```

Notes:

- `handle_path` strips the `/website` prefix, so `/website/css/style.css` is served
  from `/var/www/locate.me.dev/website/css/style.css`. A plain `handle` without
  prefix-stripping would look in `…/website/website/…` and 404.
- The site uses only relative asset links, so it works under the subpath.
- The block's existing `header Cache-Control "no-store"` also applies to `/website/`.
- Order matters: the new blocks must stay **above** the fallback `handle { file_server }`
  so `/website/*` is matched first. `/api*` and `/website/*` never overlap.

## Step 4 – Validate + (re)load Caddy

Validate the Caddyfile (catches typos before they break the server):

```bash
docker exec caddy caddy validate --config /etc/caddy/Caddyfile
```

If you changed **only** the Caddyfile (no compose change), hot-reload it:

```bash
docker exec caddy caddy reload --config /etc/caddy/Caddyfile
```

If you recreated the container in Step 2, Caddy loads the new config automatically
on start. Confirm the container is healthy:

```bash
docker compose ps
```

## Step 5 – Test

- English: <https://locateme-dev.folger.home64.de/website/>
- German: <https://locateme-dev.folger.home64.de/website/index.de.html>
- Also verify on a smartphone: layout, EN↔DE language switch, dark-mode toggle.

---

## PROD – Website on locateme.srv64.de/website/ + www.locate-me.net (DNS alias)

In PROD the **static website content is physically hosted on the app server** at
`https://locateme.srv64.de/website/` (a subpath of the PROD app domain). The
`locate-me.net` hoster allows no content upload, so the website is reached via a
`CNAME` for `www.locate-me.net` (→ `locateme.srv64.de`) plus a hoster-side forward for
the apex `locate-me.net` → `www`. The origin Caddy serves the **same folder** at the root of
`https://www.locate-me.net/`. The app itself stays at `https://locateme.srv64.de/`
(root) and is not touched.

### P1 – DNS / forwarding (at the locate-me.net hoster)

The hoster only forwards DNS – no files are uploaded there.

- `CNAME` record: `www.locate-me.net` → `locateme.srv64.de`.
- Apex `locate-me.net`: **no** `A` record for the website; the hoster provides a
  `www`-forward for the apex (`locate-me.net` → `www`). This forward works over HTTP
  only – HTTPS on the apex is **not available** hoster-side (accepted limitation).
- The edge (PROXY64) provisions the Let's Encrypt certificate for `www.locate-me.net`
  once the `CNAME` resolves publicly. Make sure the `CNAME` is live *before* testing
  HTTPS; TLS is not handled by the origin Caddy.

### P2 – Deploy the website files

From the repository root:

```bash
./deploy-website-prod.sh
```

This rsyncs `./website/` to `gauntlet@192.168.178.88:/home/gauntlet/homelab/locate.me/website/`
(the PROD app lives in `~/homelab/locate.me/`, same server as DEV).

Verify on the server:

```bash
ssh gauntlet@192.168.178.88 'ls -la /home/gauntlet/homelab/locate.me/website/'
```

### P3 – Expose the folder to the Caddy container (PROD)

Edit the Caddy service in your `docker-compose.yml` and add this volume next to the
PROD frontend mount:

```yaml
      - /home/gauntlet/homelab/locate.me/website:/var/www/locate.me/website  #locate.me prod website
```

Then recreate the container so the new mount becomes active:

```bash
docker compose up -d
```

> **Note:** Bind mounts are fixed at container creation – a plain `caddy reload`
> cannot add a new volume. The container must be recreated (`up -d` handles this).

### P4 – Caddy routes (two parts)

**Part A – `locateme.srv64.de` block: serve the website under `/website/`.**
Insert the following **between** `handle /api* { ... }` and the fallback
`handle { file_server }` (identical to DEV Step 3):

```
    # Statische Website (Marketing/Installations-Seite) im Unterpfad
    handle_path /website/* {
        root * /var/www/locate.me/website
        file_server
    }

    # Ohne abschließenden Slash direkt auf /website/ weiterleiten
    handle /website {
        redir /website/ permanent
    }
```

**Part B – new `www.locate-me.net` host block: serve the same folder at the root.**
Add a dedicated site block (the `CNAME` from P1 points this host at this server).
The apex `locate-me.net` is **not** in the Caddyfile – the hoster forwards it to `www`:

```
http://www.locate-me.net {
    root * /var/www/locate.me/website
    handle /api* {
        reverse_proxy 192.168.178.88:8080
    }
    # Short share links: /s/<token> is rewritten onto the backend route
    # /api/s/<token>. The token is a single URL-safe segment (base64url), so the
    # substring replacement can never hit a second "/s/".
    handle /s/* {
        uri replace /s/ /api/s/
        reverse_proxy 192.168.178.88:8080
    }
    handle {
        file_server
    }
    header Cache-Control "no-store"
}
```

> `http://` is deliberate: TLS terminates on the PROXY64 edge (see Topology).

> `uri replace` needs Caddy ≥ 2.7. On an older build use
> `uri strip_prefix /s` followed by `rewrite * /api/s{uri}` inside the same
> `handle /s/*` block.

The `/api*` handle makes `/api/system/info` reachable from this host's **own origin**,
so the footer status indicator works on `www.locate-me.net` without CORS (the website
uses a root-relative `/api/system/info` fetch; `locateme.srv64.de/website/` and the DEV
site on `locateme-dev.folger.home64.de/website/` behave the same way through their
existing `/api*` handles).

**No-conflict guarantee.** The three path namespaces are disjoint and Caddy `handle`
blocks are mutually exclusive (first match wins; the fallback only serves what no
earlier handle matched):

| Path prefix | Served by |
|---|---|
| `/api/*` | Quarkus backend |
| `/s/*` | Quarkus backend (rewritten to `/api/s/*`; public share pages) |
| `/website/*` | static website folder |
| everything else (root `/`, `/app.js`, …) | PWA frontend |

Order must stay `/api*` → `/website/*` → `/website` redirect → fallback. The PWA has
no URL routes and never requests `/website`, so requests are consumed by the website
handler and cannot fall through to the app. `www.locate-me.net` is a separate block and
never touches the app. If the app suddenly serves `/website/…`, a catch-all /
top-level `file_server` was placed above the `/website/*` handle (see Troubleshooting).

### P5 – Validate + (re)load Caddy

Validate the Caddyfile (catches typos before they break the server):

```bash
docker exec caddy caddy validate --config /etc/caddy/Caddyfile
```

If you changed **only** the Caddyfile (no compose change), hot-reload it:

```bash
docker exec caddy caddy reload --config /etc/caddy/Caddyfile
```

If you recreated the container in P3, Caddy loads the new config automatically on
start. Confirm the container is healthy:

```bash
docker compose ps
```

### P6 – Test

- Canonical content: <https://locateme.srv64.de/website/> and
  <https://locateme.srv64.de/website/index.de.html>.
- Custom domain: <https://www.locate-me.net/> and <https://www.locate-me.net/index.de.html>.
- Apex: <http://locate-me.net/> (hoster `www`-forward; apex HTTPS intentionally not
  available hoster-side). With the two-proxy setup an apex certificate would have to
  live on the **edge** proxy and the hoster would have to forward to `https://www…`.
- The app must be unaffected: <https://locateme.srv64.de/>.
- Also verify on a smartphone: layout, EN↔DE language switch, dark-mode toggle.
- Status indicator: the footer dot must turn green + "Online" on
  <https://locateme.srv64.de/website/>, <https://www.locate-me.net/> and the DEV site
  (needs the respective backend up); "Offline" only when the backend is down.
  API reachability check: <https://www.locate-me.net/api/system/info>.

---

## Troubleshooting

| Symptom | Cause / Fix |
|---|---|
| 404 on `/website/` | Bind mount missing or container not recreated → re-check Step 2. |
| Assets (CSS/JS) 404 under `/website/` | Shipping the `../` form of links; the site must use relative links (it does). Confirm no `<base>` tag was added. |
| `/api*` broken after the change | The new `handle` blocks were placed **above** `handle /api*` in a conflicting position; order is `/api*` → `/website*` → fallback. Give `/website/*` a matcher that cannot match `/api`. |
| App suddenly serves `/website/…` (PROD `locateme.srv64.de`) | A catch-all / top-level `file_server` (or `try_files` rewrite) was placed **above** the `/website/*` `handle_path`. Enforce the order `/api*` → `/website/*` → `/website` redirect → fallback. |
| `www.locate-me.net` does not load / TLS error | `CNAME` not live yet (P1); the edge (PROXY64) cannot provision the certificate until it resolves publicly. |
| `https://locate-me.net/` (apex) fails | Expected – the hoster's `www`-forward works over HTTP only; apex HTTPS is not available hoster-side. Use `https://www.locate-me.net/`. |
| Language switch missing | Open `/website/index.de.html` directly; the EN↔DE links are relative and work from any `/website/` page. |