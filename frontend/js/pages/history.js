import { apiGetPositionsWithMeta, apiDeletePosition, apiCreateShare, apiUploadPhoto, apiDeletePhoto, apiFetchPhoto } from '../api.js';
import { setHistoryMapData, setHistoryOrigin, getCurrentHistoryView, getHistoryFilter, setHistoryFilter } from '../state.js';
import { t, getLocaleTag } from '../i18n.js';
import { renderMapMarkers, refreshHistoryCurrentLocation } from '../ui/map.js';
import { updateHistoryBadge } from '../ui/badge.js';
import { showToast } from '../ui/toast.js';
import { compressPhoto, openPhotoViewer } from '../ui/photo.js';
import { subscribeHeading, getHeading, requestHeadingPermission } from '../ui/compass.js';
import { openCollectionDialogFor } from './collections.js';
import { openPlaceStoryCard } from '../ui/story-card.js';
import {
    getWeatherIconSvg,
    getLocationIconSvg,
    getTravelIconSvg,
    bearingDegrees,
    compassPoint,
    directionShort,
    directionName,
    arrowRotation,
    shortestPathRotation,
    distanceMeters,
    formatShortAddress,
    formatRelativeDate,
    formatStoryPlaceLabel,
    formatStoryPlaceAddress,
    formatStoryDateTime,
    formatTravelTime,
    formatDistanceKm,
    APPROX_DISTANCE_KM,
    describeMoment,
    shareLocation,
    showCopied,
    buildPlaceInfoRows,
    escapeHtml,
    PREDEFINED_TAGS,
    posMatchesFilter
} from '../utils.js';

/* ==========================================================================
   Internal: Share-Button Logik (List-View Action-Tray)
   ========================================================================== */
/* ==========================================================================
   Photos (R3): lazy thumbnail loading + explicit full-size fetch

   The <img> tag cannot send the bearer header, so images are fetched through
   authorizedFetch and shown via object URLs. Every URL is tracked and revoked
   when the list is re-rendered, and a single hidden file input serves all
   Add/Change actions.
   ========================================================================== */
const photoObjectUrls = new Set();
let thumbObserver = null;
let photoInput = null;
let photoUploadTarget = null;

function trackPhotoUrl(url) {
    photoObjectUrls.add(url);
    return url;
}

function revokePhotoUrls() {
    photoObjectUrls.forEach(url => URL.revokeObjectURL(url));
    photoObjectUrls.clear();
    if (thumbObserver) thumbObserver.disconnect();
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

function loadPhotoInto(img, userId, positionId, { thumb = false } = {}) {
    if (!img) return Promise.resolve();
    return apiFetchPhoto(userId, positionId, { thumb })
        .then(blob => {
            img.src = trackPhotoUrl(URL.createObjectURL(blob));
        })
        .catch(err => {
            console.warn('Could not load photo:', err);
        });
}

function observeThumbnail(img, userId, positionId) {
    const load = () => { loadPhotoInto(img, userId, positionId, { thumb: true }); };
    const observer = ensureThumbObserver();
    if (!observer) {
        load();
        return;
    }
    img._photoLoad = load;
    observer.observe(img);
}

function ensurePhotoInput() {
    if (photoInput) return photoInput;
    photoInput = document.createElement('input');
    photoInput.type = 'file';
    photoInput.accept = 'image/*';
    photoInput.className = 'photo-input';
    photoInput.setAttribute('aria-hidden', 'true');
    photoInput.tabIndex = -1;
    document.body.appendChild(photoInput);
    photoInput.addEventListener('change', () => {
        const file = photoInput.files && photoInput.files[0];
        photoInput.value = '';
        const target = photoUploadTarget;
        photoUploadTarget = null;
        if (!file || !target) return;
        const { pos, userId, card } = target;
        compressPhoto(file)
            .then(blob => apiUploadPhoto(userId, pos.id, blob))
            .then(updated => {
                pos.photoKey = updated.photoKey || null;
                rebuildHistoryCard(card, pos, userId);
            })
            .catch(err => {
                console.error('Photo upload failed:', err);
                const key = err && err.status === 413 ? 'errors.photoTooLarge' : 'errors.photoFailed';
                showToast(t(key), 'offline');
            });
    });
    return photoInput;
}

function pickPhotoFor(card, pos, userId, useCamera = false) {
    photoUploadTarget = { card, pos, userId };
    const input = ensurePhotoInput();
    // `capture` switches the file input to the camera; without it the normal
    // chooser (gallery/files) opens. Desktop browsers ignore it.
    if (useCamera) input.setAttribute('capture', 'environment');
    else input.removeAttribute('capture');
    input.click();
}

/* Fetch the full-size copy on demand and open it in the full-screen viewer. */
function openFullPhoto(trigger, userId, positionId) {
    if (!trigger || trigger.dataset.loading) return;
    trigger.dataset.loading = '1';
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
            delete trigger.dataset.loading;
        });
}

/* Replaces one card in place, keeping its position in the list, its expanded
   state and the active filter (the photo actions must not reset the scroll). */
function rebuildHistoryCard(card, pos, userId) {
    if (!card || !card.isConnected) return;
    const wasExpanded = card.classList.contains('expanded');
    const fresh = buildHistoryCard(pos, card._index, card._activeUserId, card._listContainer, card._deps);
    if (wasExpanded) fresh.classList.add('expanded');
    card.replaceWith(fresh);
    applyFilter(getHistoryFilter());
}

/* Opens the local 4:5 place story card for a saved History entry. */
function openPlaceStoryCardFor(pos, userId) {
    openPlaceStoryCard({
        userId,
        positionId: pos.id,
        address: formatStoryPlaceLabel(pos),
        subheading: formatStoryPlaceAddress(pos),
        dateLabel: formatStoryDateTime(pos.timestamp, pos.savedLocalTime),
        comment: String(pos.comment || '').trim(),
        weatherCode: (pos.weatherCode !== undefined && pos.weatherCode !== null) ? pos.weatherCode : null,
        temperature: pos.temperature !== undefined ? pos.temperature : null,
        elevation: pos.elevation !== undefined ? pos.elevation : null,
        latitude: Number(pos.latitude),
        longitude: Number(pos.longitude),
        hasPhoto: Boolean(pos.photoKey)
    });
}

/* Copy raw coordinates to the clipboard; fallback for browsers without the
   async clipboard API (desktop Firefox/embedded webviews). */
function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        let copied = false;
        try { copied = document.execCommand('copy'); } catch (e) { /* clipboard blocked */ }
        area.remove();
        if (copied) resolve();
        else reject(new Error('copy'));
    });
}

/* Share goes through the backend so the message carries a short, opaque link
   (POST /api/shares -> https://www.locate-me.net/s/<token>) instead of the place
   data. The button is locked while the request runs, so a double tap cannot
   create a second token. */
function handleShare(btn, lat, lon, address, moment, userId, positionId) {
    if (btn.dataset.busy) return;
    btn.dataset.busy = '1';
    apiCreateShare(userId, {
        kind: 'place',
        sourceId: positionId,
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
}

/* ==========================================================================
   Live Direction Arrows (heading-relative)

   Each card's arrow is rotated to where the entry lies RELATIVE TO WHERE THE
   PHONE IS POINTING: rotation = bearing + heading, with `heading` being the
   needle screen angle from the shared sensor source (js/ui/compass.js). This is
   the same feel as the Locate-page needle: turn the phone and the arrows sweep.
   (bearing alone is the true compass direction, shown as the letter.)

   Two independent inputs feed the arrows:
   - heading  (js/ui/compass.js)  -> changes `rotation` on every sensor event
   - origin   (gated GPS watcher) -> changes `bearing` when the user moved

   Battery notes:
   - The heading callback does no work while this page is hidden (the rotation
     pass is gated on the DOM visibility of #page-history), and the GPS watcher
     is stopped entirely on tab switch and on visibilitychange.
   - The GPS watcher only runs while the History tab is visible and rejects
     fixes that are inaccurate or do not represent real movement, so standing
     still never wakes the radio more than once.
   - Accepted fixes recompute the arrows LOCALLY from the data already loaded
     into this page - no backend request, no re-render.
   - Writes are coalesced into one requestAnimationFrame and skipped below a
     1 degree deadband, so a steady phone produces no DOM writes at all.
   ========================================================================== */

/* Gate for the GPS watcher: ignore fixes that are too fuzzy or too close to the
   origin we already used. Chosen so normal walking still refreshes the bearing
   (the letter/direction) without jittering while standing still. */
const LIVE_MIN_MOVE_M = 5;
const LIVE_MAX_ACCURACY_M = 100;
const LIVE_WATCH_OPTIONS = { enableHighAccuracy: false, maximumAge: 5000, timeout: 30000 };

/* Deadband for arrow rotations: below 1 degree the change is invisible, and
   skipping it keeps a still phone at zero style writes. */
const ARROW_DEADBAND_DEG = 1;

/* Within this radius the 8-point compass letter is meaningless and the arrow is
   dominated by GPS jitter, so the direction badge is hidden. Re-evaluated live
   from the movement-gated fix, so it appears again once the user walks away. */
const DIRECTION_MIN_DISTANCE_M = 50;

/* One record per rendered arrow. `rotation` is the accumulated (unwrapped)
   angle fed to the CSS transition, `bearing` the north-referenced direction. */
let directionArrows = [];
let headingUnsubscribe = null;
let liveWatchId = null;
let liveOrigin = null;
let arrowFrame = 0;
let visibilityHooked = false;
let liveInitialized = false;

/* The page's own visibility is read straight from the DOM instead of from a
   flag set by app.js: a missed or reordered lifecycle call then cannot freeze
   the arrows. */
function isHistoryPageVisible() {
    const page = document.getElementById('page-history');
    return !!page && !page.classList.contains('hidden');
}

/* rAF-coalesced write pass. Both the heading stream (fast) and the GPS gate
   (rare) end up here, so at most one style pass per animation frame happens. */
function scheduleArrowUpdate() {
    if (arrowFrame) return;
    arrowFrame = requestAnimationFrame(() => {
        arrowFrame = 0;
        applyArrowRotations();
    });
}

function applyArrowRotations() {
    // Hidden page: the elements still exist in the DOM, so without this guard a
    // 60 Hz sensor stream would keep writing transforms nobody can see.
    if (!isHistoryPageVisible() || directionArrows.length === 0) return;
    const heading = getHeading();

    for (const record of directionArrows) {
        if (record.hidden) continue;
        const target = arrowRotation(record.bearing, heading);
        if (isNaN(target)) continue;
        const next = shortestPathRotation(record.rotation, target);
        // Skip invisible changes, but always paint the very first value.
        if (record.rotation !== null && Math.abs(next - record.rotation) < ARROW_DEADBAND_DEG) continue;
        record.rotation = next;
        record.el.style.transform = `rotate(${next.toFixed(1)}deg)`;
    }
}

/* Registers the arrow of a freshly rendered card. `pos` is the stored entry,
   `bearing` the direction from the origin the card was rendered with.
   Deliberately O(1): the list render calls this once per card, so sweeping all
   arrows here would be quadratic on a long history. */
function registerDirectionArrow(card, pos, bearing) {
    const arrow = card.querySelector('.log-direction-arrow');
    if (!arrow || isNaN(bearing)) return;

    // A freshly created element has no computed transform yet, so this first
    // write cannot animate - no transition juggling needed.
    const rotation = shortestPathRotation(null, arrowRotation(bearing, getHeading()));
    arrow.style.transform = `rotate(${rotation.toFixed(1)}deg)`;
    const badge = arrow.closest('.log-card-direction');
    directionArrows.push({
        el: arrow,
        bearing,
        rotation,
        latitude: pos.latitude,
        longitude: pos.longitude,
        hidden: !!(badge && badge.classList.contains('hidden'))
    });
}

/* Drops the arrow references of a previous render (the list is about to be
   replaced). Deliberately does NOT touch the GPS watcher: the watcher's
   lifecycle belongs to onHistoryPageShown/onHistoryPageHidden, and pull-to-refresh
   re-renders while the watcher must keep running. */
function clearDirectionArrows() {
    directionArrows = [];
}

/* A new origin: recompute every bearing locally. The letters stay absolute but
   must still match the arrow, so they are re-derived here as well. The badge is
   hidden while the entry is within DIRECTION_MIN_DISTANCE_M and shown again once
   the user walks away, all from the same local fix (no backend request). */
function applyOrigin(latitude, longitude) {
    liveOrigin = { latitude, longitude };
    setHistoryOrigin(liveOrigin);
    refreshHistoryCurrentLocation();

    for (const record of directionArrows) {
        const bearing = bearingDegrees(latitude, longitude, record.latitude, record.longitude);
        if (isNaN(bearing)) continue;
        record.bearing = bearing;

        const badge = record.el.closest('.log-card-direction');
        if (!badge) continue;

        const distM = distanceMeters(latitude, longitude, record.latitude, record.longitude);
        record.hidden = !isNaN(distM) && distM < DIRECTION_MIN_DISTANCE_M;
        badge.classList.toggle('hidden', record.hidden);

        const compass = compassPoint(bearing);
        const label = compass ? t('history.directionTitle', { direction: directionName(compass) }) : '';
        const letters = badge.querySelector('span');
        if (letters) letters.textContent = directionShort(compass);
        if (label) {
            badge.setAttribute('title', label);
            badge.setAttribute('aria-label', label);
        }
    }
    scheduleArrowUpdate();
}

function shouldAcceptFix(latitude, longitude, accuracy) {
    if (typeof accuracy === 'number' && accuracy > LIVE_MAX_ACCURACY_M) return false;
    if (!liveOrigin) return true;
    return distanceMeters(liveOrigin.latitude, liveOrigin.longitude, latitude, longitude) >= LIVE_MIN_MOVE_M;
}

function onLiveFix(pos) {
    const { latitude, longitude, accuracy } = pos.coords;
    if (typeof latitude !== 'number' || typeof longitude !== 'number') return;
    if (!shouldAcceptFix(latitude, longitude, accuracy)) return;
    applyOrigin(latitude, longitude);
}

function startLiveWatch() {
    const list = document.getElementById('history-list');
    if (list) list.classList.add('is-live-directions');
    if (liveWatchId !== null || !navigator.geolocation) return;
    try {
        liveWatchId = navigator.geolocation.watchPosition(onLiveFix, () => {}, LIVE_WATCH_OPTIONS);
    } catch {
        liveWatchId = null;
    }
}

/* The is-live-directions class only exists while this page is the active,
   visible view — it gates `will-change: transform`, so it must be released
   together with the watcher (also on the early return, e.g. when geolocation
   is unavailable and no watch was ever started). */
function stopLiveWatch() {
    const list = document.getElementById('history-list');
    if (list) list.classList.remove('is-live-directions');
    if (liveWatchId === null) return;
    navigator.geolocation.clearWatch(liveWatchId);
    liveWatchId = null;
}

/* Hooked once: backgrounding the app must release the GPS radio, resuming must
   restore it (only while the History tab is the visible one). */
function hookVisibility() {
    if (visibilityHooked) return;
    visibilityHooked = true;
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            stopLiveWatch();
        } else if (isHistoryPageVisible()) {
            startLiveWatch();
        }
    });
}

/* The heading subscription is created once and kept for the app lifetime: the
   callback is a no-op while the History page is hidden (see applyArrowRotations),
   so returning to the tab is instant. */
function ensureHeadingSubscription() {
    if (!headingUnsubscribe) headingUnsubscribe = subscribeHeading(scheduleArrowUpdate);
}

/* Re-aim the arrows at the current heading, e.g. after returning to the tab. A
   frame scheduled before the tab was frozen can never fire while rAF is
   suspended, so drop it instead of letting it block all later updates. */
function catchUpArrows() {
    if (arrowFrame) {
        cancelAnimationFrame(arrowFrame);
        arrowFrame = 0;
    }
    scheduleArrowUpdate();
}

/* Called from app.js (and by our own nav hook) when the History tab is active. */
export function onHistoryPageShown() {
    hookVisibility();
    ensureHeadingSubscription();
    catchUpArrows();
    startLiveWatch();
}

export function onHistoryPageHidden() {
    stopLiveWatch();
}

/* Self-contained wiring: the History feature must not depend on app.js calling
   onHistoryPageShown() for it to work. Subscribe to the shared heading source at
   init and mirror the nav click to start/stop the GPS watcher. Everything here is
   idempotent with app.js's own lifecycle calls. */
function initHistoryLive() {
    if (liveInitialized) return;
    liveInitialized = true;
    hookVisibility();
    ensureHeadingSubscription();
    document.querySelectorAll('.nav-item').forEach(btn => {
        btn.addEventListener('click', () => {
            if (btn.getAttribute('data-target') === 'page-history') {
                // iOS: die Bewegungssensor-Permission muss synchron in der
                // User-Geste angefragt werden (No-op sonst; doppelte Anfragen
                // fängt compass.js ab).
                requestHeadingPermission();
                onHistoryPageShown();
            } else {
                onHistoryPageHidden();
            }
        });
    });
    if (isHistoryPageVisible()) {
        catchUpArrows();
        startLiveWatch();
    }
}

/* ==========================================================================
   Internal: Einzelne Log-Card bauen + Listener binden
   deps = { checkBackendStatus, origin } – origin = { latitude, longitude } of
   the current GPS fix (null without one) and basis for the direction badge.
   ========================================================================== */
function buildHistoryCard(pos, index, activeUserId, listContainer, deps) {
    const { checkBackendStatus, origin } = deps;
    const card = document.createElement('div');
    card.className = 'log-card';
    card.id = `log-card-${pos.id}`;
    // Daten am Card-Element halten – Filter liest direkt vom Card, nicht aus
    // einem parallelen Array (Index-Drift nach Refresh/Delete vermeiden)
    card._pos = pos;
    // Needed to rebuild this single card in place after a photo change.
    card._index = index;
    card._activeUserId = activeUserId;
    card._listContainer = listContainer;
    card._deps = deps;
    const hasPhoto = Boolean(pos.photoKey);

    // --- The moment: condition, temperature, UV and elevation in one line ---
    // Data comes from the position itself (no request); legacy rows without
    // weather data simply render no line.
    const weatherCode  = (pos.weatherCode !== undefined && pos.weatherCode !== null)
        ? parseInt(pos.weatherCode, 10) : null;
    const momentText   = describeMoment(pos);
    const momentHtml   = momentText
        ? `<div class="log-card-moment">${weatherCode !== null ? getWeatherIconSvg(weatherCode) : ''}<span>${escapeHtml(momentText)}</span></div>`
        : '';

    // --- Distanz (Header, vor dem Richtungs-Badge) ---
    // The header answers "how far and which way"; the travel row below keeps
    // the times only. Formatting is m/km so the chip stays short ("300 m").
    let distanceHtml = "";
    if (pos.distance !== undefined && pos.distance !== null && !isNaN(parseFloat(pos.distance))) {
        distanceHtml = `<span class="log-card-distance">${formatDistanceKm(pos.distance)}</span>`;
    }

    // --- Travel Times (walk / bike / drive) ---
    const travelModes = [
        { mode: 'walk',  label: t('travel.walk'),  minutes: pos.walkingTimeMinutes },
        { mode: 'bike',  label: t('travel.bike'),  minutes: pos.bikingTimeMinutes },
        { mode: 'drive', label: t('travel.drive'), minutes: pos.drivingTimeMinutes }
    ];
    const presentTravelModes = travelModes.filter(m =>
        m.minutes !== undefined && m.minutes !== null && !isNaN(parseFloat(m.minutes))
    );
    let travelTimesHtml = "";
    if (presentTravelModes.length > 0) {
        const travelDistanceKm = pos.distance !== undefined && pos.distance !== null && !isNaN(parseFloat(pos.distance))
            ? parseFloat(pos.distance) : null;
        // Same threshold (and the same >= boundary) as the distance chip in the
        // header, so chip and times always switch to approximations together.
        const compactTravelTimes = travelDistanceKm !== null && travelDistanceKm >= APPROX_DISTANCE_KM;
        const travelItemsHtml = presentTravelModes.map(m => `
            <span class="log-card-travel-item" title="${t('history.estimatedTime', { mode: m.label })}" aria-label="${t('history.timeAria', { mode: m.label, time: formatTravelTime(parseFloat(m.minutes)) })}">
                ${getTravelIconSvg(m.mode)}
                <span>${formatTravelTime(parseFloat(m.minutes), compactTravelTimes)}</span>
            </span>
        `).join("");
        travelTimesHtml = `<div class="log-card-travel-times">${travelItemsHtml}</div>`;
    }

    // Travel times only: the distance moved up into the card header.
    const travelRowHtml = travelTimesHtml !== ""
        ? `<div class="log-card-travel-row">${travelTimesHtml}</div>`
        : "";

    const dateFormatted      = formatRelativeDate(pos.timestamp, pos.savedLocalTime);
    const shortAddress       = formatShortAddress(pos);
    const locationIcon       = getLocationIconSvg(pos.osmCategory, pos.osmType);
    const fullAddressForTitle = pos.displayName || t('common.noDetailedAddress');

    // Accuracy is a trust signal about the pin, not a place description, so it
    // stays out of the moment sentence. It sits next to the copyable coordinates
    // pill whenever the entry carries it; poor fixes (> 30 m) get the amber tone.
    const parsedAccuracy = (pos.accuracy !== undefined && pos.accuracy !== null)
        ? parseFloat(pos.accuracy) : NaN;
    const hasAccuracy = Number.isFinite(parsedAccuracy);
    const hasPoorAccuracy = hasAccuracy && parsedAccuracy > 30;
    const roundedAccuracy = hasAccuracy ? Math.round(parsedAccuracy) : null;

    // --- Direction from the current position ---
    // Origin is the same GPS fix the backend used for `distance`/travel times,
    // so arrow, letters and distance chip all describe one and the same move.
    // Omitted entirely when there is no fix (GPS denied/unavailable). Within
    // DIRECTION_MIN_DISTANCE_M the badge is rendered but hidden (the 8-point
    // letter is meaningless there); applyOrigin() re-evaluates that live as the
    // user moves, so it reappears once they walk away.
    // The arrow carries NO inline rotation: registerDirectionArrow() paints it
    // from bearing + needle heading so it keeps tracking while the page is open.
    // The letters stay absolute (true compass direction) by design.
    const bearing = origin ? bearingDegrees(origin.latitude, origin.longitude, pos.latitude, pos.longitude) : NaN;
    const compass = compassPoint(bearing);
    const originDistanceM = origin
        ? distanceMeters(origin.latitude, origin.longitude, pos.latitude, pos.longitude)
        : NaN;
    const near = !isNaN(originDistanceM) && originDistanceM < DIRECTION_MIN_DISTANCE_M;
    const directionLabel = compass ? t('history.directionTitle', { direction: directionName(compass) }) : '';
    const directionHtml = compass
        ? `<span class="log-card-direction${near ? ' hidden' : ''}" title="${directionLabel}" aria-label="${directionLabel}">
            <svg class="log-direction-arrow" style="stroke: var(--text-muted);" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="12 2 20 21 12 17 4 21"></polygon>
            </svg>
            <span>${directionShort(compass)}</span>
        </span>`
        : '';

    const tagHtml = pos.tag
        ? `<span class="log-card-tag" title="${escapeHtml(t('history.tagTitle', { tag: pos.tag }))}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.83z"></path>
                <line x1="7" y1="7" x2="7.01" y2="7"></line>
            </svg>
            ${escapeHtml(pos.tag)}
        </span>`
        : '';

    const commentHtml = (pos.comment && pos.comment.trim() !== '')
        ? `<div class="log-card-comment">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
            </svg>
            <span>${escapeHtml(pos.comment)}</span>
        </div>`
        : '';

    // Shown next to the coordinates pill whenever the entry has accuracy data;
    // amber only for a poor fix (> 30 m), muted for a normal fix.
    const accuracyHtml = hasAccuracy
        ? `<span class="log-card-accuracy-badge${hasPoorAccuracy ? ' log-card-accuracy-badge--low' : ''}">
                <svg class="log-accuracy-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="7"></circle>
                    <line x1="12" y1="1" x2="12" y2="4"></line>
                    <line x1="12" y1="20" x2="12" y2="23"></line>
                    <line x1="1" y1="12" x2="4" y2="12"></line>
                    <line x1="20" y1="12" x2="23" y2="12"></line>
                </svg>
                <span>±${roundedAccuracy}m</span>
            </span>`
        : '';

    // Coordinates: muted GPS line in the accordion details (satellite glyph +
    // raw lat/lon at 4 decimals ≈ 11 m). Tapping copies the plain pair.
    const coordsValue = (typeof pos.latitude === 'number' && typeof pos.longitude === 'number')
        ? `${pos.latitude.toFixed(4)}, ${pos.longitude.toFixed(4)}`
        : '';
    const coordsHtml = coordsValue
        ? `<button type="button" class="log-card-coords btn-copy-coords"
                   data-copy="${coordsValue}"
                   title="${escapeHtml(t('history.copyCoords'))}"
                   aria-label="${escapeHtml(t('history.copyCoords'))}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="9" y="9" width="6" height="6" rx="1.5"></rect>
                <path d="M4 12h5"></path>
                <path d="M15 12h5"></path>
                <path d="M12 4v5"></path>
            </svg>
            <span>${coordsValue}</span>
            <svg class="log-card-copy-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="9" y="9" width="11" height="11" rx="2"></rect>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
        </button>`
        : '';

    // Contact details of a place the user picked from "Places around me" —
    // snapshotted on the position at save time. Empty for a plain GPS save, so
    // those cards render exactly as before.
    const placeDetailsRows = buildPlaceInfoRows(pos);
    const placeDetailsHtml = placeDetailsRows
        ? `<div class="log-card-place-details">${placeDetailsRows}</div>`
        : '';

    // Photo: a 60 px thumbnail button in the collapsed tile opens the
    // full-screen photo; the expanded tray carries only the photo actions
    // (Take photo / Choose photo, plus Remove when there is one), so no image
    // space is reserved inside the tile.
    const photoThumbHtml = hasPhoto
        ? `<button type="button" class="log-card-thumb" aria-label="${t('photo.view')}"><img class="log-card-thumb-img" alt=""></button>`
        : '';
    const photoActionsHtml = `<div class="log-card-action-group log-card-photo-group" role="group"
            aria-labelledby="history-photo-group-label-${pos.id}">
            <span class="log-card-group-label" id="history-photo-group-label-${pos.id}">${escapeHtml(t('history.groupPhoto'))}</span>
            <div class="log-card-photo-actions">
                <button type="button" class="log-card-action-pill photo-camera-btn btn-photo-take"
                        aria-label="${escapeHtml(t('photo.take'))}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
                        <circle cx="12" cy="13" r="4"></circle>
                    </svg>
                    <span>${escapeHtml(t('history.photoTake'))}</span>
                </button>
                <button type="button" class="log-card-action-pill btn-photo-choose"
                        aria-label="${escapeHtml(t('photo.choose'))}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <rect x="3" y="3" width="18" height="18" rx="3"></rect>
                        <circle cx="8.5" cy="8.5" r="1.5"></circle>
                        <path d="M21 15l-5-5L5 21"></path>
                    </svg>
                    <span>${escapeHtml(t('history.photoChoose'))}</span>
                </button>
                ${hasPhoto ? `<button type="button" class="log-card-action-pill log-card-action-pill--danger btn-remove-photo"
                        aria-label="${escapeHtml(t('photo.remove'))}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                    <span>${escapeHtml(t('history.photoRemove'))}</span>
                </button>` : ''}
            </div>
        </div>`;
    const collectionActionHtml = `<div class="log-card-action-group log-card-create-group" role="group"
            aria-labelledby="history-create-group-label-${pos.id}">
            <span class="log-card-group-label" id="history-create-group-label-${pos.id}">${escapeHtml(t('history.groupCreate'))}</span>
            <div class="log-card-collection-actions">
                <button type="button" class="log-card-action-pill btn-add-collection">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                    </svg>
                    <span>${escapeHtml(t('collections.addToCollection'))}</span>
                </button>
                <button type="button" class="log-card-action-pill btn-place-story-card">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <rect x="3" y="3" width="18" height="18" rx="3"></rect>
                        <circle cx="8.5" cy="8.5" r="1.5"></circle>
                        <path d="M21 15l-5-5L5 21"></path>
                    </svg>
                    <span>${escapeHtml(t('history.storyCard'))}</span>
                </button>
            </div>
        </div>`;

    card.innerHTML = `
        <div class="log-card-clickable-area">
            <div class="log-card-header">
                <div>
                    <span class="log-card-id">#${index + 1}</span>
                    <span style="margin-left: 6px;">${dateFormatted}</span>${tagHtml}
                </div>
                <div class="log-card-meta">
                    ${distanceHtml}
                    ${directionHtml}
                </div>
            </div>
            <div class="log-card-body">
                <div class="log-card-body-main">
                    <div class="log-card-address address-container" title="${escapeHtml(fullAddressForTitle)}">
                        ${locationIcon}
                        <span>${escapeHtml(shortAddress)}</span>
                    </div>
                    ${momentHtml}
                    ${commentHtml}
                </div>
                ${photoThumbHtml}
            </div>
            ${travelRowHtml}
        </div>
        <div class="log-card-action-tray">
            <div class="log-card-action-tray-inner">
                <div class="log-card-details">
                    ${placeDetailsHtml}
                    <div class="log-card-details-gps">
                        ${coordsHtml}
                        ${accuracyHtml}
                    </div>
                    <div class="log-card-action-groups${(placeDetailsHtml || coordsHtml || accuracyHtml) ? ' log-card-action-groups--after-info' : ''}">
                        ${photoActionsHtml}
                        ${collectionActionHtml}
                    </div>
                </div>
                <div class="log-card-tray-actions">
                    <a href="https://www.google.com/maps/search/?api=1&query=${pos.latitude},${pos.longitude}"
                       target="_blank"
                       rel="noopener"
                       class="tray-action-btn btn-action-maps">
                        <svg class="action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
                            <circle cx="12" cy="10" r="3"></circle>
                        </svg>
                        ${t('history.maps')}
                    </a>
                    <button class="tray-action-btn btn-action-share"
                            data-lat="${pos.latitude}"
                            data-lon="${pos.longitude}"
                            data-address="${escapeHtml(shortAddress)}"
                            data-moment="${escapeHtml(momentText)}">
                        <svg class="action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="18" cy="5" r="3"></circle>
                            <circle cx="6" cy="12" r="3"></circle>
                            <circle cx="18" cy="19" r="3"></circle>
                            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
                        </svg>
                        ${t('history.share')}
                    </button>
                    <button class="tray-action-btn btn-action-delete" data-id="${pos.id}">
                        <svg class="action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="3 6 5 6 21 6"></polyline>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                        </svg>
                        ${t('history.delete')}
                    </button>
                </div>
            </div>
        </div>
    `;

    // --- Accordion Toggle ---
    card.querySelector('.log-card-clickable-area').addEventListener('click', () => {
        const isExpanded = card.classList.contains('expanded');
        document.querySelectorAll('.log-card.expanded').forEach(c => {
            if (c !== card) c.classList.remove('expanded');
        });
        card.classList.toggle('expanded', !isExpanded);
    });

    // --- Photo (R3) ---
    if (hasPhoto) {
        const thumbImg = card.querySelector('.log-card-thumb-img');
        const thumbBtn = card.querySelector('.log-card-thumb');
        if (thumbImg) observeThumbnail(thumbImg, activeUserId, pos.id);
        thumbBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            openFullPhoto(thumbBtn, activeUserId, pos.id);
        });
        card.querySelector('.btn-remove-photo')?.addEventListener('click', (e) => {
            e.stopPropagation();
            apiDeletePhoto(activeUserId, pos.id)
                .then(() => {
                    pos.photoKey = null;
                    rebuildHistoryCard(card, pos, activeUserId);
                })
                .catch(err => {
                    console.error('Photo delete failed:', err);
                    showToast(t('errors.photoFailed'), 'offline');
                });
        });
    }
    card.querySelector('.btn-photo-take')?.addEventListener('click', (e) => {
        e.stopPropagation();
        pickPhotoFor(card, pos, activeUserId, true);
    });
    card.querySelector('.btn-photo-choose')?.addEventListener('click', (e) => {
        e.stopPropagation();
        pickPhotoFor(card, pos, activeUserId, false);
    });

    // --- Collections: assign this stop from the expanded details ---
    card.querySelector('.btn-add-collection')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openCollectionDialogFor(pos, activeUserId);
    });

    // --- Place story card (local 4:5 image) ---
    card.querySelector('.btn-place-story-card')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openPlaceStoryCardFor(pos, activeUserId);
    });

    // --- Coordinates: copy raw lat/lon pair ---
    const copyCoordsBtn = card.querySelector('.btn-copy-coords');
    if (copyCoordsBtn) {
        copyCoordsBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            copyTextToClipboard(copyCoordsBtn.getAttribute('data-copy') || '')
                .then(() => showCopied(copyCoordsBtn))
                .catch(() => showToast(t('history.copyFailed'), 'offline'));
        });
    }

    // --- Maps Link: stopPropagation ---
    card.querySelector('.btn-action-maps').addEventListener('click', e => e.stopPropagation());

    // --- Share Button ---
    const shareBtn = card.querySelector('.btn-action-share');
    shareBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const lat     = shareBtn.getAttribute('data-lat');
        const lon     = shareBtn.getAttribute('data-lon');
        const address = shareBtn.getAttribute('data-address');
        const moment  = shareBtn.getAttribute('data-moment');

        handleShare(shareBtn, lat, lon, address, moment, activeUserId, pos.id);
    });

    // --- Delete Button ---
    const deleteBtn = card.querySelector('.btn-action-delete');
    deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetId = deleteBtn.getAttribute('data-id');
        if (!targetId) return;

        apiDeletePosition(activeUserId, targetId)
            .then(() => {
                card.classList.add('card-leave-animate');
                card.addEventListener('animationend', () => {
                    const monthGroup = card.closest('.history-month-group');
                    card.remove();
                    if (monthGroup && !monthGroup.querySelector('.log-card')) {
                        monthGroup.remove();
                    }
                    const remainingCards = listContainer.querySelectorAll('.log-card');
                    remainingCards.forEach((remainingCard, i) => {
                        const idSpan = remainingCard.querySelector('.log-card-id');
                        if (idSpan) idSpan.textContent = `#${i + 1}`;
                    });
                    updateHistoryBadge(remainingCards.length);

                    // The available tag chips follow the remaining entries. If
                    // the active tag disappeared with the deleted card, drop the
                    // filter so the remaining cards are not left hidden.
                    const remainingTags = usedHistoryTags(
                        [...remainingCards].map(remainingCard => remainingCard._pos));
                    renderHistoryTagChips(remainingTags);

                    if (remainingCards.length === 0) {
                        listContainer.innerHTML = `<div style="text-align:center; width:100%; color:var(--text-muted); font-size:0.9rem; padding:20px 0;">${t('history.noLocations', { userId: activeUserId })}</div>`;
                    } else {
                        const activeTag = getHistoryFilter().tag;
                        if (activeTag && !remainingTags.some(tag => tag.toLowerCase() === activeTag.toLowerCase())) {
                            resetSearchBar();
                            applyFilter({ tag: '', text: '' });
                        } else {
                            applyFilter(getHistoryFilter());
                        }
                    }
                });
                checkBackendStatus();
            })
            .catch(err => {
                if (err && err.status === 429) {
                    alert(t('errors.tooManyRequests'));
                } else {
                    alert(t('history.errorRemoving', { message: err.message }));
                }
                checkBackendStatus();
            });
    });

    // Hand the arrow to the live-rotation engine (no-op without an origin).
    if (directionHtml) registerDirectionArrow(card, pos, bearing);

    return card;
}

/* ==========================================================================
   Pull-to-Refresh
   ========================================================================== */
const PTR_THRESHOLD    = 72;
const PTR_MAX_PULL     = 96;
const PTR_INDICATOR_ID = 'ptr-indicator';

function ensurePtrIndicator() {
    if (document.getElementById(PTR_INDICATOR_ID)) return;
    const el = document.createElement('div');
    el.id = PTR_INDICATOR_ID;
    el.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
             stroke-linecap="round" stroke-linejoin="round">
            <line x1="12" y1="4" x2="12" y2="20"></line>
            <polyline points="6 14 12 20 18 14"></polyline>
        </svg>`;
    const list = document.getElementById('history-list');
    list.parentNode.insertBefore(el, list);
}

function initPullToRefresh(deps) {
    const page      = document.getElementById('page-history');
    const list      = document.getElementById('history-list');
    const indicator = document.getElementById(PTR_INDICATOR_ID);

    let startY     = 0;
    let pulling    = false;
    let refreshing = false;

    function setIndicatorProgress(pullY) {
        const ratio   = Math.min(pullY / PTR_THRESHOLD, 1);
        const clamped = Math.min(pullY, PTR_MAX_PULL);
        indicator.style.height  = `${clamped * 0.6}px`;
        indicator.style.opacity = `${ratio}`;
        indicator.querySelector('svg').style.transform = `rotate(${ratio * 360}deg)`;
    }

    function resetIndicator() {
        indicator.style.height  = '0px';
        indicator.style.opacity = '0';
        indicator.classList.remove('ptr-spinning');
        indicator.querySelector('svg').style.transform = 'rotate(0deg)';
    }

    function triggerRefresh() {
        refreshing = true;
        indicator.style.opacity = '0';
        indicator.style.height  = '0px';

        fetchAndRenderHistory(deps);

        setTimeout(() => {
            resetIndicator();
            refreshing = false;
        }, 800);
    }

    page.addEventListener('touchstart', (e) => {
        // Map/Collections-Views: Pull-to-Refresh aus, damit Pinch-Zoom/Pan der
        // Leaflet-Karte oder das Scrollen der Sammlungen keinen Reload auslöst.
        // In der List-View bleibt PTR aktiv.
        if (getCurrentHistoryView() !== 'list') return;
        if (refreshing) return;
        if (list.scrollTop > 0) return;
        startY  = e.touches[0].clientY;
        pulling = true;
    }, { passive: true });

    page.addEventListener('touchmove', (e) => {
        if (getCurrentHistoryView() !== 'list') return;
        if (!pulling || refreshing) return;
        const pullY = e.touches[0].clientY - startY;
        if (pullY <= 0) { pulling = false; return; }
        setIndicatorProgress(pullY);
    }, { passive: true });

    page.addEventListener('touchend', (e) => {
        if (!pulling || refreshing) return;
        pulling = false;
        const pullY = e.changedTouches[0].clientY - startY;
        if (pullY >= PTR_THRESHOLD) {
            triggerRefresh();
        } else {
            resetIndicator();
        }
    }, { passive: true });
}

/* ==========================================================================
   Skeleton Loader – sofortiges visuelles Feedback vor dem API-Call
   ========================================================================== */
function buildSkeletonCard() {
    const card = document.createElement('div');
    card.className = 'skeleton-card';
    card.innerHTML = `
        <div class="skeleton-card-header">
            <div class="skel skel-id"></div>
            <div class="skel skel-badge"></div>
        </div>
        <div class="skeleton-card-body">
            <div class="skel skel-address-line"></div>
            <div class="skel skel-address-line skel-address-short"></div>
            <div class="skel skel-moment"></div>
        </div>
    `;
    return card;
}

export function showHistorySkeleton() {
    const listContainer = document.getElementById('history-list');
    if (!listContainer) return;
    listContainer.innerHTML = '';
    for (let i = 0; i < 4; i++) {
        listContainer.appendChild(buildSkeletonCard());
    }
}

/* ==========================================================================
   Month grouping for the History list
   Uses the same local save date as the card header (savedLocalTime first,
   timestamp fallback for legacy rows) so a card always lands in the month it
   visibly belongs to. Labels use Intl in the active app language.
   ========================================================================== */
function historyMonthInfo(pos) {
    if (pos && typeof pos.savedLocalTime === 'string') {
        const match = pos.savedLocalTime.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (match) {
            const localDate = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
            if (!isNaN(localDate.getTime())) {
                return { key: `${match[1]}-${match[2]}`, date: localDate };
            }
        }
    }
    const date = pos && pos.timestamp ? new Date(pos.timestamp) : null;
    if (!date || isNaN(date.getTime())) return { key: 'unknown', date: null };
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    return { key: `${year}-${month}`, date };
}

function historyMonthLabel(monthInfo) {
    if (!monthInfo || !monthInfo.date) return t('date.unknown');
    const locale = getLocaleTag();
    const label = monthInfo.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
}

function createHistoryMonthGroup(monthInfo) {
    const group = document.createElement('section');
    group.className = 'history-month-group';
    group.dataset.monthKey = monthInfo.key;

    const separator = document.createElement('div');
    separator.className = 'history-month-separator';

    const pill = document.createElement('span');
    pill.className = 'history-month-pill';
    pill.textContent = historyMonthLabel(monthInfo);

    separator.appendChild(pill);
    group.appendChild(separator);
    return group;
}

/* ==========================================================================
   Search / Filter
   Kombiniert einen Tag (exakte Single-Select-Chips wie im Locate-Save-Screen)
   mit einem Textterm über Adresse/Kommentar:
   - Tag UND Text gesetzt  -> AND-Filter (Tag muss passen UND Adresse/Kommentar)
   - nur Tag / nur Text    -> Filter auf das gesetzte Kriterium allein
   Das Match-Prädikat liegt zentral in utils.js (posMatchesFilter) und wird vom
   Map-View identisch über den State (getHistoryFilter) angewandt.
   ========================================================================== */
function applyFilter(filter) {
    const cards = document.querySelectorAll('#history-list .log-card');
    let visibleCount = 0;
    cards.forEach(card => {
        const matches = posMatchesFilter(card._pos, filter);
        card.classList.toggle('hidden', !matches);
        if (matches) visibleCount++;
    });

    document.querySelectorAll('#history-list .history-month-group').forEach(group => {
        const hasVisible = [...group.querySelectorAll('.log-card')]
            .some(card => !card.classList.contains('hidden'));
        group.classList.toggle('hidden', !hasVisible);
    });

    const noResult = document.getElementById('history-no-results');
    if (noResult) noResult.classList.toggle('hidden', visibleCount !== 0);
}

function getSelectedHistoryTag() {
    const tagsEl = document.getElementById('history-filter-tags');
    if (!tagsEl) return '';
    const selected = tagsEl.querySelector('.tag-chip--selected');
    return selected ? selected.getAttribute('data-tag') : '';
}

/**
 * Distinct tags actually present on the loaded positions, in the saver's
 * canonical order (PREDEFINED_TAGS), followed by legacy/custom tags sorted
 * alphabetically. Comparison is case-insensitive; predefined values keep their
 * canonical upper-case spelling (a legacy "home" row shows as HOME), unknown
 * values are shown exactly as stored.
 */
function usedHistoryTags(data) {
    const byKey = new Map();
    (data || []).forEach(pos => {
        const raw = String((pos && pos.tag) || '').trim();
        if (!raw) return;
        const canonical = PREDEFINED_TAGS.find(tag => tag.toLowerCase() === raw.toLowerCase()) || raw;
        if (!byKey.has(canonical.toLowerCase())) byKey.set(canonical.toLowerCase(), canonical);
    });

    const predefined = PREDEFINED_TAGS.filter(tag => byKey.has(tag.toLowerCase()));
    const extra = [...byKey.values()]
        .filter(tag => !PREDEFINED_TAGS.some(predefinedTag => predefinedTag.toLowerCase() === tag.toLowerCase()))
        .sort((a, b) => a.localeCompare(b));
    return predefined.concat(extra);
}

/**
 * Rebuilds the tag chips from `tags` and hides the whole TAG row when the
 * loaded entries carry none. A selection that still exists survives the
 * rebuild (used after a deletion); a normal fetch calls resetSearchBar()
 * afterwards, which clears it as before.
 */
function renderHistoryTagChips(tags) {
    const tagsEl = document.getElementById('history-filter-tags');
    if (!tagsEl) return;

    const selected = getSelectedHistoryTag().toLowerCase();
    tagsEl.innerHTML = '';
    tags.forEach(tag => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'tag-chip';
        chip.setAttribute('data-tag', tag);
        chip.textContent = tag;
        if (selected && tag.toLowerCase() === selected) {
            chip.classList.add('tag-chip--selected');
        }
        tagsEl.appendChild(chip);
    });

    const row = document.getElementById('history-filter-tag-row');
    if (row) row.classList.toggle('hidden', tags.length === 0);
}

function ensureSearchBar() {
    if (document.getElementById('history-search-bar')) return;

    // Aufklappbarer Filter (Disclosure), optisch identisch zum Locate
    // "Tag & Comment"-Block (.save-options): kompakt eingeklappt mit Summary,
    // erweitert zeigt Tag-Chips + Adresse/Kommentar-Eingabe.
    const bar = document.createElement('div');
    bar.id = 'history-search-bar';
    bar.className = 'history-search-bar save-options';
    bar.innerHTML = `
        <div class="history-filter-header">
            <button id="history-filter-toggle" class="save-options-toggle" type="button" aria-expanded="false">
                <svg class="save-options-toggle-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                     stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
                </svg>
                <span class="save-options-toggle-label">${t('history.filter')}</span>
                <svg class="save-options-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                     stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
            </button>
            <button id="history-filter-clear" class="history-filter-clear hidden" type="button"
                    aria-label="${t('history.clearFilters')}">
                <span id="history-filter-summary" class="history-filter-clear-text"></span>
                <svg class="history-filter-clear-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                     stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
            </button>
        </div>
        <div class="save-options-body">
            <div class="save-options-inner">
                <div class="save-options-row" id="history-filter-tag-row">
                    <span class="label">${t('label.tag')}</span>
                    <div id="history-filter-tags" class="tag-chips"></div>
                </div>
                <div class="save-options-row">
                    <span class="label">${t('history.addressComment')}</span>
                    <div class="history-search-input-wrapper">
                        <svg class="history-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                             stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="11" cy="11" r="8"></circle>
                            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                        </svg>
                        <input id="history-search-input" class="history-search-input"
                               type="search" placeholder="${t('history.filterPlaceholder')}" autocomplete="off">
                        <button id="history-search-clear" class="history-search-clear hidden" aria-label="${t('history.clearFilter')}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
                                 stroke-linecap="round" stroke-linejoin="round">
                                <line x1="18" y1="6" x2="6" y2="18"></line>
                                <line x1="6" y1="6" x2="18" y2="18"></line>
                            </svg>
                        </button>
                    </div>
                </div>
            </div>
            <div id="history-no-results" class="history-no-results hidden">${t('history.noMatches')}</div>
        </div>
    `;

    const list = document.getElementById('history-list');
    list.parentNode.insertBefore(bar, list);

    const toggle      = bar.querySelector('#history-filter-toggle');
    const input       = bar.querySelector('#history-search-input');
    const clearBtn    = bar.querySelector('#history-search-clear');
    const tagsEl      = bar.querySelector('#history-filter-tags');
    const clearAll    = bar.querySelector('#history-filter-clear');
    const summaryText = bar.querySelector('#history-filter-summary');

    // Disclosure: auf-/zuklappen (gleiche Logik wie Locate save-options)
    toggle.addEventListener('click', () => {
        const expanded = toggle.getAttribute('aria-expanded') === 'true';
        toggle.setAttribute('aria-expanded', expanded ? 'false' : 'true');
        bar.classList.toggle('expanded', !expanded);
    });

    // Tag-Chips (Single-Select wie im Locate-Save-Screen): aktiven Chip
    // erneut antippen, um den Tag-Filter zu entfernen. Die Chips selbst werden
    // aus den tatsächlich gesetzten Tags der geladenen Einträge erzeugt
    // (renderHistoryTagChips), nicht aus der vollständigen Tag-Liste.

    // Liest die UI-Steuerungen aus, schreibt sie in den State (Map-View liest
    // denselben State), wendet den Filter an und aktualisiert die Summary.
    const syncFromControls = () => {
        const tag  = getSelectedHistoryTag();
        const text = input.value.trim();
        setHistoryFilter({ tag, text });
        applyFilter({ tag, text });
        clearBtn.classList.toggle('hidden', text === '');

        const parts = [];
        if (tag) parts.push(tag);
        if (text) parts.push(text);
        const active = parts.join(' \u00B7 ');
        summaryText.textContent = active;
        // Der eingeklappte Header zeigt den aktiven Filter selbst als Reset-Chip:
        // nur sichtbar, wenn überhaupt etwas gefiltert wird.
        clearAll.classList.toggle('hidden', parts.length === 0);
        if (parts.length > 0) clearAll.setAttribute('title', active);
        else clearAll.removeAttribute('title');
    };

    // Tag UND Text in einem Schritt entfernen (Reset-Chip im Header). Der
    // Auf-/Zuklapp-Zustand des Disclosures bleibt dabei unangetastet.
    const clearAllFilters = () => {
        tagsEl.querySelectorAll('.tag-chip--selected').forEach(c => c.classList.remove('tag-chip--selected'));
        input.value = '';
        clearBtn.classList.add('hidden');
        syncFromControls();
    };

    tagsEl.addEventListener('click', (e) => {
        const chip = e.target.closest('.tag-chip');
        if (!chip) return;
        const wasSelected = chip.classList.contains('tag-chip--selected');
        tagsEl.querySelectorAll('.tag-chip--selected').forEach(c => c.classList.remove('tag-chip--selected'));
        if (!wasSelected) chip.classList.add('tag-chip--selected');
        syncFromControls();
    });

    input.addEventListener('input', syncFromControls);

    clearBtn.addEventListener('click', () => {
        input.value = '';
        clearBtn.classList.add('hidden');
        syncFromControls();
        input.focus();
    });

    clearAll.addEventListener('click', clearAllFilters);
}

function resetSearchBar() {
    // Filter beim Reload leeren, damit kein alter Tag/Text weiter filtert
    const input     = document.getElementById('history-search-input');
    const clearBtn  = document.getElementById('history-search-clear');
    const tagsEl    = document.getElementById('history-filter-tags');
    const noResults = document.getElementById('history-no-results');
    const clearAll  = document.getElementById('history-filter-clear');
    const summary   = document.getElementById('history-filter-summary');
    if (input)    { input.value = ''; }
    if (clearBtn) { clearBtn.classList.add('hidden'); }
    if (tagsEl) {
        tagsEl.querySelectorAll('.tag-chip--selected').forEach(c => c.classList.remove('tag-chip--selected'));
    }
    if (noResults) { noResults.classList.add('hidden'); }
    if (summary)   { summary.textContent = ''; }
    if (clearAll)  { clearAll.classList.add('hidden'); clearAll.removeAttribute('title'); }
    setHistoryFilter({ tag: '', text: '' });
}

/* ==========================================================================
   Offline-Banner – zeigt an, dass die History aus dem SW-Cache stammt
   (X-LocateMe-Cache-Header), nicht vom Backend.
   ========================================================================== */
const OFFLINE_BANNER_ID = 'offline-banner';

function ensureOfflineBanner() {
    if (document.getElementById(OFFLINE_BANNER_ID)) return;
    const page = document.getElementById('page-history');
    if (!page) return;
    const banner = document.createElement('div');
    banner.id = OFFLINE_BANNER_ID;
    banner.className = 'offline-banner hidden';
    banner.setAttribute('role', 'status');
    banner.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round">
            <path d="M1 1l22 22"></path>
            <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"></path>
            <path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"></path>
            <path d="M10.71 5.05A16 16 0 0 1 22.58 9"></path>
            <path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"></path>
            <path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path>
            <line x1="12" y1="20" x2="12.01" y2="20"></line>
        </svg>
        <span>${t('history.offlineCached')}</span>`;
    page.insertBefore(banner, page.firstChild);
}

function setOfflineBanner(show) {
    const banner = document.getElementById(OFFLINE_BANNER_ID);
    if (banner) banner.classList.toggle('hidden', !show);
}

/* ==========================================================================
   fetchAndRenderHistory – Haupt-Einstiegspunkt, wird beim Tab-Wechsel aufgerufen
   deps = { getActiveUserId, checkBackendStatus }
   ========================================================================== */
export function fetchAndRenderHistory(deps) {
    const { getActiveUserId, checkBackendStatus } = deps;
    const listContainer = document.getElementById('history-list');

    // PTR + Indicator einmalig initialisieren
    ensurePtrIndicator();
    if (!listContainer.dataset.ptrReady) {
        initPullToRefresh(deps);
        listContainer.dataset.ptrReady = 'true';
    }

    // Skeleton wurde bereits von app.js gesetzt – nur sicherstellen falls
    // fetchAndRenderHistory direkt aufgerufen wird (z.B. Pull-to-Refresh)
    if (!listContainer.querySelector('.skeleton-card')) {
        showHistorySkeleton();
    }

    const activeUserId = getActiveUserId();

    const fetchWithCoords = (lat, lon) => {
        ensureOfflineBanner();
        // The fix doubles as the reference point for the direction badge, so it
        // is kept alongside the request (null when the fetch runs without one).
        const origin = lat !== null && lon !== null ? { latitude: lat, longitude: lon } : null;
        setHistoryOrigin(origin);
        apiGetPositionsWithMeta(activeUserId, lat, lon)
            .then(({ data, fromCache }) => {
                setOfflineBanner(fromCache);
                listContainer.innerHTML = "";
                // Object URLs of the previous render's photos become invalid here.
                revokePhotoUrls();
                // The cards are about to be replaced: drop the arrow references
                // of the previous render so the heading stream cannot touch
                // detached elements.
                clearDirectionArrows();

                if (!data || !Array.isArray(data) || data.length === 0) {
                    listContainer.innerHTML = `<div style="text-align:center; width:100%; color:var(--text-muted); font-size:0.9rem; padding:20px 0;">${t('history.noLocations', { userId: activeUserId })}</div>`;
                    updateHistoryBadge(0);
                    setHistoryMapData([]);
                    // A bar created by an earlier render must not keep stale chips.
                    renderHistoryTagChips([]);
                    resetSearchBar();
                    return;
                }

                updateHistoryBadge(data.length);
                setHistoryMapData(data);

                if (getCurrentHistoryView() === 'map') {
                    renderMapMarkers();
                }

                let currentMonthGroup = null;
                let currentMonthKey = null;
                data.forEach((pos, index) => {
                    try {
                        if (!pos || pos.id === undefined) return;
                        const card = buildHistoryCard(pos, index, activeUserId, listContainer, { checkBackendStatus, origin });
                        const monthInfo = historyMonthInfo(pos);
                        if (!currentMonthGroup || monthInfo.key !== currentMonthKey) {
                            currentMonthGroup = createHistoryMonthGroup(monthInfo);
                            currentMonthKey = monthInfo.key;
                            listContainer.appendChild(currentMonthGroup);
                        }
                        currentMonthGroup.appendChild(card);
                    } catch (itemError) {
                        console.error("Skipped rendering corrupted log item:", pos, itemError);
                    }
                });

                // Suchfeld einmalig anlegen; Tag-Chips nur für tatsächlich
                // gesetzte Tags, Term nach Reload zurücksetzen.
                ensureSearchBar();
                renderHistoryTagChips(usedHistoryTags(data));
                resetSearchBar();

                // Seed the live origin with the fix this render used, so the
                // movement gate can measure real displacement from here on.
                if (origin) liveOrigin = origin;

                checkBackendStatus();
            })
            .catch(err => {
                setOfflineBanner(false);
                if (err && err.status === 429) {
                    listContainer.innerHTML = `<div style="text-align:center; width:100%; color:var(--text-muted); font-size:0.9rem; padding:20px 0;">${t('errors.tooManyRequests')}</div>`;
                } else if (!navigator.onLine) {
                    listContainer.innerHTML = `<div style="text-align:center; width:100%; color:var(--text-muted); font-size:0.9rem; padding:20px 0;">${t('history.offlineNone')}</div>`;
                } else {
                    listContainer.innerHTML = `<div style="text-align:center; width:100%; color:var(--error-color, #dc2626); font-size:0.9rem; padding:20px 0;">${t('history.error', { message: err.message })}</div>`;
                }
                checkBackendStatus();
            });
    };

    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            (pos) => fetchWithCoords(pos.coords.latitude, pos.coords.longitude),
            (err) => {
                console.warn(`Geolocation Error (${err.code}): ${err.message}`);
                fetchWithCoords(null, null);
            },
            { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }
        );
    } else {
        fetchWithCoords(null, null);
    }
}

/* ==========================================================================
   Language-Change Support: drop the dynamically created widgets that carry
   translated text (filter bar incl. the empty-result hint, offline banner).
   Both early-return when re-created, so removing them makes the next History
   visit rebuild them in the new language. The log cards themselves are already
   rebuilt by fetchAndRenderHistory on every visit.
   Called from app.js on "i18n:languagechanged".
   ========================================================================== */
export function invalidateHistoryI18n() {
    document.getElementById('history-search-bar')?.remove();
    document.getElementById(OFFLINE_BANNER_ID)?.remove();
}

/* Self-contained live-arrow bootstrap (module scripts run after the DOM is
   parsed, so the nav items and #page-history exist here). */
initHistoryLive();