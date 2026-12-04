/* ==========================================================================
   locate.me – World map (History > World)
   Anonymous pins of all cities where locate.me has been used, derived from the
   backend places cache. The view is only reachable while the backend feature
   flag (world.map.enabled -> /system/info features.worldMap) is on and only
   shows data to a logged-in account: the demo user and unmigrated legacy ids
   get a login prompt instead. No personal positions, timestamps or counts are
   displayed – just "city, country".
   ========================================================================== */
import { apiGetWorldCities } from '../api.js';
import { isAuthenticated } from '../auth.js';
import { escapeHtml } from '../utils.js';
import { t } from '../i18n.js';
import {
    getWorldMap, setWorldMap,
    getWorldMapData, setWorldMapData,
    isWorldFeatureEnabled, setWorldFeatureEnabled
} from '../state.js';

const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const FEATURE_CACHE_KEY = 'locate-me.worldMap';
const VIEW_ID = 'world-view';
const MAP_ID = 'world-map';
const STATE_ID = 'world-state';
const BUTTON_ID = 'toggle-world-btn';

let onLogin = null;
let loading = false;
let currentState = null;
let fetchGeneration = 0;

/* ==========================================================================
   Public: bootstrap the feature flag, the identity listeners and the state
   panel's buttons. Must run after the auth page exists (onLogin opens it).
   ========================================================================== */
export function initWorldMap(dependencies = {}) {
    onLogin = typeof dependencies.onLogin === 'function' ? dependencies.onLogin : null;

    // Apply the last known flag synchronously so the tab does not flicker on a
    // cold/offline start; the backend response corrects it below.
    setFeatureEnabled(readCachedFeatureFlag());

    const stateEl = document.getElementById(STATE_ID);
    if (stateEl) stateEl.addEventListener('click', onStateClick);

    window.addEventListener('locateme:backend-info', (event) => {
        const features = event.detail && event.detail.features;
        if (!features || typeof features.worldMap !== 'boolean') return;
        setFeatureEnabled(features.worldMap);
    });

    // A login, a logout or a switch to the demo invalidates the aggregate: it
    // was only visible to the previous account. Re-render the current view.
    window.addEventListener('locateme:identity-changed', resetForIdentity);
    window.addEventListener('locateme:session-expired', resetForIdentity);

    // The state panel and the popups are built with t(): rebuild the visible
    // panel so it follows a language switch in place.
    window.addEventListener('i18n:languagechanged', () => {
        if (currentState) showState(currentState);
    });
}

/* ==========================================================================
   Public: called by map.js whenever the World view becomes visible.
   ========================================================================== */
export function showWorldMap() {
    if (!isWorldFeatureEnabled()) return;

    // Leaflet may be missing on a page loaded offline before the first online
    // visit. The API is useless without a map, so show the error state.
    if (typeof L === 'undefined') {
        showState('error');
        return;
    }

    if (!isAuthenticated()) {
        clearCityMarkers();
        showState('login');
        return;
    }

    if (getWorldMapData() === null) {
        loadCities();
        return;
    }

    initOrRefreshMap();
    renderCities();
    showState(getWorldMapData().length === 0 ? 'empty' : null);
}

/* ==========================================================================
   Feature flag -> state + button visibility (and a fallback when it turns off
   while the World view is open; map.js owns the actual view switch).
   ========================================================================== */
function setFeatureEnabled(enabled) {
    setWorldFeatureEnabled(enabled);
    try {
        localStorage.setItem(FEATURE_CACHE_KEY, enabled ? '1' : '0');
    } catch (e) {
        /* private mode / quota – the in-memory flag still works */
    }

    const button = document.getElementById(BUTTON_ID);
    if (button) button.classList.toggle('hidden', !enabled);

    if (!enabled && isViewVisible()) {
        window.dispatchEvent(new Event('locateme:world-disabled'));
    }
}

function readCachedFeatureFlag() {
    try {
        return localStorage.getItem(FEATURE_CACHE_KEY) === '1';
    } catch (e) {
        return false;
    }
}

/* ==========================================================================
   Fetch + render
   ========================================================================== */
function loadCities() {
    if (loading) return;
    loading = true;
    // A response only lands when it belongs to the current request: an identity
    // change or a retry invalidates an older in-flight call.
    const generation = ++fetchGeneration;
    showState('loading');
    initOrRefreshMap();

    apiGetWorldCities()
        .then((cities) => {
            if (generation !== fetchGeneration) return;
            setWorldMapData(Array.isArray(cities) ? cities : []);
            renderCities();
            showState(getWorldMapData().length === 0 ? 'empty' : null);
        })
        .catch(() => {
            if (generation !== fetchGeneration) return;
            // A 401 already cleared the session and fired session-expired; show
            // the login prompt instead of an error in that case.
            showState(isAuthenticated() ? 'error' : 'login');
        })
        .finally(() => {
            if (generation === fetchGeneration) loading = false;
        });
}

function initOrRefreshMap() {
    const mapEl = document.getElementById(MAP_ID);
    if (!mapEl) return;

    // Leaflet (global L) may be missing on pages loaded while offline before the
    // first online visit. Degrade gracefully instead of crashing.
    if (typeof L === 'undefined') {
        console.warn('Leaflet not loaded – world map unavailable.');
        showState('error');
        return;
    }

    if (!getWorldMap()) {
        const map = L.map(MAP_ID, { zoomControl: true, minZoom: 2, worldCopyJump: true });
        L.tileLayer(OSM_TILE_URL, { attribution: OSM_ATTRIBUTION, maxZoom: 19 }).addTo(map);
        map.setView([20, 0], 2);
        setWorldMap(map);
    }

    // invalidateSize fixes rendering in previously hidden containers.
    setTimeout(() => {
        const map = getWorldMap();
        if (map) map.invalidateSize();
    }, 50);
}

function renderCities() {
    const map = getWorldMap();
    if (!map || typeof L === 'undefined') return;

    clearCityMarkers();

    const cities = getWorldMapData() || [];
    const bounds = [];

    cities.forEach(city => {
        const lat = Number(city && city.latitude);
        const lon = Number(city && city.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

        // City/country come from the Geoapify cache (third-party text): escape
        // them at the sink like every other address/place label in the app.
        const label = [city.city, city.country]
            .filter(value => value !== null && value !== undefined && value !== '')
            .map(escapeHtml)
            .join(', ');

        const marker = L.marker([lat, lon], { icon: cityIcon() }).addTo(map);
        marker.bindPopup(
            `<div class="map-popup"><span class="map-popup-address">${label}</span></div>`,
            { maxWidth: 220 }
        );
        bounds.push([lat, lon]);
    });

    if (bounds.length === 1) {
        map.setView(bounds[0], 9);
    } else if (bounds.length > 1) {
        map.fitBounds(bounds, { padding: [24, 24], maxZoom: 6 });
    } else {
        map.setView([20, 0], 2);
    }
}

function cityIcon() {
    return L.divIcon({
        className: 'world-pin-wrapper',
        html: '<div class="world-pin"></div>',
        iconSize: [14, 14],
        iconAnchor: [7, 7]
    });
}

function clearCityMarkers() {
    const map = getWorldMap();
    if (!map || typeof L === 'undefined') return;
    map.eachLayer(layer => {
        if (layer instanceof L.Marker) map.removeLayer(layer);
    });
}

/* ==========================================================================
   State panel (loading / empty / error / login) over the map
   ========================================================================== */
function showState(kind) {
    const stateEl = document.getElementById(STATE_ID);
    if (!stateEl) return;

    currentState = kind || null;

    if (!kind) {
        stateEl.classList.add('hidden');
        stateEl.innerHTML = '';
        stateEl.dataset.state = '';
        return;
    }

    stateEl.dataset.state = kind;
    stateEl.classList.remove('hidden');
    stateEl.innerHTML = stateHtml(kind);
}

function stateHtml(kind) {
    const message = {
        loading: t('world.loading'),
        empty: t('world.empty'),
        error: t('world.error'),
        login: t('world.loginRequired')
    }[kind] || '';

    let action = '';
    if (kind === 'error') {
        action = `<button type="button" class="world-state-btn" data-world-action="retry">${escapeHtml(t('world.retry'))}</button>`;
    } else if (kind === 'login') {
        action = `<button type="button" class="world-state-btn" data-world-action="login">${escapeHtml(t('world.loginAction'))}</button>`;
    }

    return `<span class="world-state-text">${escapeHtml(message)}</span>${action}`;
}

function onStateClick(event) {
    const actionEl = event.target.closest('[data-world-action]');
    if (!actionEl) return;

    if (actionEl.dataset.worldAction === 'login') {
        if (onLogin) onLogin();
    } else if (actionEl.dataset.worldAction === 'retry') {
        setWorldMapData(null);
        loadCities();
    }
}

/* ==========================================================================
   Identity changes: drop the previous account's aggregate and re-render the
   visible view (login prompt or a fresh fetch).
   ========================================================================== */
function resetForIdentity() {
    fetchGeneration++;   // invalidate a response of the previous identity
    loading = false;
    setWorldMapData(null);
    if (isViewVisible()) showWorldMap();
}

function isViewVisible() {
    const viewEl = document.getElementById(VIEW_ID);
    return !!viewEl && !viewEl.classList.contains('hidden');
}
