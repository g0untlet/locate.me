import {
    getHistoryMap, setHistoryMap,
    getHistoryMapData,
    getHistoryOrigin,
    getHistoryFilter,
    setCurrentHistoryView,
    getLocateMap, setLocateMap,
    getLocateMarker, setLocateMarker,
    getLocateSavedMap, setLocateSavedMap,
    getLocateSavedMarker, setLocateSavedMarker
} from '../state.js';
import { formatShortAddress, formatRelativeDate, describeMoment, posMatchesFilter, shareLocation, showCopied, escapeHtml } from '../utils.js';
import { apiCreateShare } from '../api.js';
import { showToast } from './toast.js';
import { t } from '../i18n.js';

const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/* ==========================================================================
   History View: List <-> Map Toggle
   ========================================================================== */
export function setHistoryView(view) {
    if (view !== 'map') view = 'list';
    setCurrentHistoryView(view);
    const listEl  = document.getElementById('history-list');
    const mapEl   = document.getElementById('history-map');
    const listBtn = document.getElementById('toggle-list-btn');
    const mapBtn  = document.getElementById('toggle-map-btn');
    if (!listEl || !mapEl || !listBtn || !mapBtn) return;

    listEl.classList.toggle('hidden', view !== 'list');
    mapEl.classList.toggle('hidden', view !== 'map');
    listBtn.classList.toggle('view-toggle-btn--active', view === 'list');
    mapBtn.classList.toggle('view-toggle-btn--active', view === 'map');

    if (view === 'map') {
        initOrRefreshMap();
    }
}

/* ==========================================================================
   History Map: Lazy Init + invalidateSize
   ========================================================================== */
function initOrRefreshMap() {
    const mapEl = document.getElementById('history-map');
    if (!mapEl) return;

    // Leaflet (global L) may be missing on pages loaded while offline before the
    // first online visit. Degrade gracefully instead of crashing.
    if (typeof L === 'undefined') {
        console.warn('Leaflet not loaded – history map unavailable.');
        return;
    }

    if (!getHistoryMap()) {
        const map = L.map('history-map', { zoomControl: true });
        L.tileLayer(OSM_TILE_URL, { attribution: OSM_ATTRIBUTION, maxZoom: 19 }).addTo(map);
        setHistoryMap(map);
    }

    // invalidateSize fixes rendering in previously hidden containers
    setTimeout(() => {
        getHistoryMap().invalidateSize();
        renderMapMarkers();
    }, 50);
}

/* ==========================================================================
   History Map: Marker Rendering
   Nummerierte divIcon-Marker über dem vollen Datensatz. Der aktive Filter
   (Tag + Text, identisch zur List-View über posMatchesFilter + State) blendet
   nicht passende Pins aus; die Nummer entspricht weiterhin der Position im
   vollen Array (+1) und damit der Nummerierung in der List-View.
   ========================================================================== */
let currentLocationMarker = null;

function currentLocationIcon() {
    return L.divIcon({
        className: 'history-current-pin-wrapper',
        html: '<div class="history-current-pin" aria-hidden="true"></div>',
        iconSize: [24, 24],
        iconAnchor: [12, 12]
    });
}

function addCurrentLocationMarker(map) {
    const origin = getHistoryOrigin();
    if (!origin) return null;
    const lat = Number(origin.latitude);
    const lon = Number(origin.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const marker = L.marker([lat, lon], {
        icon: currentLocationIcon(),
        zIndexOffset: 500,
        keyboard: true
    }).addTo(map);
    marker.bindPopup(
        `<div class="map-popup"><span class="map-popup-address">${escapeHtml(t('history.currentLocation'))}</span></div>`,
        { maxWidth: 200, closeButton: false }
    );
    return marker;
}

/* Update only the current-location dot during live GPS movement without
   rebuilding the numbered saved pins. */
export function refreshHistoryCurrentLocation() {
    const map = getHistoryMap();
    if (!map) return;
    if (typeof L === 'undefined') return;
    if (currentLocationMarker) {
        map.removeLayer(currentLocationMarker);
        currentLocationMarker = null;
    }
    currentLocationMarker = addCurrentLocationMarker(map);
}

export function renderMapMarkers() {
    const map = getHistoryMap();
    if (!map) return;
    if (typeof L === 'undefined') return;

    // Clear existing markers
    map.eachLayer(layer => {
        if (layer instanceof L.Marker) map.removeLayer(layer);
    });
    currentLocationMarker = null;

    const data = getHistoryMapData();
    const filter = getHistoryFilter();
    const bounds = [];

    (data || []).forEach((pos, index) => {
        if (!posMatchesFilter(pos, filter)) return;
        if (!pos.latitude || !pos.longitude) return;

        const lat = parseFloat(pos.latitude);
        const lon = parseFloat(pos.longitude);
        if (isNaN(lat) || isNaN(lon)) return;

        const shortAddr    = formatShortAddress(pos);
        const dateFormatted = formatRelativeDate(pos.timestamp, pos.savedLocalTime);
        // Addresses come from OSM/Geoapify and are rendered as HTML (popup,
        // data attribute); escape them at the sink like the history card does.
        const escapedAddr  = escapeHtml(shortAddr);
        // The moment is never displayed in the popup (the bubble is too small);
        // it only travels along so the share text matches the list's.
        const escapedMoment = escapeHtml(describeMoment(pos));

        const numberedIcon = L.divIcon({
            className: 'history-pin-wrapper',
            html: `<div class="history-pin">${index + 1}</div>`,
            iconSize: [26, 26],
            iconAnchor: [13, 13]
        });

        const marker = L.marker([lat, lon], { icon: numberedIcon }).addTo(map);
        marker.bindPopup(
            `<div class="map-popup">` +
            `<span class="map-popup-index">#${index + 1}</span>` +
            `<span class="map-popup-address">${escapedAddr}</span>` +
            `<span class="map-popup-date">${dateFormatted}</span>` +
            `<button class="map-popup-share" data-lat="${lat}" data-lon="${lon}" data-address="${escapedAddr}" data-moment="${escapedMoment}" data-id="${pos.id}" data-user-id="${escapeHtml(pos.userId || '')}">` +
            `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">` +
            `<circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle>` +
            `<line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>` +
            `${t('history.share')}</button>` +
            `</div>`,
            { maxWidth: 220 }
        );
        bounds.push([lat, lon]);
    });

    const origin = getHistoryOrigin();
    if (origin) {
        const originLat = Number(origin.latitude);
        const originLon = Number(origin.longitude);
        if (Number.isFinite(originLat) && Number.isFinite(originLon)) {
            currentLocationMarker = addCurrentLocationMarker(map);
        }
    }

    const allBounds = [...bounds];
    if (origin) {
        const originLat = Number(origin.latitude);
        const originLon = Number(origin.longitude);
        if (Number.isFinite(originLat) && Number.isFinite(originLon)) {
            allBounds.push([originLat, originLon]);
        }
    }

    if (allBounds.length === 1) {
        map.setView(allBounds[0], 15);
    } else if (allBounds.length > 1) {
        map.fitBounds(allBounds, { padding: [24, 24] });
    }
}

/* ==========================================================================
   Locate Map: Einzelner Marker nach GPS-Fix
   ========================================================================== */
function renderLocateMap(containerId, getMap, setMap, getMarker, setMarker, lat, lon) {
    const mapEl = document.getElementById(containerId);
    if (!mapEl) return;

    // Leaflet may be missing on pages loaded while offline before the first
    // online visit. The fetch result still renders; only the map is skipped.
    if (typeof L === 'undefined') {
        console.warn('Leaflet not loaded – locate map unavailable.');
        return;
    }

    if (!getMap()) {
        const map = L.map(containerId, { zoomControl: false });
        L.tileLayer(OSM_TILE_URL, { attribution: OSM_ATTRIBUTION, maxZoom: 19 }).addTo(map);
        setMap(map);
    }

    // Update or create marker
    if (getMarker()) {
        getMarker().setLatLng([lat, lon]);
    } else {
        setMarker(L.marker([lat, lon]).addTo(getMap()));
    }

    // Delay to let the container finish its CSS transition before sizing
    setTimeout(() => {
        getMap().invalidateSize();
        getMap().setView([lat, lon], 15);
    }, 50);
}

export function showLocateMap(lat, lon) {
    renderLocateMap('locate-map', getLocateMap, setLocateMap, getLocateMarker, setLocateMarker, lat, lon);
}

export function showLocateSavedMap(lat, lon) {
    renderLocateMap('locate-saved-map', getLocateSavedMap, setLocateSavedMap, getLocateSavedMarker, setLocateSavedMarker, lat, lon);
}

/* ==========================================================================
   Map Listener Init (Toggle-Buttons + Popup Share Delegation)
   Wird aus main.js via DOMContentLoaded aufgerufen.
   ========================================================================== */
export function initMapListeners() {
    const listBtn = document.getElementById('toggle-list-btn');
    const mapBtn  = document.getElementById('toggle-map-btn');
    if (listBtn) listBtn.addEventListener('click', () => setHistoryView('list'));
    if (mapBtn)  mapBtn.addEventListener('click',  () => setHistoryView('map'));

    // Event delegation für Share-Buttons in Leaflet-Popups.
    // Popup-DOM existiert erst nach Öffnen, daher Delegation vom stabilen Container.
    const historyMapEl = document.getElementById('history-map');
    if (historyMapEl) {
        historyMapEl.addEventListener('click', (e) => {
            const btn = e.target.closest('.map-popup-share');
            if (!btn) return;

            const lat      = btn.getAttribute('data-lat');
            const lon      = btn.getAttribute('data-lon');
            const address  = btn.getAttribute('data-address');
            const moment   = btn.getAttribute('data-moment');
            const userId   = btn.getAttribute('data-user-id');
            const positionId = btn.getAttribute('data-id');

            if (btn.dataset.busy) return;
            btn.dataset.busy = '1';
            apiCreateShare(userId, {
                kind: 'place',
                sourceId: positionId ? Number(positionId) : null,
                payload: {
                    title: address,
                    subtitle: moment || '',
                    lat: Number(lat),
                    lon: Number(lon)
                }
            })
                .then(share => shareLocation(address, share.url, moment))
                .then(copied => {
                    if (copied) showCopied(btn);
                })
                .catch(err => {
                    console.error('Share failed:', err);
                    showToast(t('errors.shareFailed'), 'offline');
                })
                .finally(() => {
                    delete btn.dataset.busy;
                });
        });
    }
}