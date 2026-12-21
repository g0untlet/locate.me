/* ==========================================================================
   locate.me – World page (opened from Settings)
   Anonymous pins of all cities where locate.me has been used, derived from the
   backend places cache. The page is only reachable while the backend feature
   flag (world.map.enabled -> /system/info features.worldMap) is on and shows
   its entry in Settings while enabled; it only shows data to a logged-in
   account: the demo user and unmigrated legacy ids get a login prompt instead.
   No personal positions, timestamps or counts are displayed – just "city,
   country".

   Country chips below the map let the user drill into one country: they filter
   the pins to that country and fit its bounds. Countries are grouped by the
   Geoapify ISO country code (localized for display), not by the cached country
   name, so "Germany" and "Deutschland" stay one country.
   ========================================================================== */
import { apiGetWorldCities } from '../api.js';
import { isAuthenticated } from '../auth.js';
import { escapeHtml } from '../utils.js';
import { t, getLocaleTag } from '../i18n.js';
import {
    getWorldMap, setWorldMap,
    getWorldMapData, setWorldMapData,
    isWorldFeatureEnabled, setWorldFeatureEnabled
} from '../state.js';

const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
// With noWrap the world is shown once; bounding the layer prevents Leaflet from
// requesting the invalid x=-1/x=1 tiles that the OSM server rejects with 400.
const OSM_WORLD_BOUNDS = [[-85.0511, -180], [85.0511, 180]];

const FEATURE_CACHE_KEY = 'locate-me.worldMap';
const PAGE_ID = 'page-world';
const MAP_ID = 'world-map';
const STATE_ID = 'world-state';
const COUNTRIES_ID = 'world-countries';
const SETTINGS_GROUP_ID = 'settings-world-group';

const ALL_COUNTRIES = 'all';
const UNKNOWN_COUNTRY = 'unknown';

let onLogin = null;
let loading = false;
let currentState = null;
let fetchGeneration = 0;
let selectedCountryKey = null;
let countryGroups = [];
let regionNames = null;
let regionNamesTag = null;

/* ==========================================================================
   Public: bootstrap the feature flag, the identity listeners and the state
   panel's buttons. Must run after the auth page exists (onLogin opens it).
   ========================================================================== */
export function initWorldMap(dependencies = {}) {
    onLogin = typeof dependencies.onLogin === 'function' ? dependencies.onLogin : null;

    // Apply the last known flag synchronously so the Settings entry does not
    // flicker on a cold/offline start; the backend response corrects it below.
    setFeatureEnabled(readCachedFeatureFlag());

    const stateEl = document.getElementById(STATE_ID);
    if (stateEl) stateEl.addEventListener('click', onStateClick);

    const countriesEl = document.getElementById(COUNTRIES_ID);
    if (countriesEl) countriesEl.addEventListener('click', onCountriesClick);

    window.addEventListener('locateme:backend-info', (event) => {
        const features = event.detail && event.detail.features;
        if (!features || typeof features.worldMap !== 'boolean') return;
        setFeatureEnabled(features.worldMap);
    });

    // A login, a logout or a switch to the demo invalidates the aggregate: it
    // was only visible to the previous account. Re-render the current view.
    window.addEventListener('locateme:identity-changed', resetForIdentity);
    window.addEventListener('locateme:session-expired', resetForIdentity);

    // The state panel, the chips and the popups are built with t(): rebuild the
    // visible text so it follows a language switch in place.
    window.addEventListener('i18n:languagechanged', () => {
        regionNames = null;
        regionNamesTag = null;
        if (getWorldMapData() !== null) {
            buildCountryGroups();
            ensureSelectionValid();
            renderCountryChips();
        }
        if (currentState) showState(currentState);
    });
}

/* ==========================================================================
   Public: called by app.js when the World page is shown.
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

    ensureSelectionValid();
    initOrRefreshMap();
    renderCountryChips();
    renderCities();
    showState(getWorldMapData().length === 0 ? 'empty' : null);
}

/* ==========================================================================
   Feature flag -> state + Settings entry visibility (and a fallback when it
   turns off while the World page is open; app.js owns the navigation).
   ========================================================================== */
function setFeatureEnabled(enabled) {
    setWorldFeatureEnabled(enabled);
    try {
        localStorage.setItem(FEATURE_CACHE_KEY, enabled ? '1' : '0');
    } catch (e) {
        /* private mode / quota – the in-memory flag still works */
    }

    const settingsGroup = document.getElementById(SETTINGS_GROUP_ID);
    if (settingsGroup) settingsGroup.classList.toggle('hidden', !enabled);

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
            selectedCountryKey = null;
            buildCountryGroups();
            renderCountryChips();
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
        // minZoom 0 is required: at zoom 2 a phone shows only ~137° of longitude,
        // so an intercontinental set of pins could never be fitted. noWrap keeps
        // a single world instead of repeating continents at that zoom.
        const map = L.map(MAP_ID, { zoomControl: true, minZoom: 0 });
        L.tileLayer(OSM_TILE_URL, {
            attribution: OSM_ATTRIBUTION,
            maxZoom: 19,
            noWrap: true,
            bounds: OSM_WORLD_BOUNDS
        }).addTo(map);
        map.setView([20, 0], 2);
        setWorldMap(map);
    }

    // Fit bounds only works with the current container size: refresh it now and
    // again after the CSS/layout has settled.
    getWorldMap().invalidateSize();
    setTimeout(() => {
        const map = getWorldMap();
        if (map) map.invalidateSize();
    }, 50);
}

function renderCities() {
    const map = getWorldMap();
    if (!map || typeof L === 'undefined') return;

    clearCityMarkers();

    const cities = citiesForSelection();
    const bounds = [];

    cities.forEach(city => {
        const lat = Number(city && city.latitude);
        const lon = Number(city && city.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

        // City/country come from the Geoapify cache (third-party text): escape
        // them at the sink like every other address/place label in the app.
        const label = [city.city, cityCountryLabel(city)]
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

    fitCities(bounds);
}

function fitCities(bounds) {
    const map = getWorldMap();
    if (!map) return;

    if (bounds.length === 0) {
        map.setView([20, 0], 2);
        return;
    }

    map.fitBounds(bounds, {
        padding: [24, 24],
        // One point zooms to maxZoom; a country stays readable, "All" keeps the
        // neighbourhood of a few cities from filling the whole viewport.
        maxZoom: selectedCountryKey ? 8 : 6
    });
}

function citiesForSelection() {
    const all = getWorldMapData() || [];
    if (!selectedCountryKey) return all;
    const group = countryGroups.find(entry => entry.key === selectedCountryKey);
    return group ? group.cities : all;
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
   Country chips + localized country labels
   ========================================================================== */
function buildCountryGroups() {
    const groups = new Map();
    (getWorldMapData() || []).forEach(city => {
        const code = String((city && city.countryCode) || '').trim().toUpperCase();
        const name = String((city && city.country) || '').trim();
        const key = code ? `code:${code}` : (name ? `name:${name}` : UNKNOWN_COUNTRY);

        let group = groups.get(key);
        if (!group) {
            group = { key, code, name, cities: [] };
            groups.set(key, group);
        }
        group.cities.push(city);
        if (!group.name && name) group.name = name;
    });

    countryGroups = [...groups.values()].sort((a, b) => {
        if (a.key === UNKNOWN_COUNTRY) return 1;
        if (b.key === UNKNOWN_COUNTRY) return -1;
        return countryLabel(a).localeCompare(countryLabel(b), getLocaleTag());
    });
}

function ensureSelectionValid() {
    if (selectedCountryKey && !countryGroups.some(group => group.key === selectedCountryKey)) {
        selectedCountryKey = null;
    }
}

function renderCountryChips() {
    const container = document.getElementById(COUNTRIES_ID);
    if (!container) return;

    container.innerHTML = '';
    if (countryGroups.length === 0) {
        container.classList.add('hidden');
        return;
    }

    container.classList.remove('hidden');
    container.appendChild(countryChip(ALL_COUNTRIES, t('world.all')));
    countryGroups.forEach(group => container.appendChild(countryChip(group.key, countryLabel(group))));
}

function countryChip(key, label) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'world-country-chip';
    chip.dataset.countryKey = key;
    // Labels come from the cache/Intl: textContent keeps them inert.
    chip.textContent = label;
    chip.setAttribute('aria-pressed', String(isCountrySelected(key)));
    if (isCountrySelected(key)) chip.classList.add('world-country-chip--active');
    return chip;
}

function isCountrySelected(key) {
    return key === ALL_COUNTRIES ? selectedCountryKey === null : selectedCountryKey === key;
}

function onCountriesClick(event) {
    const chip = event.target.closest('[data-country-key]');
    if (!chip) return;
    selectCountry(chip.dataset.countryKey);
}

function selectCountry(key) {
    selectedCountryKey = key === ALL_COUNTRIES ? null : key;
    renderCountryChips();

    const active = document.querySelector(`#${COUNTRIES_ID} .world-country-chip--active`);
    if (active) {
        active.scrollIntoView({ inline: 'center', block: 'nearest' });
        // The chips are re-rendered, so the clicked button is gone; move focus
        // to the new active chip for keyboard/screen-reader users.
        active.focus({ preventScroll: true });
    }

    renderCities();
}

function countryLabel(group) {
    const localized = regionName(group.code);
    return localized || group.name || t('world.unknownCountry');
}

function cityCountryLabel(city) {
    const localized = regionName(city && city.countryCode);
    return localized || (city && city.country) || '';
}

function regionName(code) {
    if (!code) return null;

    const tag = getLocaleTag();
    if (!regionNames || regionNamesTag !== tag) {
        try {
            regionNames = new Intl.DisplayNames([tag], { type: 'region' });
            regionNamesTag = tag;
        } catch (e) {
            regionNames = null;
            regionNamesTag = tag;
        }
    }
    if (!regionNames) return null;

    try {
        const label = regionNames.of(String(code).toUpperCase());
        // Some engines return the code itself for an unknown region.
        return label && label !== String(code).toUpperCase() ? label : null;
    } catch (e) {
        return null;
    }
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
    selectedCountryKey = null;
    countryGroups = [];
    renderCountryChips();
    setWorldMapData(null);
    if (isViewVisible()) showWorldMap();
}

function isViewVisible() {
    const pageEl = document.getElementById(PAGE_ID);
    return !!pageEl && !pageEl.classList.contains('hidden');
}
