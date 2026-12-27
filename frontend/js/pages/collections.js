import {
    apiGetCollections,
    apiGetCollection,
    apiCreateCollection,
    apiRenameCollection,
    apiDeleteCollection,
    apiAddCollectionPositions,
    apiRemoveCollectionPosition,
    apiCreateShare,
    apiDeleteShare,
    apiFetchPhoto,
    apiGetPositionsWithMeta
} from '../api.js';
import { t, getLocaleTag } from '../i18n.js';
import { updateCollectionsBadge, silentCollectionsBadgeSync } from '../ui/badge.js';
import { showToast } from '../ui/toast.js';
import { openPhotoViewer } from '../ui/photo.js';
import { openCollectionStoryCard } from '../ui/story-card.js';
import {
    escapeHtml,
    formatShortAddress,
    formatRelativeDate,
    describeMoment,
    getLocationIconSvg,
    getWeatherIconSvg,
    formatDistanceKm,
    formatElevation,
    distanceMeters,
    APPROX_DISTANCE_KM,
    shareLocation,
    showCopied
} from '../utils.js';

/* ==========================================================================
   Collections (R4a + R4b): owner-managed named groups of saved positions and
   their public read-only share links.

   Lives as its own bottom-navigation page. The module owns the list, the
   detail timeline (day sections, stats, Leaflet trace), the share
   preview/link/revoke dialog and the "Add to collection" / "Add places"
   dialogs. It fetches everything it needs from /api/collections and
   /api/shares instead of relying on the history list's state.
   ========================================================================== */

const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const FEATURE_CACHE_KEY = 'locate-me.collections';

let depsRef = null;
let loadSeq = 0;
let currentView = 'list';
let currentCollectionId = null;
let currentDetail = null;
let collectionMap = null;

let photoUrls = new Set();
let thumbObserver = null;

/* --------------------------------------------------------------------------
   Media helpers: every fetched photo becomes an object URL tracked here and
   revoked before the next render; thumbnails load lazily when supported.
   -------------------------------------------------------------------------- */
function trackPhotoUrl(url) {
    photoUrls.add(url);
    return url;
}

function resetMedia() {
    if (thumbObserver) {
        thumbObserver.disconnect();
        thumbObserver = null;
    }
    photoUrls.forEach(url => URL.revokeObjectURL(url));
    photoUrls.clear();
}

function destroyCollectionMap() {
    if (!collectionMap) return;
    try { collectionMap.remove(); } catch (e) { /* already detached */ }
    collectionMap = null;
}

function cleanupView() {
    destroyCollectionMap();
    resetMedia();
}

function loadPhotoInto(img, userId, positionId, { thumb = true } = {}) {
    if (!img) return Promise.resolve();
    return apiFetchPhoto(userId, positionId, { thumb })
        .then(blob => {
            img.src = trackPhotoUrl(URL.createObjectURL(blob));
        })
        .catch(err => {
            console.warn('Could not load collection photo:', err);
            const holder = img.closest('.collection-stop-thumb, .collection-card-cover-slot');
            if (holder) holder.classList.add('photo-missing');
        });
}

function ensureThumbObserver() {
    if (thumbObserver || typeof IntersectionObserver !== 'function') return thumbObserver;
    thumbObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            const img = entry.target;
            thumbObserver.unobserve(img);
            if (img._photoLoad) img._photoLoad();
        });
    }, { rootMargin: '120px' });
    return thumbObserver;
}

function observeThumbnail(img, userId, positionId) {
    if (!img) return;
    const load = () => { loadPhotoInto(img, userId, positionId, { thumb: true }); };
    const observer = ensureThumbObserver();
    if (!observer) {
        load();
        return;
    }
    img._photoLoad = load;
    observer.observe(img);
}

function openFullPhoto(btn, userId, positionId) {
    if (!btn || btn.dataset.loading) return;
    btn.dataset.loading = '1';
    apiFetchPhoto(userId, positionId)
        .then(blob => {
            const url = trackPhotoUrl(URL.createObjectURL(blob));
            openPhotoViewer(url, '');
        })
        .catch(err => {
            console.warn('Could not load full photo:', err);
            showToast(t('errors.photoFailed'), 'offline');
        })
        .finally(() => {
            delete btn.dataset.loading;
        });
}

/* --------------------------------------------------------------------------
   Formatting helpers
   -------------------------------------------------------------------------- */
function pad2(n) {
    return String(n).padStart(2, '0');
}

function stopDayKey(pos) {
    if (typeof pos.savedLocalTime === 'string') {
        const match = pos.savedLocalTime.match(/^(\d{4}-\d{2}-\d{2})/);
        if (match) return match[1];
    }
    const d = new Date(pos.timestamp);
    if (isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function stopTimeLabel(pos) {
    if (typeof pos.savedLocalTime === 'string') {
        const match = pos.savedLocalTime.match(/T(\d{2}:\d{2})/);
        if (match) return match[1];
    }
    const d = new Date(pos.timestamp);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString(getLocaleTag(), { hour: '2-digit', minute: '2-digit' });
}

function formatDayLabel(key) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || '');
    if (!match) return t('date.unknown');
    const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return d.toLocaleDateString(getLocaleTag(), {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    });
}

function formatDateInstant(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString(getLocaleTag(), { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatDateRange(startedAt, endedAt) {
    if (!startedAt) return '';
    const start = formatDateInstant(startedAt);
    if (!endedAt) return start;
    const end = formatDateInstant(endedAt);
    if (!end || end === start) return start;
    return `${start} – ${end}`;
}

/* Story Card location label: place name + city only (no street/country).
   Adopted places store "Name, street houseNumber" in osmName, so take the
   segment before the first comma; plain GPS saves fall back to the city. */
function storyPlaceLabel(pos) {
    const rawName = String((pos && pos.osmName) || '').trim();
    const name = rawName ? rawName.split(',')[0].trim() : '';
    const city = String((pos && pos.city) || '').trim();
    if (name && city) return `${name}, ${city}`;
    if (name) return name;
    if (city) return city;
    return t('common.unknownLocation');
}

function sortedPositions(positions) {
    return [...(positions || [])].sort((a, b) => {
        const ta = Date.parse(a.timestamp);
        const tb = Date.parse(b.timestamp);
        const va = isNaN(ta) ? Number.MAX_SAFE_INTEGER : ta;
        const vb = isNaN(tb) ? Number.MAX_SAFE_INTEGER : tb;
        if (va !== vb) return va - vb;
        return Number(a.id || 0) - Number(b.id || 0);
    });
}

function distanceBetweenPositions(fromPos, toPos) {
    const values = [fromPos && fromPos.latitude, fromPos && fromPos.longitude,
        toPos && toPos.latitude, toPos && toPos.longitude]
        .map(value => (value === null || value === undefined || value === '') ? NaN : Number(value));
    if (!values.every(Number.isFinite)) return NaN;
    return distanceMeters(values[0], values[1], values[2], values[3]);
}

/* Format a single leg's straight-line distance in meters with proper rounding:
   below 1 km → whole meters (1000 m promotes to 1.0 km), 1–300 km → one
   decimal (299.96 promotes to ~300 km), from 300 km → rounded with a tilde. */
function formatLegDistance(meters) {
    if (!Number.isFinite(meters) || meters < 0) return '';
    const roundedMeters = Math.round(meters);
    if (roundedMeters < 1000) return `${roundedMeters} m`;
    const km = meters / 1000;
    const oneDecimal = Math.round(km * 10) / 10;
    if (oneDecimal < APPROX_DISTANCE_KM) return `${oneDecimal.toFixed(1)} km`;
    return `~${Math.round(km)} km`;
}

function computeStats(positions) {
    const dayKeys = new Set();
    const cities = new Set();
    const countries = new Set();
    let maxElevation = null;
    let totalMeters = 0;
    let previous = null;

    positions.forEach(pos => {
        const day = stopDayKey(pos);
        if (day) dayKeys.add(day);
        const city = String(pos.city || '').trim().toLowerCase();
        if (city) cities.add(city);
        const country = String(pos.country || '').trim().toLowerCase();
        if (country) countries.add(country);
        const elevation = parseFloat(pos.elevation);
        if (!isNaN(elevation)) {
            maxElevation = maxElevation === null ? elevation : Math.max(maxElevation, elevation);
        }
        if (previous) {
            const distance = distanceBetweenPositions(previous, pos);
            if (!isNaN(distance)) totalMeters += distance;
        }
        previous = pos;
    });

    return {
        days: dayKeys.size,
        stops: positions.length,
        distance: formatDistanceKm(totalMeters / 1000) || '0 m',
        cities: cities.size,
        countries: countries.size,
        highest: maxElevation === null ? '—' : (formatElevation(maxElevation) || '—')
    };
}

function getContainer() {
    return document.getElementById('collections-page');
}

function isCollectionsPageVisible() {
    const page = document.getElementById('page-collections');
    return !!page && !page.classList.contains('hidden');
}

function renderLoading(container, text) {
    if (!container) return;
    container.innerHTML = `<div class="collection-state">${escapeHtml(text)}</div>`;
}

/* --------------------------------------------------------------------------
   Name dialog (create / rename), native <dialog> resolved with the trimmed
   name or null when cancelled.
   -------------------------------------------------------------------------- */
function openNameDialog({ title, initialValue = '', submitLabel }) {
    return new Promise(resolve => {
        const dialog = document.createElement('dialog');
        dialog.className = 'collection-dialog';
        dialog.innerHTML = `
            <form class="collection-dialog-card" novalidate>
                <h2 class="collection-dialog-title">${escapeHtml(title)}</h2>
                <label class="label" for="collection-name-input">${escapeHtml(t('collections.nameLabel'))}</label>
                <input id="collection-name-input" class="settings-input collection-name-input" type="text"
                       maxlength="100" autocomplete="off" spellcheck="false"
                       placeholder="${escapeHtml(t('collections.namePlaceholder'))}">
                <p class="collection-dialog-error hidden" role="alert"></p>
                <div class="collection-dialog-actions">
                    <button type="button" class="collection-dialog-cancel">${escapeHtml(t('collections.cancel'))}</button>
                    <button type="submit" class="collection-dialog-submit">${escapeHtml(submitLabel)}</button>
                </div>
            </form>`;

        const form = dialog.querySelector('form');
        const input = dialog.querySelector('.collection-name-input');
        const error = dialog.querySelector('.collection-dialog-error');
        let settled = false;

        const finish = (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
            dialog.close();
        };

        input.value = initialValue || '';
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const value = input.value.trim();
            if (!value) {
                error.textContent = t('collections.nameRequired');
                error.classList.remove('hidden');
                input.focus();
                return;
            }
            finish(value);
        });
        input.addEventListener('input', () => error.classList.add('hidden'));
        dialog.querySelector('.collection-dialog-cancel').addEventListener('click', () => finish(null));
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog) finish(null);
        });
        dialog.addEventListener('close', () => {
            if (!settled) {
                settled = true;
                resolve(null);
            }
            dialog.remove();
        });
        document.body.appendChild(dialog);
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
        input.focus();
        input.select();
    });
}

/* --------------------------------------------------------------------------
   Simple confirmation dialog (native <dialog>, resolves true on confirm).
   Replaces window.confirm for destructive collection actions so the prompt
   matches the rest of the app.
   -------------------------------------------------------------------------- */
function openConfirmDialog({ title, message, confirmLabel }) {
    return new Promise(resolve => {
        const dialog = document.createElement('dialog');
        dialog.className = 'collection-dialog collection-confirm-dialog';
        dialog.innerHTML = `
            <div class="collection-dialog-card">
                <h2 class="collection-dialog-title">${escapeHtml(title)}</h2>
                <p class="collection-dialog-message">${escapeHtml(message)}</p>
                <div class="collection-dialog-actions">
                    <button type="button" class="collection-dialog-cancel">${escapeHtml(t('collections.cancel'))}</button>
                    <button type="button" class="collection-dialog-submit collection-dialog-submit--danger">${escapeHtml(confirmLabel)}</button>
                </div>
            </div>`;

        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
            dialog.close();
        };

        dialog.querySelector('.collection-dialog-cancel').addEventListener('click', () => finish(false));
        dialog.querySelector('.collection-dialog-submit--danger').addEventListener('click', () => finish(true));
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog) finish(false);
        });
        dialog.addEventListener('cancel', (e) => {
            e.preventDefault();
            finish(false);
        });
        dialog.addEventListener('close', () => {
            if (!settled) {
                settled = true;
                resolve(false);
            }
            dialog.remove();
        });
        document.body.appendChild(dialog);
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
        dialog.querySelector('.collection-dialog-cancel').focus();
    });
}

/* --------------------------------------------------------------------------
   List view
   -------------------------------------------------------------------------- */
function renderCollectionCard(summary, userId) {
    const covers = (summary.photoPositionIds || []).slice(0, 3)
        .map(positionId => `<span class="collection-card-cover-slot">
                <img data-photo-position="${positionId}" alt="">
            </span>`)
        .join('');
    const coverHtml = covers
        ? `<span class="collection-card-covers">${covers}</span>`
        : `<span class="collection-card-covers collection-card-covers--empty">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                </svg>
            </span>`;
    const stops = summary.stopCount || 0;
    const cities = summary.cityCount || 0;
    const range = stops > 0 ? formatDateRange(summary.startedAt, summary.endedAt) : '';
    const stopsLine = stops > 0
        ? `${t('collections.stops', { count: stops })}, ${t('collections.citiesCount', { count: cities })}`
        : t('collections.emptyCollection');
    const rangeHtml = range
        ? `<span class="collection-card-meta collection-card-meta--date">${escapeHtml(range)}</span>`
        : '';

    const card = document.createElement('article');
    card.className = 'collection-card';
    card.dataset.id = summary.id;
    card.innerHTML = `
        <button type="button" class="collection-card-open">
            ${coverHtml}
            <span class="collection-card-info">
                <span class="collection-card-name">${escapeHtml(summary.name)}</span>
                <span class="collection-card-meta">${escapeHtml(stopsLine)}</span>
                ${rangeHtml}
            </span>
        </button>`;

    card.querySelector('.collection-card-open').addEventListener('click', () => {
        loadCollectionDetail(userId, summary.id);
    });

    return card;
}

function renderList(collections, userId) {
    cleanupView();
    currentView = 'list';
    currentCollectionId = null;
    currentDetail = null;
    const container = getContainer();
    if (!container) return;
    updateCollectionsBadge(Array.isArray(collections) ? collections.length : 0);

    container.innerHTML = `
        <div class="collections-toolbar">
            <h2 class="collections-page-title">${escapeHtml(t('nav.collections'))}</h2>
            <button type="button" id="collection-new-btn" class="track-btn collection-new-btn">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <line x1="12" y1="5" x2="12" y2="19"></line>
                    <line x1="5" y1="12" x2="19" y2="12"></line>
                </svg>
                <span>${escapeHtml(t('collections.new'))}</span>
            </button>
        </div>
        <div class="collection-cards"></div>`;

    const cardsEl = container.querySelector('.collection-cards');
    if (!collections || collections.length === 0) {
        cardsEl.innerHTML = `<div class="collection-empty">${escapeHtml(t('collections.empty'))}</div>`;
    } else {
        collections.forEach(summary => {
            const card = renderCollectionCard(summary, userId);
            cardsEl.appendChild(card);
            card.querySelectorAll('img[data-photo-position]').forEach(img => {
                const positionId = Number(img.getAttribute('data-photo-position'));
                observeThumbnail(img, userId, positionId);
            });
        });
    }

    container.querySelector('#collection-new-btn').addEventListener('click', () => {
        openNameDialog({
            title: t('collections.dialogTitleNew'),
            submitLabel: t('collections.create')
        }).then(name => {
            if (!name) return;
            apiCreateCollection(userId, name)
                .then(() => loadCollections())
                .catch(err => {
                    console.warn('Could not create collection:', err);
                    showToast(t('collections.actionFailed'), 'offline');
                });
        });
    });
}

function loadCollections() {
    const deps = depsRef;
    if (!deps) return;
    const userId = deps.getActiveUserId();
    const container = getContainer();
    const seq = ++loadSeq;
    currentView = 'list';
    currentCollectionId = null;
    currentDetail = null;
    cleanupView();
    renderLoading(container, t('collections.loading'));

    apiGetCollections(userId)
        .then(collections => {
            if (seq !== loadSeq || !isCollectionsPageVisible()) return;
            renderList(collections, userId);
        })
        .catch(err => {
            if (seq !== loadSeq || !isCollectionsPageVisible()) return;
            console.warn('Could not load collections:', err);
            if (!container) return;
            const message = err && err.status === 429 ? t('errors.tooManyRequests') : t('collections.loadFailed');
            container.innerHTML = `
                <div class="collection-state">
                    <p>${escapeHtml(message)}</p>
                    <button type="button" class="collection-retry-btn">${escapeHtml(t('collections.retry'))}</button>
                </div>`;
            container.querySelector('.collection-retry-btn')?.addEventListener('click', loadCollections);
        });
}

/* --------------------------------------------------------------------------
   Detail / timeline view
   -------------------------------------------------------------------------- */
function initCollectionMap(positions, container) {
    if (!container || typeof L === 'undefined') return;
    const points = positions
        .map(pos => [Number(pos.latitude), Number(pos.longitude)])
        .filter(([lat, lon]) => Number.isFinite(lat) && Number.isFinite(lon));
    if (points.length === 0) return;

    const map = L.map(container, { zoomControl: true, scrollWheelZoom: false });
    L.tileLayer(OSM_TILE_URL, { attribution: OSM_ATTRIBUTION, maxZoom: 19 }).addTo(map);
    collectionMap = map;

    positions.forEach((pos, index) => {
        const lat = Number(pos.latitude);
        const lon = Number(pos.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        const icon = L.divIcon({
            className: 'history-pin-wrapper',
            html: `<div class="history-pin">${index + 1}</div>`,
            iconSize: [26, 26],
            iconAnchor: [13, 13]
        });
        const marker = L.marker([lat, lon], { icon }).addTo(map);
        const address = escapeHtml(formatShortAddress(pos));
        const date = escapeHtml(formatRelativeDate(pos.timestamp, pos.savedLocalTime));
        marker.bindPopup(
            `<div class="map-popup">` +
            `<span class="map-popup-index">#${index + 1}</span>` +
            `<span class="map-popup-address">${address}</span>` +
            `<span class="map-popup-date">${date}</span>` +
            `</div>`,
            { maxWidth: 220 }
        );
    });

    if (points.length > 1) {
        map.fitBounds(points, { padding: [24, 24] });
    } else {
        map.setView(points[0], 14);
    }

    setTimeout(() => {
        if (collectionMap !== map) return;
        map.invalidateSize();
        if (points.length > 1) map.fitBounds(points, { padding: [24, 24] });
    }, 60);
}

function renderStopHtml(pos, index) {
    const momentText = describeMoment(pos);
    const weatherCode = (pos.weatherCode !== undefined && pos.weatherCode !== null)
        ? parseInt(pos.weatherCode, 10) : null;
    const hasPhoto = Boolean(pos.photoKey);
    const shortAddress = formatShortAddress(pos);
    const fullAddress = pos.displayName || shortAddress;

    const momentHtml = momentText
        ? `<div class="collection-stop-moment">${weatherCode !== null ? getWeatherIconSvg(weatherCode) : ''}<span>${escapeHtml(momentText)}</span></div>`
        : '';
    const commentHtml = (pos.comment && pos.comment.trim() !== '')
        ? `<div class="collection-stop-comment">${escapeHtml(pos.comment)}</div>`
        : '';
    const tagHtml = pos.tag
        ? `<span class="log-card-tag collection-stop-tag">${escapeHtml(pos.tag)}</span>`
        : '';
    const photoHtml = hasPhoto
        ? `<button type="button" class="collection-stop-thumb" aria-label="${escapeHtml(t('photo.view'))}">
                <img alt="">
            </button>`
        : '';

    return `
        <article class="collection-stop" data-position-id="${pos.id}">
            <span class="collection-stop-node" aria-hidden="true">${index + 1}</span>
            <div class="collection-stop-card">
                <div class="collection-stop-main">
                    <div class="collection-stop-head">
                        <span class="collection-stop-time">${escapeHtml(stopTimeLabel(pos))}</span>
                        ${tagHtml}
                        <button type="button" class="collection-stop-remove btn-remove-stop"
                                aria-label="${escapeHtml(t('collections.removeStop'))}"
                                title="${escapeHtml(t('collections.removeStop'))}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                <line x1="18" y1="6" x2="6" y2="18"></line>
                                <line x1="6" y1="6" x2="18" y2="18"></line>
                            </svg>
                        </button>
                    </div>
                    <div class="collection-stop-address address-container" title="${escapeHtml(fullAddress)}">
                        ${getLocationIconSvg(pos.osmCategory, pos.osmType)}
                        <span>${escapeHtml(shortAddress)}</span>
                    </div>
                    ${momentHtml}
                    ${commentHtml}
                </div>
                ${photoHtml}
            </div>
        </article>`;
}

function renderDetail(detail, userId) {
    cleanupView();
    currentView = 'detail';
    currentCollectionId = detail.id;
    const positions = sortedPositions(detail.positions);
    currentDetail = { ...detail, positions };
    const container = getContainer();
    if (!container) return;

    const stats = computeStats(positions);
    const hasMapPoints = positions.some(pos =>
        Number.isFinite(Number(pos.latitude)) && Number.isFinite(Number(pos.longitude)));
    const dayGroups = new Map();
    positions.forEach((pos, index) => {
        const key = stopDayKey(pos) || 'unknown';
        if (!dayGroups.has(key)) dayGroups.set(key, []);
        dayGroups.get(key).push({ pos, index });
    });

    const statsHtml = [
        ['collections.days', stats.days],
        ['collections.stopsLabel', stats.stops],
        ['collections.distance', stats.distance],
        ['collections.cities', stats.cities],
        ['collections.countries', stats.countries],
        ['collections.highest', stats.highest]
    ].map(([labelKey, value]) => `
        <div class="collection-stat">
            <span class="collection-stat-value">${escapeHtml(String(value))}</span>
            <span class="collection-stat-label">${escapeHtml(t(labelKey))}</span>
        </div>`).join('');

    const daysHtml = positions.length === 0
        ? `<div class="collection-empty collection-empty--detail">${escapeHtml(t('collections.emptyDetail'))}</div>`
        : `<div class="collection-timeline">
            <div class="collection-timeline-cap collection-timeline-cap--start">
                <span class="collection-timeline-cap-node" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M5 21V4"></path>
                        <path d="M5 4h11l-2 4 2 4H5"></path>
                    </svg>
                </span>
                <span class="collection-timeline-cap-label">${escapeHtml(t('collections.timelineStart'))}</span>
            </div>
            ${[...dayGroups.entries()].map(([dayKey, entries]) => `
                <section class="collection-day">
                    <h3 class="collection-day-title">
                        <span class="collection-day-node" aria-hidden="true"></span>
                        <span class="collection-day-label">${escapeHtml(formatDayLabel(dayKey))}</span>
                    </h3>
                    <div class="collection-day-stops">
                        ${entries.map(({ pos, index }) => {
                            const nextPos = positions[index + 1];
                            const legLabel = nextPos
                                ? formatLegDistance(distanceBetweenPositions(pos, nextPos))
                                : '';
                            return `${renderStopHtml(pos, index)}${legLabel ? `
                                <div class="collection-leg">
                                    <span class="collection-leg-pill" title="${escapeHtml(t('collections.distance'))}: ${escapeHtml(legLabel)}">${escapeHtml(legLabel)}</span>
                                </div>` : ''}`;
                        }).join('')}
                    </div>
                </section>`).join('')}
            <div class="collection-timeline-cap collection-timeline-cap--end">
                <span class="collection-timeline-cap-node" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0z"></path>
                        <path d="M9 10l2 2 4-4"></path>
                    </svg>
                </span>
                <span class="collection-timeline-cap-label">${escapeHtml(t('collections.timelineEnd'))}</span>
            </div>
        </div>`;

    container.innerHTML = `
        <div class="collection-detail">
            <div class="collection-detail-header">
                <button type="button" class="collection-back-btn btn-collection-back"
                        aria-label="${escapeHtml(t('collections.back'))}" title="${escapeHtml(t('collections.back'))}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <line x1="19" y1="12" x2="5" y2="12"></line>
                        <polyline points="12 19 5 12 12 5"></polyline>
                    </svg>
                </button>
                <h2 class="collection-detail-title">${escapeHtml(detail.name)}</h2>
                <div class="collection-detail-actions">
                    <button type="button" class="collection-icon-btn btn-share-collection"
                            aria-label="${escapeHtml(t('history.share'))}" title="${escapeHtml(t('history.share'))}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <circle cx="18" cy="5" r="3"></circle>
                            <circle cx="6" cy="12" r="3"></circle>
                            <circle cx="18" cy="19" r="3"></circle>
                            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
                        </svg>
                    </button>
                    <button type="button" class="collection-icon-btn btn-detail-rename"
                            aria-label="${escapeHtml(t('collections.rename'))}" title="${escapeHtml(t('collections.rename'))}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <path d="M12 20h9"></path>
                            <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"></path>
                        </svg>
                    </button>
                    <button type="button" class="collection-icon-btn collection-icon-btn--danger btn-detail-delete"
                            aria-label="${escapeHtml(t('collections.delete'))}" title="${escapeHtml(t('collections.delete'))}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <polyline points="3 6 5 6 21 6"></polyline>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                        </svg>
                    </button>
                </div>
            </div>
            <div class="collection-stats">${statsHtml}</div>
            <div class="collection-detail-toolbar">
                <button type="button" class="track-btn collection-new-btn btn-add-places">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <line x1="12" y1="5" x2="12" y2="19"></line>
                        <line x1="5" y1="12" x2="19" y2="12"></line>
                    </svg>
                    <span>${escapeHtml(t('collections.addPlaces'))}</span>
                </button>
            </div>
            ${hasMapPoints ? `<div id="collection-detail-map" class="collection-map"></div>` : ''}
            <div class="collection-days">${daysHtml}</div>
        </div>`;

    container.querySelector('.btn-collection-back').addEventListener('click', () => loadCollections());
    container.querySelector('.btn-share-collection').addEventListener('click', () => {
        openCollectionShareDialog(detail, positions, userId);
    });
    container.querySelector('.btn-detail-rename').addEventListener('click', () => {
        openNameDialog({
            title: t('collections.dialogTitleRename'),
            initialValue: detail.name,
            submitLabel: t('collections.rename')
        }).then(name => {
            if (!name) return;
            apiRenameCollection(userId, detail.id, name)
                .then(() => loadCollectionDetail(userId, detail.id))
                .catch(err => {
                    console.warn('Could not rename collection:', err);
                    showToast(t('collections.actionFailed'), 'offline');
                });
        });
    });
    container.querySelector('.btn-detail-delete').addEventListener('click', () => {
        openConfirmDialog({
            title: t('collections.dialogTitleDelete'),
            message: t('collections.confirmDelete', { name: detail.name }),
            confirmLabel: t('collections.delete')
        }).then(confirmed => {
            if (!confirmed) return;
            apiDeleteCollection(userId, detail.id)
                .then(() => loadCollections())
                .catch(err => {
                    console.warn('Could not delete collection:', err);
                    showToast(t('collections.actionFailed'), 'offline');
                });
        });
    });
    container.querySelector('.btn-add-places').addEventListener('click', () => {
        openAddPlacesDialog(detail, positions, userId);
    });

    container.querySelectorAll('.collection-stop-thumb').forEach(btn => {
        const stop = btn.closest('.collection-stop');
        const positionId = Number(stop.dataset.positionId);
        const img = btn.querySelector('img');
        observeThumbnail(img, userId, positionId);
        btn.addEventListener('click', () => openFullPhoto(btn, userId, positionId));
    });

    container.querySelectorAll('.btn-remove-stop').forEach(btn => {
        const stop = btn.closest('.collection-stop');
        const positionId = Number(stop.dataset.positionId);
        btn.addEventListener('click', () => {
            btn.disabled = true;
            apiRemoveCollectionPosition(userId, detail.id, positionId)
                .then(() => loadCollectionDetail(userId, detail.id))
                .catch(err => {
                    console.warn('Could not remove stop:', err);
                    btn.disabled = false;
                    showToast(t('collections.actionFailed'), 'offline');
                });
        });
    });

    const mapEl = container.querySelector('#collection-detail-map');
    if (mapEl) initCollectionMap(positions, mapEl);
}

function loadCollectionDetail(userId, id) {
    const container = getContainer();
    const seq = ++loadSeq;
    currentView = 'detail';
    currentCollectionId = id;
    if (!currentDetail || Number(currentDetail.id) !== Number(id)) {
        cleanupView();
        renderLoading(container, t('collections.loading'));
    }

    apiGetCollection(userId, id)
        .then(detail => {
            if (seq !== loadSeq || !isCollectionsPageVisible()) return;
            renderDetail(detail, userId);
        })
        .catch(err => {
            if (seq !== loadSeq || !isCollectionsPageVisible()) return;
            console.warn('Could not load collection:', err);
            if (!container) return;
            const message = err && err.status === 429 ? t('errors.tooManyRequests') : t('collections.loadFailed');
            container.innerHTML = `
                <div class="collection-state">
                    <p>${escapeHtml(message)}</p>
                    <button type="button" class="collection-back-link btn-collection-back">${escapeHtml(t('collections.back'))}</button>
                </div>`;
            container.querySelector('.btn-collection-back')?.addEventListener('click', () => loadCollections());
        });
}

/* --------------------------------------------------------------------------
   "Add places" picker for a collection detail: loads the caller's positions
   (without GPS enrichment), lets the user tick several not-yet-added stops and
   bulk-adds them in one request.
   -------------------------------------------------------------------------- */
function openAddPlacesDialog(collection, existingPositions, userId) {
    const existingIds = new Set(existingPositions.map(pos => Number(pos.id)));
    const dialog = document.createElement('dialog');
    dialog.className = 'collection-dialog collection-picker-dialog';
    dialog.innerHTML = `
        <div class="collection-dialog-card collection-picker-card">
            <h2 class="collection-dialog-title">${escapeHtml(t('collections.pickPlacesTitle'))}</h2>
            <div class="collection-picker-state">${escapeHtml(t('collections.loading'))}</div>
            <div class="collection-picker-list hidden"></div>
            <div class="collection-dialog-actions">
                <button type="button" class="collection-dialog-cancel">${escapeHtml(t('collections.cancel'))}</button>
                <button type="button" class="collection-dialog-submit btn-confirm-pick" disabled>
                    ${escapeHtml(t('collections.addSelected', { count: 0 }))}
                </button>
            </div>
        </div>`;

    const stateEl = dialog.querySelector('.collection-picker-state');
    const listEl = dialog.querySelector('.collection-picker-list');
    const confirmBtn = dialog.querySelector('.btn-confirm-pick');
    let candidates = [];
    let busy = false;

    const closeDialog = () => {
        dialog.close();
    };
    dialog.querySelector('.collection-dialog-cancel').addEventListener('click', closeDialog);
    dialog.addEventListener('click', (e) => {
        if (e.target === dialog) closeDialog();
    });
    const dialogPhotoUrls = new Set();
    let pickerObserver = null;
    dialog.addEventListener('close', () => {
        if (pickerObserver) {
            pickerObserver.disconnect();
            pickerObserver = null;
        }
        dialogPhotoUrls.forEach(url => URL.revokeObjectURL(url));
        dialogPhotoUrls.clear();
        dialog.remove();
    });

    const updateConfirm = () => {
        const count = dialog.querySelectorAll('.collection-picker-checkbox:checked').length;
        confirmBtn.disabled = count === 0 || busy;
        confirmBtn.textContent = t('collections.addSelected', { count });
    };

    const renderCandidates = () => {
        if (candidates.length === 0) {
            stateEl.textContent = t('collections.noPlacesToAdd');
            stateEl.classList.remove('hidden');
            listEl.classList.add('hidden');
            updateConfirm();
            return;
        }
        stateEl.classList.add('hidden');
        listEl.classList.remove('hidden');
        listEl.innerHTML = candidates.map(pos => {
            const address = formatShortAddress(pos);
            const date = formatRelativeDate(pos.timestamp, pos.savedLocalTime);
            const tagHtml = pos.tag
                ? `<span class="log-card-tag collection-picker-tag">${escapeHtml(pos.tag)}</span>`
                : '';
            const thumb = pos.photoKey
                ? `<span class="collection-picker-thumb"><img data-photo-position="${pos.id}" alt=""></span>`
                : '';
            return `
                <label class="collection-picker-row">
                    <input type="checkbox" class="collection-picker-checkbox" value="${pos.id}">
                    <span class="collection-picker-main">
                        <span class="collection-picker-address">${escapeHtml(address)}</span>
                        <span class="collection-picker-date">${escapeHtml(date)}${tagHtml}</span>
                    </span>
                    ${thumb}
                </label>`;
        }).join('');

        listEl.querySelectorAll('.collection-picker-checkbox').forEach(checkbox => {
            checkbox.addEventListener('change', updateConfirm);
        });
        // The picker's thumbnails use their own URLs and must not collide with
        // the timeline's tracked media; load them lazily inside the scrolling
        // list and revoke on close.
        const loadPickerThumb = (img) => {
            const positionId = Number(img.getAttribute('data-photo-position'));
            apiFetchPhoto(userId, positionId, { thumb: true })
                .then(blob => {
                    if (!dialog.isConnected) return;
                    const url = URL.createObjectURL(blob);
                    dialogPhotoUrls.add(url);
                    img.src = url;
                })
                .catch(() => {
                    img.closest('.collection-picker-thumb')?.remove();
                });
        };
        if (pickerObserver) {
            pickerObserver.disconnect();
            pickerObserver = null;
        }
        const pickerThumbs = listEl.querySelectorAll('img[data-photo-position]');
        if (typeof IntersectionObserver === 'function' && pickerThumbs.length > 0) {
            pickerObserver = new IntersectionObserver(entries => {
                entries.forEach(entry => {
                    if (!entry.isIntersecting) return;
                    pickerObserver?.unobserve(entry.target);
                    loadPickerThumb(entry.target);
                });
            }, { root: listEl, rootMargin: '80px' });
            pickerThumbs.forEach(img => pickerObserver.observe(img));
        } else {
            pickerThumbs.forEach(loadPickerThumb);
        }
        updateConfirm();
    };

    confirmBtn.addEventListener('click', () => {
        if (busy) return;
        const ids = [...dialog.querySelectorAll('.collection-picker-checkbox:checked')]
            .map(cb => Number(cb.value));
        if (ids.length === 0) return;
        busy = true;
        updateConfirm();
        apiAddCollectionPositions(userId, collection.id, ids)
            .then(() => {
                dialog.close();
                loadCollectionDetail(userId, collection.id);
            })
            .catch(err => {
                console.warn('Could not add places:', err);
                busy = false;
                updateConfirm();
                showToast(t('collections.actionFailed'), 'offline');
            });
    });

    document.body.appendChild(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');

    apiGetPositionsWithMeta(userId)
        .then(({ data }) => {
            if (!dialog.isConnected) return;
            candidates = (Array.isArray(data) ? data : []).filter(pos => !existingIds.has(Number(pos.id)));
            renderCandidates();
        })
        .catch(err => {
            if (!dialog.isConnected) return;
            console.warn('Could not load history for picker:', err);
            stateEl.textContent = err && err.status === 429
                ? t('errors.tooManyRequests')
                : t('collections.loadFailed');
            stateEl.classList.remove('hidden');
        });
}

/* --------------------------------------------------------------------------
   "Add to collection" dialog opened from an expanded History tile: checkbox
   per collection toggles membership immediately; the inline form creates a
   new collection and adds the current position in one go.
   -------------------------------------------------------------------------- */
export function openCollectionDialogFor(pos, userId) {
    const dialog = document.createElement('dialog');
    dialog.className = 'collection-dialog collection-assign-dialog';
    dialog.innerHTML = `
        <div class="collection-dialog-card">
            <h2 class="collection-dialog-title">${escapeHtml(t('collections.addToCollection'))}</h2>
            <p class="collection-dialog-subtitle">${escapeHtml(formatShortAddress(pos))}</p>
            <div class="collection-assign-state">${escapeHtml(t('collections.loading'))}</div>
            <div class="collection-assign-list hidden"></div>
            <form class="collection-inline-create">
                <input type="text" class="settings-input collection-inline-input" maxlength="100"
                       autocomplete="off" spellcheck="false"
                       placeholder="${escapeHtml(t('collections.newInline'))}"
                       aria-label="${escapeHtml(t('collections.new'))}">
                <button type="submit" class="collection-dialog-submit collection-inline-submit">
                    ${escapeHtml(t('collections.create'))}
                </button>
            </form>
            <div class="collection-dialog-actions">
                <button type="button" class="collection-dialog-done">${escapeHtml(t('collections.done'))}</button>
            </div>
        </div>`;

    const stateEl = dialog.querySelector('.collection-assign-state');
    const listEl = dialog.querySelector('.collection-assign-list');
    const inlineForm = dialog.querySelector('.collection-inline-create');
    const inlineInput = dialog.querySelector('.collection-inline-input');
    const inlineBtn = dialog.querySelector('.collection-inline-submit');
    let collections = [];
    let creating = false;

    const closeDialog = () => dialog.close();
    dialog.querySelector('.collection-dialog-done').addEventListener('click', closeDialog);
    dialog.addEventListener('click', (e) => {
        if (e.target === dialog) closeDialog();
    });
    dialog.addEventListener('close', () => dialog.remove());

    const isMember = (collection) => Array.isArray(collection.positionIds)
        && collection.positionIds.map(Number).includes(Number(pos.id));

    const renderAssignList = () => {
        if (collections.length === 0) {
            stateEl.textContent = t('collections.dialogEmpty');
            stateEl.classList.remove('hidden');
            listEl.classList.add('hidden');
            listEl.innerHTML = '';
            return;
        }
        stateEl.classList.add('hidden');
        listEl.classList.remove('hidden');
        listEl.innerHTML = collections.map(collection => `
            <label class="collection-assign-row">
                <input type="checkbox" class="collection-assign-checkbox" data-collection-id="${collection.id}"
                       ${isMember(collection) ? 'checked' : ''}>
                <span class="collection-assign-name">${escapeHtml(collection.name)}</span>
                <span class="collection-assign-count">${escapeHtml(t('collections.stops', { count: collection.stopCount || 0 }))}</span>
            </label>`).join('');

        listEl.querySelectorAll('.collection-assign-checkbox').forEach(checkbox => {
            checkbox.addEventListener('change', () => {
                const collectionId = Number(checkbox.dataset.collectionId);
                const collection = collections.find(item => Number(item.id) === collectionId);
                if (!collection) return;
                const checked = checkbox.checked;
                checkbox.disabled = true;
                const request = checked
                    ? apiAddCollectionPositions(userId, collectionId, [Number(pos.id)])
                    : apiRemoveCollectionPosition(userId, collectionId, Number(pos.id));
                request
                    .then(() => {
                        const ids = new Set((collection.positionIds || []).map(Number));
                        const wasMember = ids.has(Number(pos.id));
                        if (checked) {
                            ids.add(Number(pos.id));
                            if (!wasMember) collection.stopCount = (collection.stopCount || 0) + 1;
                        } else {
                            ids.delete(Number(pos.id));
                            if (wasMember) collection.stopCount = Math.max(0, (collection.stopCount || 0) - 1);
                        }
                        collection.positionIds = [...ids];
                        checkbox.disabled = false;
                        const countEl = checkbox.closest('.collection-assign-row')?.querySelector('.collection-assign-count');
                        if (countEl) countEl.textContent = t('collections.stops', { count: collection.stopCount });
                    })
                    .catch(err => {
                        console.warn('Could not update collection membership:', err);
                        checkbox.checked = !checked;
                        checkbox.disabled = false;
                        showToast(t('collections.actionFailed'), 'offline');
                    });
            });
        });
    };

    inlineForm.addEventListener('submit', (e) => {
        e.preventDefault();
        if (creating) return;
        const name = inlineInput.value.trim();
        if (!name) {
            inlineInput.focus();
            return;
        }
        creating = true;
        inlineBtn.disabled = true;
        inlineInput.disabled = true;
        apiCreateCollection(userId, name)
            .then(created => apiAddCollectionPositions(userId, created.id, [Number(pos.id)])
                .then(() => {
                    created.positionIds = [Number(pos.id)];
                    created.stopCount = 1;
                    collections.unshift(created);
                    inlineInput.value = '';
                    renderAssignList();
                    silentCollectionsBadgeSync(userId, depsRef && depsRef.checkBackendStatus);
                }))
            .catch(err => {
                console.warn('Could not create collection from history:', err);
                showToast(t('collections.actionFailed'), 'offline');
            })
            .finally(() => {
                creating = false;
                inlineBtn.disabled = false;
                inlineInput.disabled = false;
                inlineInput.focus();
            });
    });

    document.body.appendChild(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');

    apiGetCollections(userId)
        .then(data => {
            if (!dialog.isConnected) return;
            collections = Array.isArray(data) ? data : [];
            renderAssignList();
        })
        .catch(err => {
            if (!dialog.isConnected) return;
            console.warn('Could not load collections:', err);
            stateEl.textContent = err && err.status === 429
                ? t('errors.tooManyRequests')
                : t('collections.loadFailed');
            stateEl.classList.remove('hidden');
        });
}

/* --------------------------------------------------------------------------
   Share dialog for a collection detail: first a "what will be visible"
   preview, then the active short link (copy / native share / revoke). A
   revoked link can be regenerated with a fresh token. The link is a live
   reference to the collection — the client sends only the collection id and
   the backend renders the current places, name and photos on each request.
   -------------------------------------------------------------------------- */
function openCollectionShareDialog(collection, positions, userId) {
    const dialog = document.createElement('dialog');
    dialog.className = 'collection-dialog collection-share-dialog';
    dialog.innerHTML = `<div class="collection-dialog-card collection-share-card"></div>`;
    const card = dialog.querySelector('.collection-share-card');
    let busy = false;
    let share = null;

    const closeDialog = () => dialog.close();
    dialog.addEventListener('click', (e) => {
        if (e.target === dialog) closeDialog();
    });
    dialog.addEventListener('close', () => dialog.remove());

    const photoCount = positions.filter(pos => Boolean(pos.photoKey)).length;
    const commentCount = positions.filter(pos => pos.comment && String(pos.comment).trim() !== '').length;
    const previewStops = positions.slice(0, 4).map(pos => `
        <li class="collection-share-stop">
            <span class="collection-share-stop-address">${escapeHtml(formatShortAddress(pos))}</span>
            <span class="collection-share-stop-date">${escapeHtml(formatRelativeDate(pos.timestamp, pos.savedLocalTime))}</span>
        </li>`).join('');
    const moreStops = positions.length > 4
        ? `<li class="collection-share-more">${escapeHtml(t('collections.moreStops', { count: positions.length - 4 }))}</li>`
        : '';

    const createShare = (triggerBtn) => {
        if (busy) return;
        busy = true;
        const originalLabel = triggerBtn ? triggerBtn.textContent : '';
        if (triggerBtn) {
            triggerBtn.disabled = true;
            triggerBtn.textContent = t('collections.loading');
        }
        apiCreateShare(userId, { kind: 'collection', sourceId: Number(collection.id) })
            .then(created => {
                busy = false;
                share = created;
                renderLink();
            })
            .catch(err => {
                busy = false;
                console.warn('Could not create collection share link:', err);
                if (triggerBtn) {
                    triggerBtn.disabled = false;
                    triggerBtn.textContent = originalLabel;
                }
                const message = err && err.status === 429 ? t('errors.tooManyRequests') : t('errors.shareFailed');
                renderPreview(message);
            });
    };

    const copyShareLink = (url, btn, input) => {
        const fallback = () => {
            input.focus();
            input.select();
            if (typeof document.execCommand === 'function') {
                let copied = false;
                try { copied = document.execCommand('copy'); } catch (e) { /* clipboard blocked */ }
                if (copied) showCopied(btn);
            }
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(url).then(() => showCopied(btn)).catch(fallback);
        } else {
            fallback();
        }
    };

    const openStoryCard = () => {
        const stats = computeStats(positions);
        const dateRange = positions.length
            ? formatDateRange(positions[0].timestamp, positions[positions.length - 1].timestamp)
            : '';
        const highlights = [];
        if (stats.highest && stats.highest !== '—') {
            highlights.push({ label: t('collections.highest'), value: stats.highest });
        }
        let longestMeters = NaN;
        for (let i = 0; i + 1 < positions.length; i++) {
            const meters = distanceBetweenPositions(positions[i], positions[i + 1]);
            if (Number.isFinite(meters) && (!Number.isFinite(longestMeters) || meters > longestMeters)) {
                longestMeters = meters;
            }
        }
        if (Number.isFinite(longestMeters) && longestMeters > 0) {
            highlights.push({ label: t('collections.storyCardLongestLeg'), value: formatLegDistance(longestMeters) });
        }
        const noteBase = (pos, index) => ({
            number: index + 1,
            address: storyPlaceLabel(pos),
            dateLabel: formatRelativeDate(pos.timestamp, pos.savedLocalTime)
        });
        const commentNotes = [];
        const weatherNotes = [];
        positions.forEach((pos, index) => {
            const base = noteBase(pos, index);
            const parsedCode = (pos.weatherCode !== undefined && pos.weatherCode !== null)
                ? parseInt(pos.weatherCode, 10) : NaN;
            const code = Number.isFinite(parsedCode) ? parsedCode : null;
            const temp = parseFloat(pos.temperature);
            const elevation = parseFloat(pos.elevation);
            const hasTemp = Number.isFinite(temp);
            const hasElevation = Number.isFinite(elevation);
            const weather = {
                weatherCode: code,
                temperature: hasTemp ? temp : null,
                elevation: hasElevation ? elevation : null
            };
            const hasWeather = code !== null || hasTemp || hasElevation;
            const text = String(pos.comment || '').trim();
            if (text) {
                commentNotes.push({ ...base, ...weather, kind: 'comment', text });
                return;
            }
            if (!hasWeather) return;
            weatherNotes.push({
                ...base,
                ...weather,
                kind: 'weather',
                score: (code !== null ? 2 : 0) + (hasTemp ? 2 : 0) + (hasElevation ? 1 : 0)
            });
        });
        const maxNotes = 8;
        let selected;
        if (commentNotes.length > 0) {
            selected = commentNotes.slice(0, maxNotes);
            if (selected.length < maxNotes) {
                const taken = new Set(selected.map(note => note.number));
                const extra = weatherNotes
                    .filter(note => !taken.has(note.number))
                    .sort((a, b) => a.number - b.number)
                    .slice(0, maxNotes - selected.length);
                selected.push(...extra);
            }
        } else {
            selected = weatherNotes
                .sort((a, b) => b.score - a.score || a.number - b.number)
                .slice(0, maxNotes);
        }
        const notes = selected
            .sort((a, b) => a.number - b.number)
            .map(({ score, ...note }) => note);
        const stopsOmitted = Math.max(0, positions.length - notes.length);
        closeDialog();
        openCollectionStoryCard({
            collectionName: collection.name,
            dateRange,
            stats,
            positions,
            highlights,
            notes,
            stopsOmitted,
            userId
        });
    };

    const renderPreview = (errorMessage) => {
        card.innerHTML = `
            <h2 class="collection-dialog-title">${escapeHtml(t('collections.shareTitle'))}</h2>
            <p class="collection-dialog-subtitle">${escapeHtml(collection.name)}</p>
            <div class="collection-share-preview">
                <span class="label">${escapeHtml(t('collections.sharePreviewTitle'))}</span>
                <p class="collection-share-summary">${escapeHtml(t('collections.shareSummary', {
                    stops: positions.length,
                    photos: photoCount,
                    comments: commentCount
                }))}</p>
                <ul class="collection-share-stops">${previewStops}${moreStops}</ul>
                <p class="collection-share-live">${escapeHtml(t('collections.shareLiveNote'))}</p>
                ${errorMessage ? `<p class="collection-dialog-error" role="alert">${escapeHtml(errorMessage)}</p>` : ''}
            </div>
            <button type="button" class="collection-story-card-btn btn-story-card">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="18" rx="3"></rect>
                    <circle cx="8.5" cy="8.5" r="1.5"></circle>
                    <path d="M21 15l-5-5L5 21"></path>
                </svg>
                <span>${escapeHtml(t('collections.storyCardCreate'))}</span>
            </button>
            <div class="collection-dialog-actions">
                <button type="button" class="collection-dialog-cancel btn-share-cancel">${escapeHtml(t('collections.cancel'))}</button>
                <button type="button" class="collection-dialog-submit btn-share-create">${escapeHtml(t('collections.createLink'))}</button>
            </div>`;
        card.querySelector('.btn-share-cancel').addEventListener('click', closeDialog);
        card.querySelector('.btn-share-create').addEventListener('click', (e) => createShare(e.currentTarget));
        card.querySelector('.btn-story-card').addEventListener('click', openStoryCard);
    };

    const renderRevoked = () => {
        card.innerHTML = `
            <h2 class="collection-dialog-title">${escapeHtml(t('collections.shareTitle'))}</h2>
            <p class="collection-dialog-subtitle">${escapeHtml(collection.name)}</p>
            <p class="collection-share-revoked">${escapeHtml(t('collections.linkRevoked'))}</p>
            <div class="collection-dialog-actions">
                <button type="button" class="collection-dialog-cancel btn-share-done">${escapeHtml(t('collections.done'))}</button>
                <button type="button" class="collection-dialog-submit btn-share-create-new">${escapeHtml(t('collections.newLink'))}</button>
            </div>`;
        card.querySelector('.btn-share-done').addEventListener('click', closeDialog);
        card.querySelector('.btn-share-create-new').addEventListener('click', (e) => createShare(e.currentTarget));
    };

    const renderLink = () => {
        card.innerHTML = `
            <h2 class="collection-dialog-title">${escapeHtml(t('collections.shareTitle'))}</h2>
            <p class="collection-dialog-subtitle">${escapeHtml(collection.name)}</p>
            <label class="label" for="collection-share-url">${escapeHtml(t('collections.linkTitle'))}</label>
            <input id="collection-share-url" class="settings-input collection-share-url" type="text"
                   readonly value="${escapeHtml(share.url)}" aria-label="${escapeHtml(t('collections.linkTitle'))}">
            <p class="collection-share-live">${escapeHtml(t('collections.shareLiveNote'))}</p>
            <div class="collection-share-link-actions">
                <button type="button" class="collection-dialog-submit btn-copy-share">${escapeHtml(t('collections.copyLink'))}</button>
                <button type="button" class="collection-dialog-cancel btn-native-share">${escapeHtml(t('history.share'))}</button>
            </div>
            <div class="collection-share-revoke-row">
                <button type="button" class="collection-link-btn btn-revoke-share">${escapeHtml(t('collections.revokeLink'))}</button>
            </div>
            <div class="collection-dialog-actions">
                <button type="button" class="collection-dialog-done btn-share-done">${escapeHtml(t('collections.done'))}</button>
            </div>`;
        const input = card.querySelector('.collection-share-url');
        const copyBtn = card.querySelector('.btn-copy-share');
        const nativeBtn = card.querySelector('.btn-native-share');
        const revokeBtn = card.querySelector('.btn-revoke-share');

        input.addEventListener('focus', () => input.select());
        input.addEventListener('click', () => input.select());
        copyBtn.addEventListener('click', () => copyShareLink(share.url, copyBtn, input));
        nativeBtn.addEventListener('click', () => {
            shareLocation(collection.name, share.url, '', 'share.leadInCollection').then(copied => {
                if (copied) showCopied(nativeBtn);
            });
        });
        revokeBtn.addEventListener('click', () => {
            if (!share) return;
            openConfirmDialog({
                title: t('collections.revokeLink'),
                message: t('collections.confirmRevoke'),
                confirmLabel: t('collections.revokeLink')
            }).then(confirmed => {
                if (!confirmed || !share) return;
                revokeBtn.disabled = true;
                const token = share.token;
                apiDeleteShare(userId, token)
                    .then(() => {
                        share = null;
                        renderRevoked();
                    })
                    .catch(err => {
                        console.warn('Could not revoke collection share link:', err);
                        revokeBtn.disabled = false;
                        showToast(t('collections.actionFailed'), 'offline');
                    });
            });
        });
        card.querySelector('.btn-share-done').addEventListener('click', closeDialog);
    };

    document.body.appendChild(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    renderPreview(null);
}

/* --------------------------------------------------------------------------
   Page wiring: the Collections toggle button, feature flag and lifecycle events.
   -------------------------------------------------------------------------- */
function readCachedCollectionsFlag() {
    try {
        return localStorage.getItem(FEATURE_CACHE_KEY) !== '0';
    } catch (e) {
        return true;
    }
}

let collectionsFeatureEnabled = true;

function setCollectionsFeatureEnabled(enabled) {
    const wasEnabled = collectionsFeatureEnabled;
    collectionsFeatureEnabled = enabled;
    try {
        localStorage.setItem(FEATURE_CACHE_KEY, enabled ? '1' : '0');
    } catch (e) {
        /* private mode / quota – the in-memory flag still works */
    }
    const navButton = document.getElementById('nav-collections');
    if (navButton) navButton.classList.toggle('hidden', !enabled);
    if (!enabled) {
        updateCollectionsBadge(0);
        if (isCollectionsPageVisible()) {
            // app.js listens and returns to History/cleans the page up.
            window.dispatchEvent(new Event('locateme:collections-disabled'));
        }
    } else if (!wasEnabled && depsRef) {
        silentCollectionsBadgeSync(depsRef.getActiveUserId(), depsRef.checkBackendStatus);
    }
}

export function showCollectionsPage() {
    if (!collectionsFeatureEnabled) return;
    loadCollections();
}

export function onCollectionsPageHidden() {
    loadSeq++;
    currentView = 'list';
    currentCollectionId = null;
    currentDetail = null;
    cleanupView();
}

export function initCollectionsPage(deps) {
    depsRef = deps;
    collectionsFeatureEnabled = readCachedCollectionsFlag();
    setCollectionsFeatureEnabled(collectionsFeatureEnabled);
    window.addEventListener('locateme:backend-info', (event) => {
        const features = event.detail && event.detail.features;
        if (!features || typeof features.collections !== 'boolean') return;
        setCollectionsFeatureEnabled(features.collections);
    });

    document.addEventListener('i18n:languagechanged', () => {
        if (!isCollectionsPageVisible()) return;
        if (currentView === 'detail' && currentCollectionId !== null && depsRef) {
            loadCollectionDetail(depsRef.getActiveUserId(), currentCollectionId);
        } else if (depsRef) {
            loadCollections();
        }
    });

    window.addEventListener('locateme:identity-changed', () => {
        if (isCollectionsPageVisible()) {
            loadCollections();
        } else {
            onCollectionsPageHidden();
        }
    });
}
