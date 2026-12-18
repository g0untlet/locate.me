# Locate.me

A personal geo-location tracking application: a mobile-first **Progressive Web App (PWA)** frontend built with vanilla HTML/CSS/JS that requests high-accuracy GPS coordinates from the device and a **Quarkus 3 / Java 25** backend that enriches and persists them. The backend follows the **Boundary-Control-Entity (BCE)** architectural pattern and uses a file-based **H2** database.

## Features

- High-accuracy GPS fix with fast-lock tuning (accepts ~30m fixes in ≤8s, warm reuse of recent fixes)
- Automatic address reverse geocoding (OpenStreetMap / Nominatim)
- Weather, UV index, and elevation enrichment (Open-Meteo)
- Location history with distance and estimated walking, biking and driving times
- Optional tags and comments on saved locations (shown in history and after saving)
- Places around you — POI discovery near a location (Geoapify), cached and served nearest-first
- Installable PWA (no service worker, no client-side caching)

## Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | Vanilla JS (ES6 modules), HTML/CSS, no bundler |
| Backend | Quarkus 3.33, Java 25, BCE architecture |
| Database | H2 (file-based) |
| Reverse Proxy | Two chained proxies: edge **PROXY64** (node64, separate VM) terminates TLS, homelab **Caddy** (origin) serves `http://` site blocks |
| Mapping | Leaflet.js + OpenStreetMap |
| Weather | Open-Meteo API |
| Places | Geoapify Places API |

## Project Structure

```
locate.me/
 ├── frontend/    # PWA frontend (vanilla JS, no build step)
 ├── backend/     # Quarkus microservice (BCE: boundary/control/entity)
 ├── backend-st/  # Out-of-process system tests (MicroProfile REST clients)
 ├── docs/        # Functional scope, technical landscape, upgrade notes
 ├── deploy-frontend-dev.sh
 ├── deploy-backend-dev2.sh
 └── start-*-tunnel.sh   # SSH tunnels for remote development
```

## Getting Started

### Prerequisites

- Java 25
- Maven 3.9+

### Backend (Dev Mode)

```bash
cd backend
mvn quarkus:dev
```

- Application: <http://localhost:8090>
- Swagger UI: <http://localhost:8090/q/swagger-ui>
- The places feature needs a Geoapify API key, passed via the `GEOAPIFY_API_KEY` environment variable (it is not stored in `application.properties`):

  ```bash
  GEOAPIFY_API_KEY=<key> mvn quarkus:dev
  ```

### Frontend

The frontend is a static ES6 application with no build step. Serve `frontend/` with any static server — the origin Caddy in production, behind the PROXY64 edge. Note that HTTPS is required for PWA installation.

## Testing

```bash
# Backend unit + integration tests
cd backend
mvn clean test failsafe:integration-test

# System tests (backend must be running on :8090)
cd backend-st
mvn clean verify
```

## Deployment

- `deploy-frontend-dev.sh` / `deploy-backend-dev2.sh` deploy to the DEV server via rsync/SSH.
- Two proxies are chained: the edge **PROXY64** (node64 module, Docker in a separate VM) terminates TLS (Let's Encrypt) and forwards plain HTTP to the homelab **origin** Caddy on the app server, which serves the static files and reverse-proxies `/api` (and `/s` for share pages) to the backend. The origin's site blocks therefore keep an explicit `http://` scheme — do not remove it.
- Nothing is cached on clients: the origin Caddy sends `Cache-Control: no-store` on all responses.

### Quick API check

```bash
curl -X GET "http://localhost:8090/api/positions?userId=user123"
curl -X GET "http://localhost:8090/api/places?userId=user123&lat=48.135617&lon=11.605802"
```

## Places Cache (Geoapify)

`GET /api/places?userId=&lat=&lon=` discovers points of interest (POIs) near a coordinate via the Geoapify Places API and returns them nearest-first. Results are cached in the H2 `places` table (deduplicated by Geoapify `place_id`).

`geoapify.categories` may contain `|`-separated category groups. Each group triggers its own Geoapify request (using `geoapify.limit`); the results are combined, deduplicated and ordered by distance before they are cached and returned.

| Property | Default | Purpose |
|----------|---------|---------|
| `geoapify.categories` | `catering,commercial,healthcare,leisure,entertainment,sport.fitness\|accommodation.hotel,tourism.sights` | POI category groups fetched and used for a place's primary/secondary category; `\|` separates groups |
| `geoapify.radius` / `geoapify.limit` | `700` m / `20` | Search radius; number of places fetched & cached per category group |
| `aroundme.max-places` | `20` | Places returned per category group (total cap = value × number of groups) |
| `aroundme.cache-radius` | `700` m | Geobox size of the cache-first lookup |
| `aroundme.read-from-cache` | `false` | `false`: always fetch fresh from Geoapify, still write the cache; `true`: serve from the H2 cache first |
| `aroundme.exclude-categories` | `playground` | Secondary categories excluded on cache hits and fresh fetches |
| `GEOAPIFY_API_KEY` | – | API key (env var, not stored in config) |

## Documentation

- [./docs/functional-scope.md](./docs/functional-scope.md) — features, UI views, backend services, business objects
- [./docs/technical-landscape.md](./docs/technical-landscape.md) — architecture, REST API, data model, security, build & deployment
- [./docs/production-upgrade-0.3.0.md](./docs/production-upgrade-0.3.0.md) — H2 CHECK-constraint fix for upgrading 0.2.0 → 0.3.0
