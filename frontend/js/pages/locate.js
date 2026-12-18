import { apiGetCurrentPosition, apiGetPlaces, apiPostPosition, apiCreateShare, apiUploadPhoto } from '../api.js';
import { getCachedLocatePosition, setCachedLocatePosition, getLastKnownFix, setLastKnownFix } from '../state.js';
import { showLocateMap, showLocateSavedMap } from '../ui/map.js';
import { showError } from '../ui/status.js';
import { showToast } from '../ui/toast.js';
import { compressPhoto } from '../ui/photo.js';
import {
    subscribeHeading,
    startHeadingSource,
    requestHeadingPermission,
    NO_SIGNAL_WARN as COMPASS_NO_SIGNAL_WARN
} from '../ui/compass.js';
import { t } from '../i18n.js';
import { getProfileName } from '../profile.js';
import {
    getWeatherIconSvg,
    getWeatherText,
    formatElevation,
    formatDistanceMeters,
    directionShort,
    getLocationIconSvg,
    getPlaceIconSvg,
    placeCategoryLabel,
    buildPlaceInfoRows,
    escapeHtml,
    formatPlaceLabel,
    formatShortAddress,
    formatRelativeDate,
    localIsoDateTime,
    formatForecastTime,
    describeMoment,
    shareLocation,
    PREDEFINED_TAGS
} from '../utils.js';

/* ==========================================================================
   GPS Tuning
   ========================================================================== */
// Per-fix ceiling: max milliseconds a single position fix may take before the
// browser reports TIMEOUT. Aligned with GPS_MAX_WAIT_MS so a cold fix is not
// pre-empted mid-budget. Sweet spot for both Android Chrome and iOS Safari.
const GPS_TIMEOUT_MS = 8000;
// Total listening budget: keep listening until a fix meets
// GPS_TARGET_ACCURACY_M, then give up and use the best fix received so far.
const GPS_MAX_WAIT_MS = 8000;
// Success gate: a fix as accurate as this (or better) is used immediately.
// 30m matches the app's own "good" accuracy band (history flags >30m as low).
const GPS_TARGET_ACCURACY_M = 30;

/* ==========================================================================
   Shared GPS Options
   ========================================================================== */
const GEO_OPTIONS = {
    enableHighAccuracy: true,
    timeout: GPS_TIMEOUT_MS,
    maximumAge: 5000
};

/* ==========================================================================
   Fetch Button Busy Guard: verhindert, dass "Fetch Location"/"Refresh"
   während GPS-Suche oder laufendem Backend-Request erneut geklickt wird.
   ========================================================================== */
let isFetching = false;

/* Fetch-Epochen-Zähler: inkrementiert bei jedem neuen Fetch/Refresh. Verhindert,
   dass eine langsame (Geoapify-)Places-Antwort einer älteren Runde in eine
   neuere Runde hineinfunkt (Stale-Guard). */
let fetchEpoch = 0;

/* Zeit-Label ("HH:MM") der zuletzt gerenderten Vorschau – wird beim "Back" aus
   der Saved-Ansicht genutzt, um den Chooser-Status wiederherzustellen. */
let lastPreviewLabel = '';

function setFetchBusy(busy) {
    isFetching = busy;
    const btn = document.getElementById('btn-fetch-location');
    if (btn) btn.disabled = busy;
}

/* ==========================================================================
   Compass (North) – kleine Kompassnadel im "PLACES AROUND ME"-Header. Die
   rote Hälfte der Nadel zeigt immer nach Norden, während sich der User dreht.
   Ohne Sensor-Events (oder nach verweigerter iOS-Permission) bleibt der Dial
   verborgen (compassAvailable bleibt false).

   Die Sensorlogik selbst liegt in js/ui/compass.js (wird dort mit der
   History-Seite geteilt). Hier passiert nur noch das, was diese Seite
   betrifft: Sichtbarkeit, Shortest-Path-Akkumulator und die Nadel-Rotation.
   Android/Brave/Desktop: Start erfolgt direkt beim Seiten-Init (keine
   Permission nötig). Brave kann die Orientierungssensoren per
   Shields/Fingerprinting-Schutz still legen – dann greift der
   No-Signal-Watchdog mit einem konkreten Hinweis.
   iOS: Permission über requestHeadingPermission() innerhalb der
   Fetch-User-Geste.
   ========================================================================== */
let compassAvailable    = false; // erster echter Orientation-Event empfangen?
let compassLastAngle    = null;  // fortlaufend akkumulierter Rotationswinkel
let compassWarnedNoSens = false;

function getCompassElement() {
    return document.getElementById('places-compass');
}

function updateCompassVisibility() {
    const compass = getCompassElement();
    if (!compass) return;
    const card = document.getElementById('places-card');
    const show  = compassAvailable && card && !card.classList.contains('hidden');
    compass.classList.toggle('hidden', !show);
}

/* Shortest-Path-Akkumulator: verhindert, dass die Nadel beim 359°->0°-Wrap eine
   volle Umdrehung rückwärts macht. Genau wie vorher, nur ohne Sensorlogik. */
function applyCompassRotation(rotationDeg) {
    const compass = getCompassElement();
    if (!compass) return;

    if (!compassAvailable) {
        compassAvailable = true;
        updateCompassVisibility();
    }
    if (compass.classList.contains('hidden') || compass.offsetParent === null) return;

    const target = (rotationDeg % 360 + 360) % 360;
    let angle;
    if (compassLastAngle === null) {
        angle = target;
    } else {
        let delta = target - compassLastAngle;
        if (delta > 180)  delta -= 360;
        if (delta < -180) delta += 360;
        angle = compassLastAngle + delta;
    }
    compassLastAngle = angle;

    const needle = compass.querySelector('.compass-needle');
    if (!needle) return;
    // Erster Event: ohne Transition anwenden, damit die Nadel nicht von der
    // Ausgangslage (0°) einmal schnell herumspult – danach CSS-Transition wieder.
    if (compassLastAngle === target && !needle.dataset.compassInit) {
        needle.dataset.compassInit = '1';
        needle.style.transition = 'none';
    }
    needle.style.transform = `rotate(${compassLastAngle}deg)`;
    if (needle.style.transition === 'none') {
        requestAnimationFrame(() => { needle.style.transition = ''; });
    }
}

/* No-Signal-Watchdog: Falls die Places-Card sichtbar ist und nach 6 s immer
   noch kein einziges Orientation-Event ankam, einmalig einen konkreten Hinweis
   loggen (statt den Dial nur stillschweigend verborgen zu lassen). */
function scheduleCompassWatchdog() {
    if (compassWarnedNoSens || compassAvailable) return;
    setTimeout(() => {
        if (compassWarnedNoSens || compassAvailable) return;
        const page = document.getElementById('page-locate');
        if (!page || page.classList.contains('hidden')) return; // beim nächsten Besuch erneut prüfen
        compassWarnedNoSens = true;
        console.warn(COMPASS_NO_SIGNAL_WARN);
    }, 6000);
}

/* Seiten-Init: Android/Brave/Desktop ohne Permission-Gate sofort lauschen.
   iOS startet erst über die Permission in der Fetch-User-Geste. */
function initCompass() {
    startHeadingSource();
    subscribeHeading(applyCompassRotation);
}

/* ==========================================================================
   Locate Page Selection State
   selectedPlace === null  -> the resolved address is the selected location
   selectedPlace === place -> a "Places around me" row is selected (label only)
   ========================================================================== */
let selectedPlace = null;

/* ==========================================================================
   Internal: Save Options (Tag + Comment) helpers
   ========================================================================== */
function getSaveOptionsElements() {
    return {
        block:    document.getElementById('save-options'),
        toggle:   document.getElementById('save-options-toggle'),
        chips:    document.getElementById('tag-chips'),
        comment:  document.getElementById('comment-input'),
        counter:  document.getElementById('comment-counter'),
        summary:  document.getElementById('save-options-summary')
    };
}

function getSelectedTag() {
    const { chips } = getSaveOptionsElements();
    const selected = chips ? chips.querySelector('.tag-chip--selected') : null;
    return selected ? selected.getAttribute('data-tag') : null;
}

function setSaveOptionsExpanded(expanded) {
    const { block, toggle } = getSaveOptionsElements();
    if (!block) return;
    block.classList.toggle('expanded', expanded);
    if (toggle) toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
}

function updateSaveOptionsSummary() {
    const { comment, summary } = getSaveOptionsElements();
    if (!summary) return;
    const tag         = getSelectedTag();
    const commentText = comment ? comment.value.trim() : '';
    const parts = [];
    if (tag) parts.push(tag);
    if (commentText) parts.push(commentText);
    summary.textContent = parts.join(' \u00B7 ');
    summary.classList.toggle('hidden', parts.length === 0);
}

function resetSaveOptions() {
    const { block, chips, comment, counter } = getSaveOptionsElements();
    clearPendingPhoto();
    if (!block) return;
    block.classList.add('hidden');
    setSaveOptionsExpanded(false);
    setPhotoExpanded(false);
    if (chips) {
        chips.querySelectorAll('.tag-chip--selected').forEach(c => c.classList.remove('tag-chip--selected'));
    }
    if (comment) comment.value = '';
    if (counter) counter.textContent = t('saveOptions.commentCounter', { count: 0 });
    updateSaveOptionsSummary();
}

function showSaveOptions() {
    const { block } = getSaveOptionsElements();
    if (!block) return;
    setSaveOptionsExpanded(false);
    block.classList.remove('hidden');
    updateSaveOptionsSummary();
}

function initSaveOptions() {
    const { toggle, chips, comment, counter } = getSaveOptionsElements();
    if (!chips) return;

    PREDEFINED_TAGS.forEach(tag => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'tag-chip';
        chip.setAttribute('data-tag', tag);
        chip.textContent = tag;
        chips.appendChild(chip);
    });

    // Disclosure: expand / collapse the tag + comment fields
    if (toggle) {
        toggle.addEventListener('click', () => {
            const expanded = toggle.getAttribute('aria-expanded') === 'true';
            setSaveOptionsExpanded(!expanded);
        });
    }

    // Single-select: tapping an active chip deselects it
    chips.addEventListener('click', (e) => {
        const chip = e.target.closest('.tag-chip');
        if (!chip) return;
        const wasSelected = chip.classList.contains('tag-chip--selected');
        chips.querySelectorAll('.tag-chip--selected').forEach(c => c.classList.remove('tag-chip--selected'));
        if (!wasSelected) chip.classList.add('tag-chip--selected');
        updateSaveOptionsSummary();
    });

    if (comment && counter) {
        // The field is a two-row textarea (75 characters wrap onto line two),
        // but the comment stays one logical line: Enter never inserts a break
        // and pasted line breaks are folded to a space, so history card, saved
        // strip and the collapsed summary render exactly as before.
        comment.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') e.preventDefault();
        });
        comment.addEventListener('input', () => {
            const caret  = comment.selectionStart;
            const before = comment.value;
            const single = before.replace(/[\r\n]+/g, ' ');
            if (single !== before) {
                comment.value = single;
                // Keep the caret roughly where the user expects it after folding.
                const removed = before.length - single.length;
                const pos     = Math.max(0, (caret ?? single.length) - removed);
                comment.setSelectionRange(pos, pos);
            }
            counter.textContent = t('saveOptions.commentCounter', { count: comment.value.length });
            updateSaveOptionsSummary();
        });
    }
}

/* ==========================================================================
   Internal: Top-level status line. It stays pinned at the top of the page and
   is hidden on the saver (pre-save) step, where its "Back" button returns to
   the chooser and no fresh-fetch feedback is needed.
   ========================================================================== */
function setStatusVisible(visible) {
    const container = document.getElementById('locate-status-container');
    if (container) container.classList.toggle('hidden', !visible);
}

/* ==========================================================================
   Initial status: a time-of-day greeting (device clock), followed by the
   account's nickname when one is set. Four locales all append the name, so it
   is composed here rather than baked into the translation.
   Morning 05:00–11:59, afternoon 12:00–17:59, evening 18:00–04:59.
   ========================================================================== */
function greetingKey(now) {
    const hour = now.getHours();
    if (hour >= 5 && hour < 12) return 'locate.greeting.morning';
    if (hour >= 12 && hour < 18) return 'locate.greeting.afternoon';
    return 'locate.greeting.evening';
}

function readyGreeting() {
    const greeting = t(greetingKey(new Date()));
    const name = getProfileName();
    return name ? `${greeting}, ${name}` : greeting;
}

function showReadyGreeting() {
    const statusText = document.getElementById('status');
    if (!statusText) return;
    statusText.innerText = readyGreeting();
    statusText.className = 'status-ready';
}

/* Only upgrades the greeting while the status line is still idle – never
   overwrites a GPS, preview or save message. */
export function refreshReadyGreeting() {
    const statusText = document.getElementById('status');
    if (!statusText || !statusText.classList.contains('status-ready')) return;
    statusText.innerText = readyGreeting();
}

window.addEventListener('locateme:profile-changed', refreshReadyGreeting);

document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshReadyGreeting();
});

/* Empty-state outline: shown whenever no view is active, so the page never
   looks blank during idle, a GPS search or an error. */
function setIdleVisible(visible) {
    const el = document.getElementById('locate-idle');
    if (el) el.classList.toggle('hidden', !visible);
}

/* The single fetch/refresh button is re-parented per step instead of being
   duplicated: idle (bottom of the empty state), chooser (left of Continue),
   saved (right of Back). The saver keeps it parked in the (hidden) idle slot.
   Moving the node preserves its click listener, label and disabled state. */
function placeFetchButton(where) {
    const btn = document.getElementById('btn-fetch-location');
    if (!btn) return;

    if (where === 'chooser') {
        const row = document.getElementById('locate-chooser-actions');
        const cont = document.getElementById('btn-locate-continue');
        if (row && cont) { row.insertBefore(btn, cont); return; }
    }
    if (where === 'saved') {
        const row = document.getElementById('locate-saved-actions');
        if (row) { row.appendChild(btn); return; }
    }
    document.getElementById('locate-idle-actions')?.appendChild(btn);
}

/* ==========================================================================
   Internal: View Switching (chooser <-> saver <-> saved)
   ========================================================================== */
function showView(view) {
    ['locate-chooser', 'locate-saver', 'locate-saved'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('hidden', id !== `locate-${view}`);
    });
    setStatusVisible(view !== 'saver');
    setIdleVisible(false);
    placeFetchButton(view === 'chooser' ? 'chooser' : view === 'saved' ? 'saved' : 'idle');
}

function hideViews() {
    ['locate-chooser', 'locate-saver', 'locate-saved'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });
    setStatusVisible(true);
    setIdleVisible(true);
    placeFetchButton('idle');
}

/* ==========================================================================
   Internal: Render helpers
   ========================================================================== */
function fillWeather({ icon, temp, weather, uv }, data) {
    if (icon) {
        icon.innerHTML = getWeatherIconSvg(data.weatherCode, data.isDay);
        const mainIconSvg = icon.querySelector('svg');
        if (mainIconSvg) mainIconSvg.style.stroke = "#1a5f8c";
    }
    if (temp) {
        temp.innerText = (data.temperature != null) ? `${parseFloat(data.temperature).toFixed(1)} \u00B0C` : '-';
    }
    if (weather) weather.innerText = getWeatherText(data.weatherCode);
    if (uv) {
        uv.innerText = (data.uvIndex != null) ? parseFloat(data.uvIndex).toFixed(1) : '-';
    }
}

function fillAddress(container, data) {
    if (!container) return;
    container.innerHTML = `
        ${getLocationIconSvg(data.osmCategory, data.osmType)}
        <span>${escapeHtml(formatShortAddress(data))}</span>
    `;
    container.title = data.displayName || t('common.noDetailedAddress');
}

function setElevation(el, data) {
    if (el) el.innerText = formatElevation(data.elevation) || '-';
}

function chooserWeatherIds() {
    return {
        icon:    document.getElementById('chooser-weather-icon-container'),
        temp:    document.getElementById('chooser-temp'),
        weather: document.getElementById('chooser-weather'),
        uv:      document.getElementById('chooser-uv')
    };
}

function saverWeatherIds() {
    return {
        icon:    document.getElementById('saver-weather-icon-container'),
        temp:    document.getElementById('saver-temp'),
        weather: document.getElementById('saver-weather'),
        uv:      document.getElementById('saver-uv')
    };
}

/* ==========================================================================
   Internal: Places around me (chooser list)
   Renders every place returned by the backend. The backend already applies
   the per-category-group result budget and returns the combined list in
   distance order, so the client must not truncate it again.
   ========================================================================== */

/* Sentinel für einen fehlgeschlagenen Places-Fetch (Timeout/503/Netz). Eine
   echte Geoapify-Antwort ist immer ein Array – null heißt "nicht ladbar". */
const PLACES_UNAVAILABLE = null;

/* Category filter state. `loadedPlaces` is the last fetched result and the
   single source for both the filter chips and the rows, so filtering never
   triggers a backend request. `placeCategoryFilter` is a single primary
   category (`null` = no filter, i.e. all places). `expandedPlaceId` is the
   place whose details accordion is open (`null` = none); `expandedRow` keeps
   its row element so open/close can animate in place without re-rendering. */
let loadedPlaces = [];
let placeCategoryFilter = null;
let expandedPlaceId = null;
let expandedRow = null;

/* Mirrors the CSS transition of `.place-details` (0.25s); the list scrolls to
   the opened panel only once it reached its natural height. */
const PLACE_DETAILS_ANIMATION_MS = 250;

/* A new fetch always starts from scratch: no category filter, no open
   accordion. Selection is reset by renderChooser on the same round. */
function resetPlacesView() {
    placeCategoryFilter = null;
    expandedPlaceId = null;
    expandedRow = null;
}

/* Canonical chip order – the primary categories the backend can be configured
   for (`geoapify.categories` top-level values). Unknown categories follow
   alphabetically, so the row stays stable across refreshes. */
const PLACE_CATEGORY_ORDER = [
    'catering', 'commercial', 'healthcare', 'leisure', 'entertainment',
    'sport', 'accommodation', 'tourism', 'service'
];

/* ==========================================================================
   Internal: Places-Ergebnis verteilen – Fehlschlag (null) zeigt eine Meldung,
   ein Array wird als Liste gerendert (leer = Card aus).
   ========================================================================== */
function renderPlacesResult(places) {
    if (places === PLACES_UNAVAILABLE) {
        renderPlacesError();
    } else {
        renderPlacesList(places);
    }
}

/* ==========================================================================
   Internal: Category groups of the loaded result.
   One entry per primary category, carrying the secondary category of the
   nearest place so a chip shows the same glyph as the rows of its category
   (e.g. the sights camera instead of the generic tourism star).
   ========================================================================== */
function placeCategoryGroups(places) {
    const nearestSecondary = new Map();
    places.forEach(place => {
        if (place.primaryCategory && !nearestSecondary.has(place.primaryCategory)) {
            nearestSecondary.set(place.primaryCategory, place.secondaryCategory || null);
        }
    });
    const known = PLACE_CATEGORY_ORDER.filter(category => nearestSecondary.has(category));
    const unknown = [...nearestSecondary.keys()]
        .filter(category => !PLACE_CATEGORY_ORDER.includes(category))
        .sort();
    return [...known, ...unknown].map(category => ({
        category,
        secondary: nearestSecondary.get(category)
    }));
}

function filteredPlaces() {
    return placeCategoryFilter
        ? loadedPlaces.filter(place => place.primaryCategory === placeCategoryFilter)
        : loadedPlaces;
}

/* ==========================================================================
   Internal: Filter chip row.
   Icon-only and single-select; tapping the active chip clears the filter and
   the pinned × at the row end does the same. Hidden when the result carries
   fewer than two categories – there is nothing to filter then.
   ========================================================================== */
function renderPlacesFilter() {
    const bar    = document.getElementById('places-filter');
    const chips  = document.getElementById('places-filter-chips');
    const clear  = document.getElementById('places-filter-clear');
    if (!bar || !chips || !clear) return;

    chips.innerHTML = '';
    const groups = placeCategoryGroups(loadedPlaces);
    if (groups.length < 2) {
        placeCategoryFilter = null;
        bar.classList.add('hidden');
        return;
    }

    bar.classList.remove('hidden');
    groups.forEach(({ category, secondary }) => {
        const active = category === placeCategoryFilter;
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `places-filter-chip${active ? ' places-filter-chip--active' : ''}`;
        chip.dataset.category = category;
        chip.setAttribute('aria-pressed', active ? 'true' : 'false');
        chip.setAttribute('aria-label', placeCategoryLabel(category));
        chip.title = placeCategoryLabel(category);
        // The active chip shows its localized name: icon-only stays
        // language-neutral, but the selected category is then self-explanatory.
        chip.innerHTML = getPlaceIconSvg(category, secondary) +
            (active ? `<span class="places-filter-chip-label">${escapeHtml(placeCategoryLabel(category))}</span>` : '');
        chip.addEventListener('click', () => setPlaceCategoryFilter(active ? null : category));
        chips.appendChild(chip);
    });
    clear.classList.toggle('hidden', placeCategoryFilter === null);
}

function hidePlacesFilter() {
    const bar = document.getElementById('places-filter');
    const chips = document.getElementById('places-filter-chips');
    const clear = document.getElementById('places-filter-clear');
    if (bar) bar.classList.add('hidden');
    if (chips) chips.innerHTML = '';
    if (clear) clear.classList.add('hidden');
}

/* ==========================================================================
   Internal: Apply/clear the category filter.
   A filtered-out selection would stay the saved label while being invisible,
   so the chooser falls back to the resolved address instead.
   ========================================================================== */
function setPlaceCategoryFilter(category) {
    placeCategoryFilter = category;
    // The open accordion belongs to the previous view; a filtered-out row must
    // not keep a hidden panel (or a selection the filter hides). The list is
    // re-rendered below, so reset the references instead of animating a close.
    expandedPlaceId = null;
    expandedRow = null;
    if (category && selectedPlace && selectedPlace.primaryCategory !== category) {
        selectResolvedAddress();
    }
    renderPlacesFilter();
    renderPlaceRows();
    updatePlacesCount();
}

function updatePlacesCount() {
    const count = document.getElementById('places-count');
    if (!count) return;
    const total = loadedPlaces.length;
    if (placeCategoryFilter) {
        count.textContent = t('places.countFiltered', {
            shown: filteredPlaces().length,
            total
        });
    } else {
        count.textContent = t(total === 1 ? 'places.countOne' : 'places.countOther', { count: total });
    }
}

/* ==========================================================================
   Internal: Place details accordion.
   One panel at a time, rendered as a sibling of the row button (a <button>
   must not contain links), directly inside the scrolling list so the card,
   header and action row never move. Only places that actually carry details
   (phone / website / opening hours / wheelchair) can be expanded.
   ========================================================================== */
function placeDetailsId(place) {
    const key = place.placeId || `${place.latitude},${place.longitude}`;
    return `place-details-${String(key).replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

function buildPlaceDetailsPanel(place, rowsHtml) {
    const panel = document.createElement('div');
    panel.className = 'place-details';
    panel.id = placeDetailsId(place);
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', place.name || t('places.unknownPlace'));
    // The inner wrapper carries padding/background/border and the fade; the
    // outer element animates its grid row, so `aria-controls` always points at
    // a real element that stays in the DOM while collapsed.
    panel.innerHTML = `<div class="place-details-inner"><div class="place-info-list">${rowsHtml}</div></div>`;
    return panel;
}

function placeDetailsPanelOf(row) {
    const id = row ? row.getAttribute('aria-controls') : null;
    return id ? document.getElementById(id) : null;
}

/* Open/close the panel in place (no re-render), so the height and the chevron
   transition together. */
function setPlaceDetailsExpanded(row, expanded) {
    if (!row) return;
    row.classList.toggle('place-row--expanded', expanded);
    row.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    const panel = placeDetailsPanelOf(row);
    if (panel) panel.classList.toggle('place-details--open', expanded);
}

function openPlaceDetails(place, row) {
    expandedRow = row;
    expandedPlaceId = place.placeId;
    setPlaceDetailsExpanded(row, true);

    // Scroll once the panel reached its natural height; skip the wait when the
    // user prefers reduced motion. The guard prevents a scroll after a fast
    // second tap (collapse) or a different row being opened meanwhile.
    const reducedMotion = typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.setTimeout(() => {
        if (expandedPlaceId !== place.placeId || expandedRow !== row) return;
        const panel = placeDetailsPanelOf(row);
        if (panel) panel.scrollIntoView({ block: 'nearest' });
    }, reducedMotion ? 0 : PLACE_DETAILS_ANIMATION_MS);
}

function closePlaceDetails() {
    if (expandedRow) setPlaceDetailsExpanded(expandedRow, false);
    expandedRow = null;
    expandedPlaceId = null;
}

const PLACE_ROW_CHEVRON =
    '<span class="place-row-chevron" aria-hidden="true">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">' +
            '<polyline points="6 9 12 15 18 9"></polyline>' +
        '</svg>' +
    '</span>';

/* Select the row and toggle its accordion. Tapping the open row again only
   collapses the panel; the selection (and the saved label) stays. */
function handlePlaceRowClick(place, hasDetails, row) {
    const wasExpanded = expandedPlaceId === place.placeId;
    selectPlace(place, row);
    closePlaceDetails();
    if (!wasExpanded && hasDetails && place.placeId) {
        openPlaceDetails(place, row);
    }
}

/* ==========================================================================
   Internal: Place rows (unfiltered or filtered) + selection highlight.
   Re-rendering must not lose an adopted place, so the highlight is re-applied
   from `selectedPlace` by placeId; the list scroll offset is preserved.
   ========================================================================== */
function renderPlaceRows() {
    const list = document.getElementById('places-list');
    if (!list) return;

    const scrollTop = list.scrollTop;
    list.innerHTML = '';
    filteredPlaces().forEach(place => {
        const details = buildPlaceInfoRows(place);
        const hasDetails = details !== '';
        const expanded = hasDetails && Boolean(place.placeId) && place.placeId === expandedPlaceId;
        const selected = Boolean(selectedPlace && place.placeId) && place.placeId === selectedPlace.placeId;

        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'place-row';
        if (selected) row.classList.add('place-row--selected');
        if (expanded) row.classList.add('place-row--expanded');
        row.setAttribute('aria-pressed', selected ? 'true' : 'false');
        if (hasDetails) {
            row.setAttribute('aria-expanded', expanded ? 'true' : 'false');
            row.setAttribute('aria-controls', placeDetailsId(place));
        }

        const direction = directionShort(place.direction);
        // The distance is always the row's last element, with the chevron in
        // front of it, so distances (and direction letters) stay right-aligned
        // across rows with and without details.
        row.innerHTML = `
            ${getPlaceIconSvg(place.primaryCategory, place.secondaryCategory)}
            <span class="place-row-name">${escapeHtml(place.name || place.formattedAddress || t('places.unknownPlace'))}</span>
            <span class="place-row-tail">${hasDetails ? PLACE_ROW_CHEVRON : ''}<span class="place-row-distance">${formatDistanceMeters(place.distance)}${direction ? ` ${direction}` : ''}</span></span>
        `;
        row.addEventListener('click', () => handlePlaceRowClick(place, hasDetails, row));
        list.appendChild(row);

        if (hasDetails) {
            const panel = buildPlaceDetailsPanel(place, details);
            panel.classList.toggle('place-details--open', expanded);
            list.appendChild(panel);
        }
    });
    list.scrollTop = scrollTop;
}

function renderPlacesList(places) {
    const card = document.getElementById('places-card');
    if (!card || !document.getElementById('places-list')) return;

    card.removeAttribute('aria-busy');
    loadedPlaces = Array.isArray(places) ? places : [];

    if (loadedPlaces.length === 0) {
        card.classList.add('hidden');
        hidePlacesFilter();
        return;
    }

    card.classList.remove('hidden');
    // Safety net only – a new fetch already resets the filter up front
    // (resetPlacesView); here the category simply must still be present.
    if (placeCategoryFilter && !loadedPlaces.some(place => place.primaryCategory === placeCategoryFilter)) {
        placeCategoryFilter = null;
    }

    updatePlacesCount();
    renderPlacesFilter();
    renderPlaceRows();

    // Compass-Dial nur sichtbar, wenn Sensor-Events vorhanden sind
    updateCompassVisibility();
    scheduleCompassWatchdog();
}

/* ==========================================================================
   Internal: Places loading state – zeigt die Places-Card mit Shimmer-
   Platzhaltern + Hinweistext, solange die Geoapify-Antwort aussteht.
   Wird von renderPlacesList (Erfolg/leer) ersetzt bzw. ausgeblendet.
   ========================================================================== */
function showPlacesLoading() {
    const card  = document.getElementById('places-card');
    const list  = document.getElementById('places-list');
    const count = document.getElementById('places-count');
    if (!card || !list) return;

    card.classList.remove('hidden');
    card.setAttribute('aria-busy', 'true');
    hidePlacesFilter();
    if (count) count.textContent = t('places.loading');

    const skeletonRow =
        '<div class="place-row place-row--loading" aria-hidden="true">' +
            '<span class="skel skel-place-icon"></span>' +
            '<span class="skel place-row-skel-name"></span>' +
            '<span class="skel skel-place-dist"></span>' +
        '</div>';
    list.innerHTML = skeletonRow + skeletonRow + skeletonRow;
}

/* ==========================================================================
   Internal: Places-Fehlerzustand – ersetzt den Ladezustand durch eine dezente
   Meldung, wenn Places nicht geladen werden konnten (Timeout/503/Netz).
   ========================================================================== */
function renderPlacesError() {
    const card  = document.getElementById('places-card');
    const list  = document.getElementById('places-list');
    const count = document.getElementById('places-count');
    if (!card || !list) return;

    card.removeAttribute('aria-busy');
    if (count) count.textContent = '';
    card.classList.remove('hidden');
    hidePlacesFilter();
    list.innerHTML = `<div class="places-error" role="status">${t('places.error')}</div>`;
}

function selectPlace(place, row) {
    selectedPlace = place;

    document.querySelectorAll('.place-row').forEach(r => {
        const isActive = r === row;
        r.classList.toggle('place-row--selected', isActive);
        r.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
    document.getElementById('res-address-row').classList.remove('locate-select-row--selected');

    const container = document.getElementById('chooser-address-container');
    if (container) {
        const label = formatPlaceLabel(place);
        container.innerHTML = `${getPlaceIconSvg(place.primaryCategory, place.secondaryCategory)}<span>${escapeHtml(label)}</span>`;
        container.title = place.formattedAddress || '';
    }
}

function selectResolvedAddress() {
    selectedPlace = null;

    document.querySelectorAll('.place-row').forEach(r => {
        r.classList.remove('place-row--selected');
        r.setAttribute('aria-pressed', 'false');
    });
    document.getElementById('res-address-row').classList.add('locate-select-row--selected');

    const cached = getCachedLocatePosition();
    if (cached) fillAddress(document.getElementById('chooser-address-container'), cached);

    // The place is no longer the chosen location: collapse its details in place
    // (animated) instead of re-rendering the list.
    closePlaceDetails();
}

/* ==========================================================================
   Chooser: expandable 3-hour forecast (progressive disclosure).
   The weather row is the toggle; the tray holds an aligned metric grid with
   one column per forecast hour. Forecast data only exists on the live preview,
   so the row stays a plain, non-tappable summary when the array is absent.
   ========================================================================== */
const FORECAST_SNOW_CODES = [71, 73, 75, 77, 85, 86];

function isNumeric(value) {
    return value !== undefined && value !== null && !isNaN(parseFloat(value));
}

function renderForecast(forecast) {
    const disclosure = document.querySelector('.weather-disclosure');
    const tray = document.getElementById('chooser-forecast');
    if (!disclosure || !tray) return;

    const slices = Array.isArray(forecast) ? forecast : [];
    if (slices.length === 0) {
        disclosure.classList.add('weather-disclosure--static');
        tray.innerHTML = '';
        setForecastExpanded(false);
        return;
    }

    disclosure.classList.remove('weather-disclosure--static');

    const cells = [];

    // Header row: local time of each forecast hour.
    cells.push('<span class="forecast-gutter" aria-hidden="true"></span>');
    slices.forEach(s => cells.push(`<span class="forecast-time">${escapeHtml(formatForecastTime(s.time))}</span>`));

    // Condition icon per hour (aria-label carries the condition text).
    cells.push('<span class="forecast-gutter" aria-hidden="true"></span>');
    slices.forEach(s => {
        const label = getWeatherText(s.weatherCode);
        cells.push(`<span class="forecast-icon" role="img" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">${getWeatherIconSvg(s.weatherCode, s.isDay)}</span>`);
    });

    // Temperature in °C (forecast is approximate, so whole degrees).
    cells.push(`<span class="forecast-gutter" aria-hidden="true">${escapeHtml(t('forecast.tempShort'))}</span>`);
    slices.forEach(s => {
        const value = isNumeric(s.temperature) ? `${Math.round(parseFloat(s.temperature))} \u00B0C` : '-';
        cells.push(`<span class="forecast-value forecast-temp">${value}</span>`);
    });

    // UV index (short text row label; whole number for the forecast).
    cells.push(`<span class="forecast-gutter" aria-hidden="true">${escapeHtml(t('forecast.uvShort'))}</span>`);
    slices.forEach(s => {
        const value = isNumeric(s.uvIndex) ? `${Math.round(parseFloat(s.uvIndex))}` : '-';
        const label = (value === '-') ? t('forecast.uvLabel') : t('forecast.uv', { value });
        cells.push(`<span class="forecast-value" aria-label="${escapeHtml(label)}">${value}</span>`);
    });

    // Chance of precipitation (text label switches to SNOW when every hour is a snow code).
    const allSnow = slices.every(s => FORECAST_SNOW_CODES.includes(Number(s.weatherCode)));
    cells.push(`<span class="forecast-gutter" aria-hidden="true">${escapeHtml(t(allSnow ? 'forecast.snowShort' : 'forecast.rainShort'))}</span>`);
    slices.forEach(s => {
        const value = isNumeric(s.precipitationProbability) ? `${Math.round(parseFloat(s.precipitationProbability))}%` : '-';
        const label = (value === '-') ? t('forecast.chanceOfRainLabel') : t('forecast.chanceOfRain', { value: Math.round(parseFloat(s.precipitationProbability)) });
        cells.push(`<span class="forecast-value" aria-label="${escapeHtml(label)}">${value}</span>`);
    });

    tray.style.gridTemplateColumns = `auto repeat(${slices.length}, 1fr)`;
    tray.innerHTML = cells.join('');
    setForecastExpanded(false);
}

function setForecastExpanded(expanded) {
    const disclosure = document.querySelector('.weather-disclosure');
    const toggle = document.getElementById('chooser-weather-toggle');
    const tray = document.getElementById('chooser-forecast');
    if (!disclosure || !toggle || !tray) return;

    const isStatic = disclosure.classList.contains('weather-disclosure--static');
    const next = expanded && !isStatic;
    disclosure.classList.toggle('expanded', next);
    toggle.setAttribute('aria-expanded', next ? 'true' : 'false');
    toggle.setAttribute('aria-label', t(next ? 'forecast.collapse' : 'forecast.expand'));
    tray.setAttribute('aria-hidden', next ? 'false' : 'true');
}

/* ==========================================================================
   Internal: Chooser renderer – fills weather, address and places after a
   successful preview fetch.
   ========================================================================== */
function renderChooser(data, places) {
    selectedPlace = null;

    fillWeather(chooserWeatherIds(), data);
    fillAddress(document.getElementById('chooser-address-container'), data);
    setElevation(document.getElementById('chooser-elevation'), data);
    renderForecast(data.forecast);

    const addressRow = document.getElementById('res-address-row');
    if (addressRow) addressRow.classList.add('locate-select-row--selected');

    renderPlacesList(places);
}

/* ==========================================================================
   Internal: Saved view renderer – fills the read-only confirmation card with
   the persisted position (tag/comment shown read-only, plus weather,
   location and elevation).
   ========================================================================== */
function showSavedCard(data) {
    const strip   = document.getElementById('saved-tag-comment');
    const pill    = document.getElementById('saved-tag-pill');
    const comment = document.getElementById('saved-comment-text');

    if (strip) {
        const hasTag     = Boolean(data.tag);
        const hasComment = data.comment && data.comment.trim() !== '';
        if (pill) {
            pill.textContent = data.tag || '';
            pill.classList.toggle('hidden', !hasTag);
        }
        if (comment) comment.textContent = hasComment ? data.comment : '';
        strip.classList.toggle('hidden', !hasTag && !hasComment);
    }

    fillWeather({
        icon:    document.getElementById('saved-weather-icon-container'),
        temp:    document.getElementById('saved-temp'),
        weather: document.getElementById('saved-weather'),
        uv:      document.getElementById('saved-uv')
    }, data);
    fillAddress(document.getElementById('saved-location-container'), data);
    setElevation(document.getElementById('saved-elevation'), data);
}

/* ==========================================================================
   Internal: Place-details renderer (saver step only). An adopted place may
   carry phone, website, opening hours and/or wheelchair accessibility. The
   compact box is only shown when at least one of them is available; the rows
   themselves come from the shared buildPlaceInfoRows() in utils.js.
   ========================================================================== */
function renderPlaceInfo(place) {
    const card = document.getElementById('saver-place-info');
    const list = document.getElementById('saver-place-info-list');
    if (!card || !list) return;

    const rows = buildPlaceInfoRows(place);
    if (!rows) {
        card.classList.add('hidden');
        list.innerHTML = '';
        return;
    }

    list.innerHTML = rows;
    card.classList.remove('hidden');
}

/* ==========================================================================
   Offline-Banner – schlanker Hinweis bei fehlender Verbindung auf der
   Locate-Seite (analog zur History, dort für gecachte Daten).
   Eigene ID, damit keine Kollision mit dem History-Banner entsteht.
   ========================================================================== */
const OFFLINE_BANNER_ID = 'offline-banner-locate';

function ensureOfflineBanner() {
    if (document.getElementById(OFFLINE_BANNER_ID)) return;
    const page = document.getElementById('page-locate');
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
        <span>${t('locate.offlineBanner')}</span>`;
    page.insertBefore(banner, page.firstChild);
}

function setOfflineBanner(show) {
    const banner = document.getElementById(OFFLINE_BANNER_ID);
    if (banner) banner.classList.toggle('hidden', !show);
}

/* ==========================================================================
   GPS-Fallback: Kommt kein Fix zustande, wird zuerst ein schneller
   Low-Accuracy-/Netzwerk-Versuch unternommen; schlägt auch der fehl, wird der
   letzte bekannte Fix angeboten (mit Alter + Genauigkeit). Ohne Netz bleibt
   das bisherige Offline-Verhalten (Preview/Save brauchen ohnehin Netz).
   ========================================================================== */
const FALLBACK_BANNER_ID = 'fallback-banner-locate';

function ensureFallbackBanner() {
    if (document.getElementById(FALLBACK_BANNER_ID)) return;
    const page = document.getElementById('page-locate');
    if (!page) return;
    const banner = document.createElement('div');
    banner.id = FALLBACK_BANNER_ID;
    banner.className = 'offline-banner fallback-banner hidden';
    banner.setAttribute('role', 'status');
    banner.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round">
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
            <line x1="12" y1="9" x2="12" y2="13"></line>
            <line x1="12" y1="17" x2="12.01" y2="17"></line>
        </svg>
        <span></span>`;
    page.insertBefore(banner, page.firstChild);
}

function setFallbackBanner(show, text) {
    if (show) ensureFallbackBanner();
    const banner = document.getElementById(FALLBACK_BANNER_ID);
    if (!banner) return;
    if (text) {
        const span = banner.querySelector('span');
        if (span) span.textContent = text;
    }
    banner.classList.toggle('hidden', !show);
}

function hideLastFixPrompt() {
    const el = document.getElementById('gps-fallback');
    if (el) el.classList.add('hidden');
}

/* Zeigt den Fallback-Dialog mit Alter + Genauigkeit des letzten Fixes. */
function showLastFixPrompt(fix, deps) {
    const el   = document.getElementById('gps-fallback');
    const text = document.getElementById('gps-fallback-text');
    if (!el || !text) {
        // Kein Prompt-Markup verfügbar -> bisheriges Fehlerverhalten
        showError(t('locate.gpsTimeout'));
        setFetchBusy(false);
        return;
    }

    const age = formatRelativeDate(fix.timestamp);
    const acc = Number.isFinite(fix.accuracy) ? ` \u00B1${Math.round(fix.accuracy)}m` : '';
    text.textContent = t('locate.noGpsUseLast', { age, accuracy: acc });

    // onclick-Zuweisung statt addEventListener: verhindert doppelte Listener
    // bei mehrfachem Öffnen des Prompts.
    document.getElementById('gps-fallback-use').onclick = () => {
        hideLastFixPrompt();
        setFetchBusy(true);
        fetchCurrentPosition(
            {
                coords: {
                    latitude: fix.latitude,
                    longitude: fix.longitude,
                    accuracy: Number.isFinite(fix.accuracy) ? fix.accuracy : null
                }
            },
            deps,
            {
                persistFix: false,
                fallback: true,
                fallbackText: t('locate.usingLast', { age, accuracy: acc })
            }
        );
    };

    document.getElementById('gps-fallback-retry').onclick = () => {
        hideLastFixPrompt();
        setFetchBusy(true);
        startGpsWatch(deps);
    };

    document.getElementById('gps-fallback-cancel').onclick = () => {
        hideLastFixPrompt();
        showError(t('locate.gpsTimeout'));
        setFetchBusy(false);
    };

    setFetchBusy(false);
    el.classList.remove('hidden');
}

/* Kein GPS-Fix: Low-Accuracy-Netzwerkversuch, danach letzten Fix anbieten. */
function handleNoFix(deps, reasonText) {
    const reason = reasonText || t('locate.gpsTimeout');

    if (!navigator.onLine) {
        ensureOfflineBanner();
        setOfflineBanner(true);
        showError(reason);
        setFetchBusy(false);
        return;
    }

    if (!navigator.geolocation) {
        showError(t('locate.geolocationUnsupported'));
        setFetchBusy(false);
        return;
    }

    navigator.geolocation.getCurrentPosition(
        (pos) => fetchCurrentPosition(pos, deps),
        () => {
            const lastFix = getLastKnownFix(deps.getActiveUserId());
            if (lastFix) {
                showLastFixPrompt(lastFix, deps);
            } else {
                showError(reason);
                setFetchBusy(false);
            }
        },
        { enableHighAccuracy: false, timeout: 6000, maximumAge: 300000 }
    );
}

/* Startet die GPS-Suche – Fetch-Button und "Retry GPS" teilen diese Logik. */
function startGpsWatch(deps) {
    const statusText = document.getElementById('status');

    hideLastFixPrompt();
    setFallbackBanner(false);

    statusText.innerText = t('locate.searchingGps');
    statusText.className = "status-searching";
    hideViews();
    selectedPlace = null;
    setCachedLocatePosition(null);

    if (!navigator.geolocation) {
        showError(t('locate.geolocationUnsupported'));
        setFetchBusy(false);
        return;
    }

    let watchId      = null;
    let bestPosition = null;

    const maxWaitTimer = setTimeout(() => {
        if (watchId) {
            navigator.geolocation.clearWatch(watchId);
            if (bestPosition) {
                statusText.innerText = t('locate.timeoutBestAvailable');
                fetchCurrentPosition(bestPosition, deps);
            } else {
                handleNoFix(deps, t('locate.gpsTimeout'));
            }
        }
    }, GPS_MAX_WAIT_MS);

    watchId = navigator.geolocation.watchPosition(
        (position) => {
            if (!bestPosition || position.coords.accuracy < bestPosition.coords.accuracy) {
                bestPosition = position;
                statusText.innerText = t('locate.improvingSignal', { accuracy: Math.round(position.coords.accuracy) });
            }
            if (position.coords.accuracy <= GPS_TARGET_ACCURACY_M) {
                clearTimeout(maxWaitTimer);
                navigator.geolocation.clearWatch(watchId);
                fetchCurrentPosition(position, deps);
            }
        },
        (error) => {
            clearTimeout(maxWaitTimer);
            if (watchId) navigator.geolocation.clearWatch(watchId);
            if (bestPosition) {
                fetchCurrentPosition(bestPosition, deps);
            } else {
                handleNoFix(deps, t('locate.gpsError', { message: error.message }));
            }
        },
        GEO_OPTIONS
    );
}

/* ==========================================================================
   Step 1: GET /api/positions/current + GET /api/places – Preview Renderer
   Fetches the enriched preview (weather/address) and the nearby places in
   parallel. The chooser (weather/address) is shown as soon as the preview is
   ready; the places list fills in asynchronously when Geoapify answers. A
   places failure degrades gracefully to the address-only chooser.
   ========================================================================== */
function fetchCurrentPosition(position, { getActiveUserId, checkBackendStatus }, options = {}) {
    const statusText = document.getElementById('status');
    const fetchBtn   = document.getElementById('btn-fetch-location');

    statusText.innerText = t('locate.fetching');
    statusText.className = "status-loading";

    const { latitude, longitude } = position.coords;
    const userId = getActiveUserId();
    const epoch  = ++fetchEpoch;
    // Every new round starts unfiltered and with any details accordion closed.
    resetPlacesView();

    const placesPromise = apiGetPlaces(userId, latitude, longitude)
        .catch(() => PLACES_UNAVAILABLE);

    // Reihenfolge-robuste Verarbeitung: Places darf vor ODER nach dem Preview
    // eintreffen, ohne dass eine der beiden Antworten verloren geht.
    let previewDone   = false; // Vorschau erfolgreich gerendert
    let failed        = false; // Vorschau-Fetch schlug fehl
    let arrived       = false; // Places-Antwort eingetroffen
    let arrivedPlaces = [];

    apiGetCurrentPosition(userId, latitude, longitude)
        .then(data => {
            if (epoch !== fetchEpoch) return; // neuere Runde übernimmt die UI
            const timeLabel = new Date().toLocaleString('de-DE', {
                hour: '2-digit', minute: '2-digit'
            });
            lastPreviewLabel = timeLabel;

            // Vorschau (Adresse/Wetter) sofort rendern; Places füllt später nach.
            renderChooser(data, []);
            previewDone = true;

            setCachedLocatePosition({ ...data, accuracy: position.coords.accuracy });

            // Letzten echten Fix für den GPS-Fallback merken. Ein bereits als
            // Fallback genutzter Fix darf seinen Zeitstempel nicht auffrischen.
            if (options.persistFix !== false) {
                setLastKnownFix(userId, {
                    latitude,
                    longitude,
                    accuracy: position.coords.accuracy,
                    timestamp: Date.now()
                });
            }

            fetchBtn.textContent = t('locate.refresh');
            showView('chooser');
            statusText.innerText = t('locate.previewFrom', { time: timeLabel });
            statusText.className = "status-preview";

            if (arrived) renderPlacesResult(arrivedPlaces);
            else showPlacesLoading();

            checkBackendStatus();
            setOfflineBanner(false);
            setFallbackBanner(!!options.fallback, options.fallbackText);
            setFetchBusy(false);
        })
        .catch(err => {
            if (epoch !== fetchEpoch) return; // neuere Runde übernimmt die UI
            failed = true;
            setFallbackBanner(false);
            if (err && err.status === 429) {
                showError(t('errors.tooManyRequests'));
                checkBackendStatus();
                setFetchBusy(false);
                return;
            }
            if (!navigator.onLine) {
                ensureOfflineBanner();
                setOfflineBanner(true);
            }
            showError(t('locate.fetchError', { message: err.message }));
            checkBackendStatus();
            setFetchBusy(false);
        });

    // Places-Antwort unabhängig vom Preview anwenden (nicht blockierend).
    placesPromise.then(places => {
        arrived = true;
        arrivedPlaces = places;
        if (epoch !== fetchEpoch) return; // neuere Fetch-Runde gestartet
        if (failed) return;               // Vorschau schlug fehl -> ignorieren
        if (previewDone) renderPlacesResult(places); // sonst übernimmt der Preview-Pfad
    });
}

/* ==========================================================================
   Step 2: POST /api/positions – Save the previously fetched location data
   The enriched preview data is sent back verbatim; the backend only persists it.
   ========================================================================== */
function sendPositionToBackend(payload, { getActiveUserId, checkBackendStatus, silentBadgeSync }) {
    const statusText = document.getElementById('status');
    statusText.innerText = t('locate.sending');
    const photo = pendingPhoto;

    apiPostPosition(getActiveUserId(), payload)
        .then(data => {
            const showSaved = (savedData) => {
                showSavedCard(savedData);
                setSavedPhoto(savedData, photo);
                hideViews();
                showView('saved');
                showLocateSavedMap(savedData.latitude, savedData.longitude);

                resetSaveOptions();
                // Preview bewusst NICHT verwerfen: der "Back"-Button der Saved-
                // Ansicht kehrt in den Chooser zurück (Weiter/Save erneut möglich).
                selectedPlace = null;
                setFallbackBanner(false);
                document.getElementById('btn-fetch-location').textContent = t('locate.fetchLocation');

                statusText.innerText = t('locate.saved');
                statusText.className = "status-success";

                silentBadgeSync(getActiveUserId());
                checkBackendStatus();
            };

            if (!photo) {
                showSaved(data);
                return;
            }
            // The position is already saved: a failed photo upload must not roll
            // it back, so the confirmation still appears and a toast reports it.
            return apiUploadPhoto(getActiveUserId(), data.id, photo)
                .then(updated => showSaved(updated))
                .catch(err => {
                    console.error('Photo upload failed:', err);
                    showSaved(data);
                    const key = err && err.status === 413 ? 'errors.photoTooLarge' : 'errors.photoFailed';
                    showToast(t(key), 'offline');
                });
        })
        .catch(err => {
            if (err && err.status === 429) {
                showError(t('errors.tooManyRequests'));
                checkBackendStatus();
                return;
            }
            showError(t('locate.backendError', { message: err.message }));
            checkBackendStatus();
        });
}

/* ==========================================================================
   Internal: When a place is selected, save the place's coordinates and use it
   as the saved label. Without a selection (resolved address) the GPS fix
   coordinates are kept. Weather/elevation/accuracy always come from the GPS
   preview.
   ========================================================================== */
function applySelectedPlace(payload) {
    if (!selectedPlace) return;
    const place = selectedPlace;
    payload.latitude = place.latitude;
    payload.longitude = place.longitude;
    payload.osmName = formatPlaceLabel(place);
    if (place.formattedAddress) payload.displayName = place.formattedAddress;
    if (place.street) payload.road = place.street;
    if (place.houseNumber) payload.houseNumber = place.houseNumber;
    if (place.city) payload.city = place.city;
    if (place.country) payload.country = place.country;
    // Persist the place's category so the saved view and history render the
    // same icon the user saw when selecting the place (getLocationIconSvg
    // delegates to getPlaceIconSvg for aroundme categories).
    if (place.primaryCategory) {
        payload.osmCategory = place.primaryCategory;
        payload.osmType = place.secondaryCategory;
    }
}

/* ==========================================================================
   Internal: Snapshot the adopted place's contact details onto the payload.
   History renders them later (unfold a saved entry) and the backend stores them
   with the position — a snapshot by design, because the places cache changes
   and may be gone. Without an adopted place the keys are removed, so a plain
   GPS save never carries details.
   ========================================================================== */
const PLACE_DETAIL_KEYS = ['phone', 'website', 'openingHours', 'wheelchair'];

function applyPlaceDetails(payload, place) {
    PLACE_DETAIL_KEYS.forEach(key => {
        const value = place && typeof place[key] === 'string' ? place[key].trim() : '';
        if (value) {
            payload[key] = value;
        } else {
            delete payload[key];
        }
    });
}

/* ==========================================================================
   Internal: Saver photo (R3)

   One optional photo per moment: picked in the saver, compressed in the browser
   and uploaded right after the position is saved. Only in-memory state; the
   picker resets with the save options and on a language reset.
   ========================================================================== */
let pendingPhoto = null;
let pendingPhotoUrl = null;
let savedPhotoObjectUrl = null;

function updatePhotoPickerUi() {
    const empty = document.getElementById('saver-photo-empty');
    const preview = document.getElementById('saver-photo-preview');
    const img = document.getElementById('saver-photo-img');
    if (!empty || !preview || !img) return;
    if (pendingPhoto && pendingPhotoUrl) {
        img.src = pendingPhotoUrl;
        empty.classList.add('hidden');
        preview.classList.remove('hidden');
    } else {
        img.removeAttribute('src');
        empty.classList.remove('hidden');
        preview.classList.add('hidden');
    }
    updatePhotoSummary();
}

/* Photo accordion (same disclosure pattern as Tag & Comment above it):
   collapsed by default so the save step stays quiet, the header summary
   reports a staged photo while collapsed. */
function getPhotoElements() {
    return {
        section: document.getElementById('saver-photo'),
        toggle: document.getElementById('saver-photo-toggle'),
        summary: document.getElementById('saver-photo-summary')
    };
}

function setPhotoExpanded(expanded) {
    const { section, toggle } = getPhotoElements();
    if (!section) return;
    section.classList.toggle('expanded', expanded);
    if (toggle) toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
}

function updatePhotoSummary() {
    const { summary } = getPhotoElements();
    if (!summary) return;
    const attached = Boolean(pendingPhoto && pendingPhotoUrl);
    summary.textContent = attached ? t('photo.attached') : '';
    summary.classList.toggle('hidden', !attached);
}

function clearPendingPhoto() {
    if (pendingPhotoUrl) URL.revokeObjectURL(pendingPhotoUrl);
    pendingPhoto = null;
    pendingPhotoUrl = null;
    updatePhotoPickerUi();
}

function clearSavedPhoto() {
    if (savedPhotoObjectUrl) URL.revokeObjectURL(savedPhotoObjectUrl);
    savedPhotoObjectUrl = null;
    const block = document.getElementById('saved-photo');
    const img = document.getElementById('saved-photo-img');
    if (img) img.removeAttribute('src');
    if (block) block.classList.add('hidden');
}

function setSavedPhoto(data, blob) {
    clearSavedPhoto();
    const block = document.getElementById('saved-photo');
    const img = document.getElementById('saved-photo-img');
    if (!block || !img) return;
    if (!data || !data.photoKey || !blob) return;
    savedPhotoObjectUrl = URL.createObjectURL(blob);
    img.src = savedPhotoObjectUrl;
    block.classList.remove('hidden');
}

function initPhotoPicker() {
    const input = document.getElementById('saver-photo-input');
    const toggle = document.getElementById('saver-photo-toggle');
    const cameraBtn = document.getElementById('btn-saver-photo-camera');
    const chooseBtn = document.getElementById('btn-saver-photo-choose');
    const removeBtn = document.getElementById('btn-saver-photo-remove');
    if (!input) return;
    if (toggle) {
        toggle.addEventListener('click', () => {
            const { section } = getPhotoElements();
            setPhotoExpanded(!(section && section.classList.contains('expanded')));
        });
    }
    // `capture` switches the same file input to the camera; without it the
    // normal chooser (gallery/files) opens. Desktop browsers ignore it.
    const pick = (useCamera) => {
        if (useCamera) input.setAttribute('capture', 'environment');
        else input.removeAttribute('capture');
        input.click();
    };
    if (cameraBtn) cameraBtn.addEventListener('click', () => pick(true));
    if (chooseBtn) chooseBtn.addEventListener('click', () => pick(false));
    input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        input.value = '';
        if (!file) return;
        compressPhoto(file)
            .then(blob => {
                clearPendingPhoto();
                pendingPhoto = blob;
                pendingPhotoUrl = URL.createObjectURL(blob);
                updatePhotoPickerUi();
            })
            .catch(err => {
                console.error('Photo processing failed:', err);
                showError(t('errors.photoFailed'));
            });
    });
    if (removeBtn) removeBtn.addEventListener('click', clearPendingPhoto);
}

/* ==========================================================================
   Internal: SHARE – send the current selection without saving it

   Same backend share as the History view (short /s/<token> link), but built
   from the live preview: the adopted place when one is selected, otherwise the
   GPS fix. Available on the chooser (address row) and on the saver (LOCATION
   label), so a place can be shared before it ever reaches the history.
   ========================================================================== */
const COPIED_ICON_SVG = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="20 6 9 17 4 12"></polyline>
    </svg>`;

function currentShareTarget() {
    const cached = getCachedLocatePosition();
    if (!cached) return null;

    const place = selectedPlace;
    const address = place ? formatPlaceLabel(place) : formatShortAddress(cached);
    const lat = place ? place.latitude : cached.latitude;
    const lon = place ? place.longitude : cached.longitude;
    if (lat === undefined || lat === null || lon === undefined || lon === null) return null;

    const moment = describeMoment(cached);
    return { address, moment, latitude: lat, longitude: lon };
}

/* Icon-only buttons cannot reuse showCopied() (it swaps the label for "Copied!").
   The native share sheet already gives OS feedback, so only the clipboard
   fallback flashes a check mark. */
function flashCopied(btn) {
    if (!btn || btn.classList.contains('is-copied')) return;
    btn.classList.add('is-copied');
    const original = btn.innerHTML;
    btn.innerHTML = COPIED_ICON_SVG;
    setTimeout(() => {
        btn.innerHTML = original;
        btn.classList.remove('is-copied');
    }, 1500);
}

function handleShareLocation(btn, userId) {
    const target = currentShareTarget();
    if (!target || btn.dataset.busy) return;
    btn.dataset.busy = '1';
    apiCreateShare(userId, {
        kind: 'place',
        payload: {
            title: target.address,
            subtitle: target.moment,
            lat: Number(target.latitude),
            lon: Number(target.longitude)
        }
    })
        .then(share => shareLocation(target.address, share.url, target.moment))
        .then(copied => {
            if (copied) flashCopied(btn);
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
   Internal: CONTINUE – switch to the saver view, pre-filled with the
   selected location (resolved address or chosen place).
   ========================================================================== */
function handleContinue() {
    const cached = getCachedLocatePosition();
    if (!cached) {
        showError(t('locate.noPosition'));
        return;
    }

    fillWeather(saverWeatherIds(), cached);
    setElevation(document.getElementById('saver-elevation'), cached);

    const locationContainer = document.getElementById('saver-location-container');
    if (selectedPlace) {
        const place = selectedPlace;
        const label = formatPlaceLabel(place);
        locationContainer.innerHTML = `${getPlaceIconSvg(place.primaryCategory, place.secondaryCategory)}<span>${escapeHtml(label)}</span>`;
        locationContainer.title = place.formattedAddress || '';
    } else {
        fillAddress(locationContainer, cached);
    }

    renderPlaceInfo(selectedPlace);

    showSaveOptions();
    setPhotoExpanded(false);
    showView('saver');
    // Preview the point that will be saved: the chosen place when one is
    // adopted, otherwise the GPS fix.
    const mapLat = selectedPlace ? selectedPlace.latitude : cached.latitude;
    const mapLon = selectedPlace ? selectedPlace.longitude : cached.longitude;
    showLocateMap(mapLat, mapLon);
}

/* ==========================================================================
   Page Init: Bindet alle Locate-Listener.
   deps = { getActiveUserId, checkBackendStatus, silentBadgeSync }
   ========================================================================== */
export function initLocatePage(deps) {

    initSaveOptions();
    initPhotoPicker();
    // Android/Brave/Desktop sofort (ohne Permission) auf Sensor-Events hören;
    // iOS startet über die Permission im Fetch-Tap weiter unten.
    initCompass();

    // --- FETCH LOCATION / REFRESH Button ---
    document.getElementById('btn-fetch-location').addEventListener('click', () => {
        if (isFetching) return;
        // iOS braucht die Orientation-Permission in einer User-Geste – der Tap
        // auf den Fetch-Button ist dafür der natürliche Ort.
        requestHeadingPermission();
        setFetchBusy(true);
        startGpsWatch(deps);
    });

    // --- Chooser: select resolved address ---
    document.getElementById('res-address-select').addEventListener('click', selectResolvedAddress);

    // --- Share the current location (chooser row + saver label) ---
    ['btn-share-chooser', 'btn-share-saver'].forEach(id => {
        const btn = document.getElementById(id);
        if (btn) btn.addEventListener('click', (e) => {
            e.stopPropagation();
            handleShareLocation(btn, deps.getActiveUserId());
        });
    });

    // --- Chooser: clear the places category filter ---
    const placesFilterClear = document.getElementById('places-filter-clear');
    if (placesFilterClear) {
        placesFilterClear.addEventListener('click', () => setPlaceCategoryFilter(null));
    }

    // --- Chooser: expand/collapse the 3-hour forecast ---
    const weatherToggle = document.getElementById('chooser-weather-toggle');
    if (weatherToggle) {
        weatherToggle.addEventListener('click', () => {
            const disclosure = weatherToggle.closest('.weather-disclosure');
            if (!disclosure || disclosure.classList.contains('weather-disclosure--static')) return;
            setForecastExpanded(!disclosure.classList.contains('expanded'));
        });
    }

    // --- Chooser: CONTINUE to saver view ---
    document.getElementById('btn-locate-continue').addEventListener('click', handleContinue);

    // --- Saver: BACK to chooser view (no backend reload – the chooser state
    //     and the cached preview are still in the DOM) ---
    document.getElementById('btn-back').addEventListener('click', () => showView('chooser'));

    // --- Saved: BACK to the chooser view (weather, resolved address and places
    //     are still in the DOM; the preview cache is kept) ---
    document.getElementById('btn-saved-back').addEventListener('click', () => {
        showView('chooser');
        document.getElementById('btn-fetch-location').textContent = t('locate.refresh');
        const statusText = document.getElementById('status');
        statusText.innerText = lastPreviewLabel
            ? t('locate.previewFrom', { time: lastPreviewLabel })
            : t('locate.preview');
        statusText.className = 'status-preview';
    });

    // --- SAVE LOCATION Button ---
    document.getElementById('track-btn').addEventListener('click', () => {
        const cached = getCachedLocatePosition();
        if (!cached) {
            showError(t('locate.noPosition'));
            return;
        }

        // The saver step hides the top status line; reveal it again for the
        // save progress and any error feedback.
        setStatusVisible(true);

        const statusText = document.getElementById('status');
        statusText.innerText = t('locate.saving');
        statusText.className = "status-loading";

        const payload = {
            ...cached,
            userId:    deps.getActiveUserId(),
            timestamp: new Date().toISOString(),
            savedLocalTime: localIsoDateTime()
        };

        // Forecast is display-only; never send/persist it with the position.
        delete payload.forecast;

        const tag = getSelectedTag();
        if (tag) {
            payload.tag = tag;
        } else {
            delete payload.tag;
        }

        const comment = getSaveOptionsElements().comment ? getSaveOptionsElements().comment.value.trim() : '';
        if (comment) {
            payload.comment = comment;
        } else {
            delete payload.comment;
        }

        applySelectedPlace(payload);
        applyPlaceDetails(payload, selectedPlace);

        sendPositionToBackend(payload, deps);
    });

    // Initial status line: time-of-day greeting (with the nickname if cached).
    showReadyGreeting();
}

/* ==========================================================================
   Language-Change Support: reset the Locate page to a clean, correctly
   translated initial state. Called from app.js on "i18n:languagechanged".
   An unsaved preview is discarded (the user changes the language rarely), and
   any in-flight preview/places fetch is invalidated so it cannot repaint the
   reset UI with stale-language content.
   ========================================================================== */
export function resetLocatePage() {
    fetchEpoch += 1; // invalidiert eine evtl. laufende Vorschau/Places-Runde

    setFetchBusy(false);
    hideLastFixPrompt();
    // Dynamische Banner entfernen, damit sie beim nächsten Mal mit dem neuen
    // Sprachtext neu aufgebaut werden (ensure* würde sonst early-returnen).
    document.getElementById(OFFLINE_BANNER_ID)?.remove();
    document.getElementById(FALLBACK_BANNER_ID)?.remove();

    hideViews();
    selectedPlace = null;
    loadedPlaces = [];
    placeCategoryFilter = null;
    expandedPlaceId = null;
    expandedRow = null;
    lastPreviewLabel = '';
    setCachedLocatePosition(null);
    renderForecast(null);
    renderPlaceInfo(null);
    resetSaveOptions();
    clearSavedPhoto();

    showReadyGreeting();

    const fetchBtn = document.getElementById('btn-fetch-location');
    if (fetchBtn) fetchBtn.textContent = t('locate.fetchLocation');

    const placesList = document.getElementById('places-list');
    if (placesList) placesList.innerHTML = '';
    hidePlacesFilter();
    const placesCard = document.getElementById('places-card');
    if (placesCard) {
        placesCard.classList.add('hidden');
        placesCard.removeAttribute('aria-busy');
    }
}
