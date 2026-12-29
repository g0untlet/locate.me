import { API_BASE_URL, API_PATH } from './config.js?v=0.6.1_rc3_12';
import { t, getLanguage } from './i18n.js';
import { clearSession, getToken } from './auth.js';

/* ==========================================================================
   Internal: build a typed Error for HTTP 429 (rate limited). Carries
   status=429 and the Retry-After header value (seconds) so callers can show
   a friendly message and/or schedule a retry.
   ========================================================================== */
function tooManyRequestsError(response) {
    const header = response.headers.get('Retry-After');
    const retryAfter = header ? parseInt(header, 10) : null;
    const error = new Error(t('errors.tooManyRequests'));
    error.status = 429;
    error.retryAfter = Number.isNaN(retryAfter) ? null : retryAfter;
    return error;
}

/* ==========================================================================
   Internal: fetch for the authenticated business endpoints. A stored session
   adds the bearer token; the backend then derives the identity from the token
   and ignores the userId query parameter (kept for the service-worker cache
   key). A 401 means the current identity can no longer authenticate — the
   token was rejected, or it had already expired and was dropped by
   readSession() — so the session is cleared and the auth gate takes over
   instead of the app silently falling back to the legacy parameter.
   ========================================================================== */
async function authorizedFetch(url, options = {}) {
    const token = getToken();
    const headers = { ...(options.headers || {}) };
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }
    const response = await fetch(url, { ...options, headers });
    if (response.status === 401) {
        clearSession();
        window.dispatchEvent(new Event('locateme:session-expired'));
    }
    return response;
}

/* ==========================================================================
   Internal: the public auth endpoints never send the bearer token (a stale
   token on /auth/login must not be treated as an authentication attempt) and
   a 401 is a credentials error, not a session expiry.
   ========================================================================== */
async function postAuth(path, payload) {
    const response = await fetch(`${API_BASE_URL}${API_PATH}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });
    if (response.status === 429) throw tooManyRequestsError(response);

    if (!response.ok) {
        let serverMessage = null;
        try {
            const body = await response.json();
            serverMessage = body && body.error ? body.error : null;
        } catch (e) {
            /* no JSON body – use the status below */
        }
        const error = new Error(serverMessage || `Server returned status ${response.status}`);
        error.status = response.status;
        error.serverMessage = serverMessage;
        throw error;
    }
    return response.json();
}

/* ==========================================================================
   POST /api/auth/register – create an account and return the token envelope.
   ========================================================================== */
export async function apiRegister(payload) {
    return postAuth('/auth/register', payload);
}

/* ==========================================================================
   POST /api/auth/login – verify credentials and return the token envelope.
   ========================================================================== */
export async function apiLogin(payload) {
    return postAuth('/auth/login', payload);
}

/* ==========================================================================
   POST /api/auth/claim – one-time migration of an imported legacy account.
   ========================================================================== */
export async function apiClaim(payload) {
    return postAuth('/auth/claim', payload);
}

/* ==========================================================================
   GET /api/auth/migration-status/{userId}
   Returns: { migrationRequired: boolean }
   ========================================================================== */
export async function apiMigrationStatus(userId) {
    const url = `${API_BASE_URL}${API_PATH}/auth/migration-status/${encodeURIComponent(userId)}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    try {
        const response = await fetch(url, { signal: controller.signal });
        if (response.status === 429) throw tooManyRequestsError(response);
        if (!response.ok) {
            const error = new Error(`Server returned status ${response.status}`);
            error.status = response.status;
            throw error;
        }
        return response.json();
    } finally {
        clearTimeout(timeoutId);
    }
}

/* ==========================================================================
   GET /api/users/me
   Returns the safe profile projection of the signed-in account, including
   the optional display name. Requires a bearer token; authorizedFetch clears
   the session and emits locateme:session-expired on a 401.
   ========================================================================== */
export async function apiGetMe() {
    const response = await authorizedFetch(`${API_BASE_URL}${API_PATH}/users/me`);
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok) {
        const error = new Error(`Server returned status ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return response.json();
}

/* ==========================================================================
   GET /api/system/info
   Returns: { artifactId, version, startupTime }
   Throws on network error or non-ok response.
   ========================================================================== */
export async function apiGetSystemInfo() {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    const response = await fetch(`${API_BASE_URL}${API_PATH}/system/info`, {
        signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok) throw new Error(t('errors.backendStatus'));
    return response.json();
}

/* ==========================================================================
   GET /api/positions
   lat/lon optional – wenn übergeben, berechnet Backend Distanz + Walkingtime.
   Returns: Array of position objects.
   Throws on network error or non-ok response.
   ========================================================================== */
export async function apiGetPositions(userId, lat = null, lon = null) {
    return (await apiGetPositionsWithMeta(userId, lat, lon)).data;
}

/* ==========================================================================
   GET /api/positions – wie apiGetPositions, liefert zusätzlich das
   fromCache-Flag (X-LocateMe-Cache-Header vom Service Worker), damit die UI
   offline angezeigte, gecachte History kennzeichnen kann.
   Returns: { data, fromCache }.
   Throws on network error or non-ok response.
   ========================================================================== */
export async function apiGetPositionsWithMeta(userId, lat = null, lon = null) {
    let url = `${API_BASE_URL}${API_PATH}/positions?userId=${encodeURIComponent(userId)}`;
    if (lat !== null && lon !== null) {
        url += `&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
    }

    const response = await authorizedFetch(url);
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok) throw new Error(t('errors.fetchHistory'));
    const data = await response.json();
    return { data, fromCache: response.headers.get('X-LocateMe-Cache') === '1' };
}

/* ==========================================================================
   GET /api/positions/current
   Liefert Preview-Daten inkl. Wetter für die aktuelle GPS-Position.
   Returns: position object mit weather-Feldern.
   Throws on network error or non-ok response.
   ========================================================================== */
export async function apiGetCurrentPosition(userId, lat, lon) {
    const url = `${API_BASE_URL}${API_PATH}/positions/current` +
        `?userId=${encodeURIComponent(userId)}&lat=${lat}&lon=${lon}`;

    const response = await authorizedFetch(url);
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok) throw new Error(`Server returned status ${response.status}`);
    return response.json();
}

/* ==========================================================================
   GET /api/places (AroundMe)
   Liefert die nächsten POIs um die GPS-Position (distanzsortiert, aufsteigend).
   Returns: Array of place objects, jeweils mit distance (Meter).
   Throws on network error or non-ok response.
   ========================================================================== */
export async function apiGetPlaces(userId, lat, lon) {
    const url = `${API_BASE_URL}${API_PATH}/places` +
        `?userId=${encodeURIComponent(userId)}&lat=${lat}&lon=${lon}`;

    const response = await authorizedFetch(url, {
        headers: { 'Accept-Language': getLanguage() }
    });
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok) throw new Error(`Server returned status ${response.status}`);
    return response.json();
}

/* ==========================================================================
   GET /api/places/cities (World map)
   Anonymous, city-level aggregate of the places cache: where locate.me has
   been used, with rounded coordinates and no user data. Requires a login
   token; authorizedFetch drops the session and emits
   "locateme:session-expired" on a 401.
   Returns: Array of { city, country?, latitude, longitude }.
   Throws on network error or non-ok response.
   ========================================================================== */
export async function apiGetWorldCities() {
    const response = await authorizedFetch(`${API_BASE_URL}${API_PATH}/places/cities`);
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok) {
        const error = new Error(`Server returned status ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return response.json();
}

/* ==========================================================================
   POST /api/shares – create (or re-use) a short share link for a place or a
   collection. A place share stores a frozen snapshot; a collection share is a
   live reference to sourceId (rendered live by the public page). The API answers
   with { token, url }, so the message carries a short, opaque link instead of
   the data itself.
   ========================================================================== */
export async function apiCreateShare(userId, share) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/shares?userId=${encodeURIComponent(userId)}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(share)
        }
    );
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok) {
        const error = new Error(`Server returned status ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return response.json();
}

/* ==========================================================================
   DELETE /api/shares/{token} – revoke a share link (owner only).
   ========================================================================== */
export async function apiDeleteShare(userId, token) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/shares/${encodeURIComponent(token)}?userId=${encodeURIComponent(userId)}`,
        { method: 'DELETE' }
    );
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok && response.status !== 404) {
        throw new Error(`Server returned status ${response.status}`);
    }
}

/* ==========================================================================
   POST /api/positions/{id}/photo
   Uploads (or replaces) the compressed photo. The body is the JPEG blob itself
   (no multipart), so the size limit is checked on the raw bytes by the server.
   ========================================================================== */
export async function apiUploadPhoto(userId, id, blob) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/positions/${id}/photo?userId=${encodeURIComponent(userId)}`,
        {
            method: 'POST',
            headers: { 'Content-Type': blob.type || 'image/jpeg' },
            body: blob
        }
    );
    if (response.status === 429) throw tooManyRequestsError(response);
    if (response.status === 413) {
        const error = new Error(t('errors.photoTooLarge'));
        error.status = 413;
        throw error;
    }
    if (!response.ok) {
        const error = new Error(`Server returned status ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return response.json();
}

/* ==========================================================================
   DELETE /api/positions/{id}/photo – removes the photo, keeps the position.
   ========================================================================== */
export async function apiDeletePhoto(userId, id) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/positions/${id}/photo?userId=${encodeURIComponent(userId)}`,
        { method: 'DELETE' }
    );
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok && response.status !== 404) {
        const error = new Error(`Server returned status ${response.status}`);
        error.status = response.status;
        throw error;
    }
}

/* ==========================================================================
   GET /api/positions/{id}/photo – returns the image as a Blob.
   The <img> tag cannot send the Authorization header, so the caller turns the
   blob into an object URL (and revokes it when the card goes away).
   ========================================================================== */
export async function apiFetchPhoto(userId, id, { thumb = false } = {}) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/positions/${id}/photo?thumb=${thumb ? 'true' : 'false'}&userId=${encodeURIComponent(userId)}`
    );
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok) {
        const error = new Error(`Server returned status ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return response.blob();
}

/* ==========================================================================
   Collections API (owner-only): named groups of saved positions.
   ========================================================================== */
async function collectionJson(response) {
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok) {
        const error = new Error(`Server returned status ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return response.json();
}

export async function apiGetCollections(userId) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/collections?userId=${encodeURIComponent(userId)}`
    );
    return collectionJson(response);
}

export async function apiGetCollection(userId, id) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/collections/${encodeURIComponent(id)}?userId=${encodeURIComponent(userId)}`
    );
    return collectionJson(response);
}

export async function apiCreateCollection(userId, name) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/collections?userId=${encodeURIComponent(userId)}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        }
    );
    return collectionJson(response);
}

export async function apiRenameCollection(userId, id, name) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/collections/${encodeURIComponent(id)}?userId=${encodeURIComponent(userId)}`,
        {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        }
    );
    return collectionJson(response);
}

export async function apiDeleteCollection(userId, id) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/collections/${encodeURIComponent(id)}?userId=${encodeURIComponent(userId)}`,
        { method: 'DELETE' }
    );
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok && response.status !== 404) {
        const error = new Error(`Server returned status ${response.status}`);
        error.status = response.status;
        throw error;
    }
}

export async function apiAddCollectionPositions(userId, id, positionIds) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/collections/${encodeURIComponent(id)}/positions?userId=${encodeURIComponent(userId)}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ positionIds })
        }
    );
    return collectionJson(response);
}

export async function apiRemoveCollectionPosition(userId, id, positionId) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/collections/${encodeURIComponent(id)}/positions/${encodeURIComponent(positionId)}?userId=${encodeURIComponent(userId)}`,
        { method: 'DELETE' }
    );
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok && response.status !== 404) {
        const error = new Error(`Server returned status ${response.status}`);
        error.status = response.status;
        throw error;
    }
}

/* ==========================================================================
   POST /api/positions
   Speichert eine neue Position.
   Returns: gespeichertes position object inkl. Wetter-Daten vom Backend.
   Throws on network error or non-ok response.
   ========================================================================== */
export async function apiPostPosition(userId, payload) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/positions?userId=${encodeURIComponent(userId)}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }
    );
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok) throw new Error(`Server returned status ${response.status}`);
    return response.json();
}

/* ==========================================================================
   DELETE /api/positions/{id}
   Throws on network error or non-ok response.
   ========================================================================== */
export async function apiDeletePosition(userId, id) {
    const response = await authorizedFetch(
        `${API_BASE_URL}${API_PATH}/positions/${id}?userId=${encodeURIComponent(userId)}`,
        { method: 'DELETE' }
    );
    if (response.status === 429) throw tooManyRequestsError(response);
    if (!response.ok) throw new Error(t('errors.removeRecord'));
}
