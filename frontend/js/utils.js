import { t, getLocaleTag } from './i18n.js';

/* ==========================================================================
   Date Formatting Utility
   ========================================================================== */

/* The wall-clock date and time at the place a position was saved, as an ISO
   local date-time without offset ("2026-12-14T19:32:00"), taken from the device
   clock for POST /positions. `timestamp` stays the absolute instant; this is
   what the History header and later day grouping display. */
export function localIsoDateTime(date = new Date()) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
        + `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/* Parses the server's savedLocalTime into a Date whose *local* components are
   exactly those wall-clock values, so toLocaleString shows the time as it was at
   the place (and the Today/Yesterday buckets compare calendar days of that
   place). Returns null for anything missing or malformed. */
function parseLocalDateTime(value) {
    if (typeof value !== 'string') return null;
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
    if (!match) return null;
    const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]),
        Number(match[4]), Number(match[5]), Number(match[6] || 0));
    return isNaN(d.getTime()) ? null : d;
}

export function formatRelativeDate(timestamp, savedLocalTime) {
    const local = parseLocalDateTime(savedLocalTime);
    if (!timestamp && !local) return t('date.unknown');
    // Prefer the save location's own wall clock; rows saved before savedLocalTime
    // existed (or without it) keep being interpreted in the viewer's timezone.
    const d = local || new Date(timestamp);
    if (isNaN(d.getTime())) return t('date.unknown');

    const now = new Date();
    const todayStart     = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterdayStart = new Date(todayStart.getTime() - 86400000);
    const threeDaysAgoStart = new Date(yesterdayStart.getTime() - 2 * 86400000);

    const localeTag = getLocaleTag();
    const timeStr = d.toLocaleString(localeTag, { hour: '2-digit', minute: '2-digit' });

    if (d >= todayStart) {
        return t('date.today', { time: timeStr });
    } else if (d >= yesterdayStart) {
        return t('date.yesterday', { time: timeStr });
    } else if (d >= threeDaysAgoStart) {
        const weekday = d.toLocaleString(localeTag, { weekday: 'long' });
        return t('date.weekday', { weekday, time: timeStr });
    } else {
        return d.toLocaleString(localeTag, {
            day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit'
        });
    }
}

/* Absolute date + time label for story cards: the saved place's own wall
   clock (savedLocalTime first, timestamp fallback), never relative wording
   such as "Today" that would go stale on a shared image. */
export function formatStoryDateTime(timestamp, savedLocalTime) {
    const local = parseLocalDateTime(savedLocalTime);
    const d = local || new Date(timestamp);
    if (isNaN(d.getTime())) return '';
    const localeTag = getLocaleTag();
    const datePart = d.toLocaleDateString(localeTag, {
        weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'
    });
    const timePart = d.toLocaleTimeString(localeTag, { hour: '2-digit', minute: '2-digit' });
    return `${datePart} · ${timePart}`;
}

/* ==========================================================================
   Global Helper: Semantic Address Formatter
   ========================================================================== */
export function formatShortAddress(pos) {
    if (!pos) return t('common.unknownLocation');
    let shortAddress = '';

    if (pos.osmName && pos.osmName.trim() !== '') {
        shortAddress = pos.osmName;
    } else if (pos.road && pos.houseNumber) {
        shortAddress = `${pos.road} ${pos.houseNumber}`;
    } else if (pos.road) {
        shortAddress = pos.road;
    } else {
        return pos.displayName || t('common.latLon', {
            lat: pos.latitude.toFixed(4),
            lon: pos.longitude.toFixed(4)
        });
    }

    if (pos.city) shortAddress += `, ${pos.city}`;
    if (pos.country) shortAddress += `, ${pos.country}`;

    return shortAddress;
}

/* Story Card location label (collections and single places): place name +
   city only, no street/country. Adopted places store "Name, street houseNumber"
   in osmName, so take the segment before the first comma; plain GPS saves fall
   back to the city. */
export function formatStoryPlaceLabel(pos) {
    const rawName = String((pos && pos.osmName) || '').trim();
    const name = rawName ? rawName.split(',')[0].trim() : '';
    const city = String((pos && pos.city) || '').trim();
    if (name && city) return `${name}, ${city}`;
    if (name) return name;
    if (city) return city;
    return t('common.unknownLocation');
}

/* Story Card sub-heading: street + house number only (no city/country, which
   are already in the heading). Prefers the stored road/houseNumber fields;
   falls back to the street segment of an adopted-place osmName ("Name, street
   number") or the first segment of displayName when it is not just the city. */
export function formatStoryPlaceAddress(pos) {
    if (!pos) return '';
    const road = String(pos.road || '').trim();
    const houseNumber = String(pos.houseNumber || '').trim();
    if (road || houseNumber) {
        return [road, houseNumber].filter(Boolean).join(' ');
    }
    const rawName = String(pos.osmName || '').trim();
    if (rawName.includes(',')) {
        const rest = rawName.split(',').slice(1).join(',').trim();
        if (rest) return rest;
    }
    const display = String(pos.displayName || '').trim();
    if (display) {
        const first = display.split(',')[0].trim();
        const city = String(pos.city || '').trim().toLowerCase();
        if (first && first.toLowerCase() !== city) return first;
    }
    return '';
}

/* ==========================================================================
   Global Helper: Share a saved location

   The share sheet hands `text` and `url` to the target app and ignores
   `title` almost everywhere (Android, WhatsApp, Telegram, SMS).

   A native share therefore sends only a short lead-in (in the sender's app
   language; `leadInKey` lets collections use a collection-specific phrase) plus
   the link: chat apps unfurl the link into the page's preview card, which
   already names the content, so repeating it in the text would show everything
   twice. The clipboard fallback (desktop Firefox, embedded browsers) has no
   preview at all and keeps the readable `address — moment` message instead of
   degrading to a bare URL.

   The link is a short, opaque locate.me URL created by the backend
   (POST /api/shares, see api.js), so the message needs no brand prefix.

   Resolves to true only when the message reached the clipboard, so the caller
   can show its "copied" feedback; a native share (or a user cancel) resolves
   false because the OS already gave feedback.
   ========================================================================== */
export function shareLocation(address, shareUrl, detail, leadInKey = 'share.leadIn') {
    if (navigator.share) {
        return navigator.share({ title: 'locate.me', text: t(leadInKey), url: shareUrl })
            .then(() => false)
            .catch(err => {
                console.log('Share cancelled or failed:', err.message);
                return false;
            });
    }
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
        return Promise.resolve(false);
    }
    const text = detail ? `${address} — ${detail}` : address;
    return navigator.clipboard.writeText(`${text}\n${shareUrl}`)
        .then(() => true)
        .catch(() => false);
}

/* Swaps a share button's label for "Copied!" and back, remembering the original
   markup so the icon survives. The is-copied guard keeps a rapid second tap
   from capturing the temporary label as the thing to restore. */
export function showCopied(btn) {
    if (btn.classList.contains('is-copied')) return;
    btn.classList.add('is-copied');
    const originalHTML = btn.innerHTML;
    btn.textContent = t('history.copied');
    setTimeout(() => {
        btn.innerHTML = originalHTML;
        btn.classList.remove('is-copied');
    }, 1500);
}

/* ==========================================================================
   Global Helper: AroundMe Place Label Formatter
   Formats a selected place as "Name, <street> <houseNumber>" for the chooser
   address box, the saver LOCATION row and the saved position label.
   ========================================================================== */
export function formatPlaceLabel(place) {
    if (!place) return t('common.unknownLocation');
    const name = place.name || place.formattedAddress || t('common.selectedPlace');
    const street = (place.street || '').trim();
    const houseNumber = (place.houseNumber || '').trim();

    if (street && houseNumber) return `${name}, ${street} ${houseNumber}`;
    if (street) return `${name}, ${street}`;
    if (houseNumber) return `${name}, ${houseNumber}`;
    return name;
}

/* ==========================================================================
   Utilities
   ========================================================================== */
export function formatDistanceMeters(meters) {
    const m = parseFloat(meters);
    if (isNaN(m)) return '';
    if (m < 1000) return `${Math.round(m)} m`;
    return `${(m / 1000).toFixed(1)} km`;
}

/* Distance (km) from which History switches to approximations: the chip drops
   the decimals for a tilde value ("~437 km") and the travel times collapse to
   whole hours ("~7h"). Shared so both flip at exactly the same distance. */
export const APPROX_DISTANCE_KM = 300;

/* Distance in kilometres (the backend reports History distances in km).
   Short and locale-neutral: "300 m" below 1 km, one decimal up to
   APPROX_DISTANCE_KM, rounded with a tilde from there on (mirrors the compact
   travel-time style). */
export function formatDistanceKm(km) {
    const v = parseFloat(km);
    if (isNaN(v)) return '';
    if (v < 1) return `${Math.round(v * 1000)} m`;
    if (v < APPROX_DISTANCE_KM) return `${v.toFixed(1)} km`;
    return `~${Math.round(v)} km`;
}

export function formatTravelTime(minutes, compact = false) {
    const total = Math.round(minutes);
    if (compact) {
        const h = Math.round(total / 60);
        return `~${h}h`;
    }
    if (total < 60) return `${total} min`;
    const h = Math.floor(total / 60);
    const m = total % 60;
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/* ==========================================================================
   Compass: bearing -> 8-point cardinal direction, localized
   Client-side port of the backend's Geoboxing.bearingDegrees/compassPoint, so
   the History view can derive a direction from two coordinate pairs without an
   extra request. The Places API keeps sending the English abbreviation
   (`direction`); directionShort()/directionName() map it to the user's
   language via the `direction.*` locale keys.
   ========================================================================== */
const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const DEG_TO_RAD = Math.PI / 180;

/* Initial great-circle bearing in degrees, clockwise from north, 0..360.
   NaN when a coordinate is missing or not a number. */
export function bearingDegrees(lat1, lon1, lat2, lon2) {
    if (![lat1, lon1, lat2, lon2].every(v => typeof v === 'number' && !isNaN(v))) return NaN;

    const phi1 = lat1 * DEG_TO_RAD;
    const phi2 = lat2 * DEG_TO_RAD;
    const dLon = (lon2 - lon1) * DEG_TO_RAD;
    const y = Math.sin(dLon) * Math.cos(phi2);
    const x = Math.cos(phi1) * Math.sin(phi2)
            - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);

    return (Math.atan2(y, x) / DEG_TO_RAD + 360) % 360;
}

/* 8-point compass direction for a bearing, or '' when the bearing is not a
   number. Same 45° bucketing as the backend. A bearing of 0 (identical
   points) maps to 'N'; callers suppress it via the distance check. */
export function compassPoint(bearing) {
    if (typeof bearing !== 'number' || isNaN(bearing)) return '';
    return COMPASS_POINTS[Math.round(bearing / 45) % 8];
}

/* Localized short direction letters ('NO' in German) for inline use. */
export function directionShort(abbr) {
    const key = String(abbr || '').trim().toUpperCase();
    if (!key) return '';
    return COMPASS_POINTS.includes(key) ? t(`direction.${key.toLowerCase()}`) : key;
}

/* Localized full direction name ('Nordosten') for tooltips / aria-labels. */
export function directionName(abbr) {
    const key = String(abbr || '').trim().toUpperCase();
    if (!key) return '';
    return COMPASS_POINTS.includes(key) ? t(`direction.${key.toLowerCase()}Name`) : key;
}

/* Screen-Rotation eines Richtungspfeils: wo liegt das Ziel relativ zu dem, was
   auf dem Display oben ist? `heading` ist der von js/ui/compass.js emittierte
   NADEL-Winkel (die Rotation, die eine nach Norden zeigende Nadel braucht, also
   -Blickrichtung), `bearing` die Nord-Peilung zum Ziel. Der Pfeil zeigt nach
   Norden, wenn heading = 0; ein Ziel mit Peilung bearing liegt dann um bearing
   weiter im Uhrzeigersinn, also screen = bearing + heading.
   Ohne heading (0) bleibt der Pfeil bei der Nord-Peilung stehen – das ist der
   graceful Fallback, wenn die Sensor-Permission fehlt. */
export function arrowRotation(bearing, heading) {
    if (typeof bearing !== 'number' || isNaN(bearing)) return NaN;
    const h = typeof heading === 'number' && !isNaN(heading) ? heading : 0;
    return ((bearing + h) % 360 + 360) % 360;
}

/* Kürzester Weg von prev nach target: liefert prev + delta, damit eine CSS-
   Transition beim 359°->0°-Wrap nicht rückwärts durch die ganze Skala dreht.
   prev === null (erster Wert) ergibt den normalisierten target. */
export function shortestPathRotation(prev, target) {
    const norm = (target % 360 + 360) % 360;
    if (prev === null || prev === undefined || isNaN(prev)) return norm;
    let delta = norm - (((prev % 360) + 360) % 360);
    if (delta > 180)  delta -= 360;
    if (delta < -180) delta += 360;
    return prev + delta;
}

/* Haversine-Distanz in Metern zwischen zwei Koordinaten (R = 6 371 000 m).
   Frontend-Pendant zu DistanceCalculator.haversine (liefert dort km) – wird
   benutzt, um Fixes auf echte Bewegung zu prüfen, bevor die Richtungspfeile
   neu berechnet werden. NaN bei unbrauchbaren Koordinaten. */
export function distanceMeters(lat1, lon1, lat2, lon2) {
    if (![lat1, lon1, lat2, lon2].every(v => typeof v === 'number' && !isNaN(v))) return NaN;

    const R = 6371000;
    const phi1 = lat1 * DEG_TO_RAD;
    const phi2 = lat2 * DEG_TO_RAD;
    const dPhi = (lat2 - lat1) * DEG_TO_RAD;
    const dLambda = (lon2 - lon1) * DEG_TO_RAD;
    const a = Math.sin(dPhi / 2) ** 2
            + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/* ==========================================================================
   Global Helper: Inline SVG Travel Mode Icon Renderer (walk / bike / drive)
   ========================================================================== */
export function getTravelIconSvg(mode) {
    const svgAttrs = `class="travel-mode-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;

    switch (mode) {
        case 'walk':
            return `<svg ${svgAttrs}><path d="M4 6h5.426a1 1 0 0 1 .863 .496l1.064 1.823a3 3 0 0 0 1.896 1.407l4.677 1.114a4 4 0 0 1 3.074 3.89v2.27a1 1 0 0 1 -1 1h-16a1 1 0 0 1 -1 -1v-10a1 1 0 0 1 1 -1"></path><path d="M14 13l1 -2"></path><path d="M8 18v-1a4 4 0 0 0 -4 -4h-1"></path><path d="M10 12l1.5 -3"></path></svg>`;
        case 'bike':
            return `<svg ${svgAttrs}><circle cx="5.5" cy="17.5" r="3.5"></circle><circle cx="18.5" cy="17.5" r="3.5"></circle><path d="M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2z"></path><path d="M12 17.5V14l-3.5-3 4-3 2.5 3.5h2.5"></path><path d="M8.5 11l-3 1"></path></svg>`;
        case 'drive':
            return `<svg ${svgAttrs}><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H8c-.6 0-1.1.2-1.4.6L5 8H3c-.6 0-1 .4-1 1v7c0 .6.4 1 1 1h2"></path><circle cx="7" cy="17" r="2"></circle><circle cx="17" cy="17" r="2"></circle></svg>`;
        default:
            return `<svg ${svgAttrs}><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;
    }
}

export function formatElevation(value) {
    if (value === undefined || value === null || isNaN(parseFloat(value))) return null;
    const elevation = parseFloat(value);
    const formatted = Number.isInteger(elevation) ? elevation.toString() : elevation.toFixed(1);
    return `${formatted} m`;
}

export function getWeatherText(code) {
    if (code === undefined || code === null) return t('weather.unknown');

    switch (true) {
        case (code === 0): return t('weather.clearSky');
        case (code === 1): return t('weather.mainlyClear');
        case (code === 2): return t('weather.partlyCloudy');
        case (code === 3): return t('weather.overcast');
        case (code >= 45 && code <= 48): return t('weather.fog');
        case (code >= 51 && code <= 55): return t('weather.drizzle');
        case (code === 56 || code === 57): return t('weather.freezingDrizzle');
        case (code >= 61 && code <= 65): return t('weather.rain');
        case (code === 66 || code === 67): return t('weather.freezingRain');
        case (code >= 71 && code <= 75): return t('weather.snowFall');
        case (code === 77): return t('weather.snowGrains');
        case (code >= 80 && code <= 82): return t('weather.rainShowers');
        case (code === 85 || code === 86): return t('weather.snowShowers');
        case (code === 95): return t('weather.thunderstorm');
        case (code === 96 || code === 99): return t('weather.thunderstormHail');
        default: return t('weather.unknown');
    }
}

/* ==========================================================================
   Global Helper: Pure, lightweight Inline SVG Weather Icon Renderer
   ========================================================================== */
export function getWeatherIconSvg(code, isDay = true) {
    const svgAttrs = `class="embedded-weather-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
    const svgAttrsStrong = `class="embedded-weather-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"`;
    const fallbackIcon = `<svg ${svgAttrs}><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;

    if (code === undefined || code === null) return fallbackIcon;

    const sunIcon = `<svg ${svgAttrsStrong}><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>`;
    const moonIcon = `<svg ${svgAttrsStrong}><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>`;
    const cloudIcon = `<svg ${svgAttrs}><path d="M17.5 19A3.5 3.5 0 0 0 21 15.5c0-2.79-2.54-4.5-5-4.5-.42-1.03-1.42-2.5-3.5-2.5a4.5 4.5 0 0 0-4.5 4.5c0 .14 0 .27.02.4A4 4 0 0 0 4 17a3.5 3.5 0 0 0 3.5 3.5h10z"></path></svg>`;
    const cloudMoonIcon = `<svg ${svgAttrs}><g transform="translate(6.2 -1.4) scale(0.62)"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></g><g transform="translate(-0.6 2.6) scale(0.9)"><path d="M17.5 19A3.5 3.5 0 0 0 21 15.5c0-2.79-2.54-4.5-5-4.5-.42-1.03-1.42-2.5-3.5-2.5a4.5 4.5 0 0 0-4.5 4.5c0 .14 0 .27.02.4A4 4 0 0 0 4 17a3.5 3.5 0 0 0 3.5 3.5h10z"></path></g></svg>`;
    const sunCloudIcon = `<svg ${svgAttrs}><g transform="translate(7 -1) scale(0.55)"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></g><g transform="translate(-0.6 2.6) scale(0.9)"><path d="M17.5 19A3.5 3.5 0 0 0 21 15.5c0-2.79-2.54-4.5-5-4.5-.42-1.03-1.42-2.5-3.5-2.5a4.5 4.5 0 0 0-4.5 4.5c0 .14 0 .27.02.4A4 4 0 0 0 4 17a3.5 3.5 0 0 0 3.5 3.5h10z"></path></g></svg>`;

    switch (true) {
        case (code === 0):
            return isDay ? sunIcon : moonIcon;
        case (code === 1 || code === 2):
            // Mainly clear / partly cloudy: sun or moon behind a cloud.
            return isDay ? sunCloudIcon : cloudMoonIcon;
        case (code === 3):
            // Overcast hides the sky.
            return cloudIcon;
        case (code >= 45 && code <= 48):
            return `<svg ${svgAttrs}><line x1="5" y1="8" x2="19" y2="8"></line><line x1="3" y1="12" x2="21" y2="12"></line><line x1="6" y1="16" x2="18" y2="16"></line></svg>`;
        case ((code >= 51 && code <= 57) || (code >= 61 && code <= 67) || (code >= 80 && code <= 82)):
            return `<svg ${svgAttrs}><line x1="16" y1="13" x2="16" y2="21"></line><line x1="8" y1="13" x2="8" y2="21"></line><line x1="12" y1="15" x2="12" y2="23"></line><path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"></path></svg>`;
        case ((code >= 71 && code <= 75) || code === 77 || code === 85 || code === 86):
            return `<svg ${svgAttrs}><line x1="12" y1="2" x2="12" y2="22"></line><line x1="2" y1="12" x2="22" y2="12"></line><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line><line x1="4.93" y1="19.07" x2="19.07" y2="4.93"></line></svg>`;
        case (code === 95 || code === 96 || code === 99):
            return `<svg ${svgAttrs}><path d="M19 16.9A5 5 0 0 0 18 7h-1.26a8 8 0 1 0-11.62 8.58"></path><polyline points="13 11 9 17 12 17 11 23 15 17 12 17 13 11"></polyline></svg>`;
        default:
            return fallbackIcon;
    }
}

/* ==========================================================================
   UV Index: Level classification (WHO thresholds)
   ========================================================================== */
export function getUvLevel(value) {
    if (value === undefined || value === null || isNaN(parseFloat(value))) return null;
    const uv = parseFloat(value);
    if (uv < 3)  return 'low';
    if (uv < 6)  return 'medium';
    if (uv < 8)  return 'high';
    return 'very-high';
}

/* ==========================================================================
   The Moment: one human line about the conditions when a position was saved

   Built only from data the position already stores (weather code, temperature,
   UV index, elevation) — no backend call, no AI. Fragments are comma-joined
   WITHOUT a sentence template or any verb, so the four languages cannot break
   on grammar ("Klarer Himmel, 21 °C, UV hoch, 521 m ü. NN").
   Missing fields are skipped instead of printed as null/"Unknown": legacy rows
   often carry a temperature but no UV index or elevation.
   ========================================================================== */
export function describeMoment(pos) {
    if (!pos) return '';
    const parts = [];

    const code = (pos.weatherCode !== undefined && pos.weatherCode !== null)
        ? parseInt(pos.weatherCode, 10) : null;
    if (code !== null) {
        const condition = getWeatherText(code);
        // getWeatherText() falls back to the localized "Unknown"; an unusable
        // code must not turn into a fragment of its own.
        if (condition !== t('weather.unknown')) parts.push(condition);
    }

    const temp = parseFloat(pos.temperature);
    if (!isNaN(temp)) parts.push(`${Math.round(temp)} °C`);

    const uv = parseFloat(pos.uvIndex);
    if (!isNaN(uv)) {
        const level = getUvLevel(uv);
        if (level) parts.push(t(`moment.uv.${level}`));
    }

    const elevation = parseFloat(pos.elevation);
    if (!isNaN(elevation)) {
        const meters = Math.round(elevation);
        parts.push(meters < 0
            ? t('moment.belowSea', { value: Math.abs(meters) })
            : t('moment.aboveSea', { value: meters }));
    }

    return parts.join(', ');
}

/* ==========================================================================
   Forecast: "HH:MM" label from an Open-Meteo ISO timestamp. Open-Meteo returns
   the location's local time (weather.timezone=auto) without an offset, so the
   string is sliced directly instead of going through new Date(), which would
   re-interpret it in the device timezone.
   ========================================================================== */
export function formatForecastTime(iso) {
    if (typeof iso !== 'string') return '-';
    const match = iso.match(/T(\d{2}:\d{2})/);
    return match ? match[1] : iso;
}

/* ==========================================================================
   Global Helper: Pure, lightweight Inline SVG Location Icon Renderer
   ========================================================================== */
export function getLocationIconSvg(category, type) {
    const svgAttrs = `viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"`;
    const defaultIcon = `<svg ${svgAttrs}><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>`;

    if (!category) return defaultIcon;

    // AroundMe place categories (adopted as osmCategory on save) use the same
    // icons as the places list, so history and the saved view keep showing the
    // icon the user saw when selecting the place.
    if (['catering', 'commercial', 'healthcare', 'leisure', 'entertainment', 'service', 'tourism', 'accommodation', 'sport', 'public_transport'].includes(category)) {
        return getPlaceIconSvg(category, type);
    }

    switch (category) {
        case 'building':
            return `<svg ${svgAttrs}><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>`;
        case 'highway':
        case 'railway':
            if (['bus_stop', 'platform', 'station'].includes(type)) {
                return `<svg ${svgAttrs}><rect x="6" y="3" width="12" height="16" rx="2"></rect><line x1="9" y1="19" x2="7" y2="22"></line><line x1="15" y1="19" x2="17" y2="22"></line><circle cx="9" cy="15" r="1"></circle><circle cx="15" cy="15" r="1"></circle><path d="M6 9h12"></path></svg>`;
            }
            return `<svg ${svgAttrs}><line x1="18" y1="21" x2="14" y2="3"></line><line x1="6" y1="21" x2="10" y2="3"></line><line x1="12" y1="3" x2="12" y2="21" stroke-dasharray="3,3"></line></svg>`;
        case 'shop':
        case 'craft':
            return `<svg ${svgAttrs}><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path><line x1="3" y1="6" x2="21" y2="6"></line><path d="M16 10a4 4 0 0 1-8 0"></path></svg>`;
        case 'leisure':
        case 'landuse':
        case 'natural':
            return `<svg ${svgAttrs}><path d="M12 19V5M12 5a4 4 0 0 0-4 4c0 2.5 2.5 5 4 7m0-11a4 4 0 0 1 4 4c0 2.5-2.5 5-4 7m-3 3h6"></path></svg>`;
        case 'amenity':
            if (['restaurant', 'cafe', 'fast_food', 'bar'].includes(type)) {
                return `<svg ${svgAttrs}><path d="M18 8h1a4 4 0 0 1 0 8h-1M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"></path><line x1="6" y1="1" x2="6" y2="4"></line><line x1="10" y1="1" x2="10" y2="4"></line><line x1="14" y1="1" x2="14" y2="4"></line></svg>`;
            }
            return `<svg ${svgAttrs}><path d="M3 21h18M3 10h18M3 7l9-4 9 4M7 10v7M12 10v7M17 10v7"></path></svg>`;
        case 'historic':
            return `<svg ${svgAttrs}><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>`;
        case 'waterway':
            return `<svg ${svgAttrs}><path d="M12 22a7 7 0 0 0 7-7c0-4-7-13-7-13s-7 9-7 13a7 7 0 0 0 7 7z"></path></svg>`;
        default:
            return defaultIcon;
    }
}

/* ==========================================================================
   Global Helper: Inline SVG Place Icon Renderer (AroundMe places)
   Geoapify categories: catering / commercial / healthcare / leisure /
   entertainment / service / tourism / accommodation / sport / public_transport.
   Tourism sights (and the legacy `tourism.attraction`) get a dedicated camera
   glyph; other tourism subcategories use the generic star. Accommodation uses a
   bed; sport uses a trophy, with a dumbbell for sport.fitness. Public transport
   uses the bus glyph already used for OSM bus stops (`getLocationIconSvg`).
   ========================================================================== */
export function getPlaceIconSvg(primaryCategory, secondaryCategory) {
    const svgAttrs = `viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"`;
    const defaultIcon = `<svg ${svgAttrs}><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>`;

    switch (primaryCategory) {
        case 'catering':
            return `<svg ${svgAttrs}><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"></path><path d="M7 2v20"></path><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"></path></svg>`;
        case 'commercial':
            return `<svg ${svgAttrs}><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path><line x1="3" y1="6" x2="21" y2="6"></line><path d="M16 10a4 4 0 0 1-8 0"></path></svg>`;
        case 'healthcare':
            return `<svg ${svgAttrs}><path d="M10 3h4v6h6v4h-6v6h-4v-6H4v-4h6z"></path></svg>`;
        case 'leisure':
            // A sun instead of the old tree glyph: at 16px the tree (trunk +
            // leaf arcs + ground line) read as a balloon. The sun is
            // unmistakable and stands for outdoor leisure (parks, sports
            // grounds, playgrounds). OSM `landuse`/`natural` keep the tree.
            return `<svg ${svgAttrs}><circle cx="12" cy="12" r="4"></circle><line x1="12" y1="2" x2="12" y2="4"></line><line x1="12" y1="20" x2="12" y2="22"></line><line x1="2" y1="12" x2="4" y2="12"></line><line x1="20" y1="12" x2="22" y2="12"></line><line x1="4.9" y1="4.9" x2="6.3" y2="6.3"></line><line x1="17.7" y1="17.7" x2="19.1" y2="19.1"></line><line x1="4.9" y1="19.1" x2="6.3" y2="17.7"></line><line x1="17.7" y1="6.3" x2="19.1" y2="4.9"></line></svg>`;
        case 'entertainment':
            return `<svg ${svgAttrs}><rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"></rect><line x1="7" y1="2" x2="7" y2="22"></line><line x1="17" y1="2" x2="17" y2="22"></line><line x1="2" y1="12" x2="22" y2="12"></line><line x1="2" y1="7" x2="7" y2="7"></line><line x1="2" y1="17" x2="7" y2="17"></line><line x1="17" y1="17" x2="22" y2="17"></line><line x1="17" y1="7" x2="22" y2="7"></line></svg>`;
        case 'service':
            return `<svg ${svgAttrs}><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"></path></svg>`;
        case 'public_transport':
            // Same bus glyph as the OSM bus stops in `getLocationIconSvg`, so
            // legacy cache rows and custom `geoapify.categories` entries stay
            // recognizable.
            return `<svg ${svgAttrs}><rect x="6" y="3" width="12" height="16" rx="2"></rect><line x1="9" y1="19" x2="7" y2="22"></line><line x1="15" y1="19" x2="17" y2="22"></line><circle cx="9" cy="15" r="1"></circle><circle cx="15" cy="15" r="1"></circle><path d="M6 9h12"></path></svg>`;
        case 'accommodation':
            return `<svg ${svgAttrs}><path d="M3 18v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6"></path><path d="M3 15h18"></path><path d="M7 10V7a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v3"></path><path d="M6 18v2"></path><path d="M18 18v2"></path></svg>`;
        case 'sport':
            // `sport.fitness` (and fitness stations) use a dumbbell; the
            // broader top-level `sport` category uses a trophy.
            if (secondaryCategory === 'fitness' || secondaryCategory === 'fitness_station') {
                return `<svg ${svgAttrs}><path d="M6 7v10"></path><path d="M18 7v10"></path><path d="M3 9v6"></path><path d="M21 9v6"></path><path d="M6 12h12"></path></svg>`;
            }
            return `<svg ${svgAttrs}><path d="M8 21h8"></path><path d="M12 17v4"></path><path d="M7 4h10v5a5 5 0 0 1-10 0V4z"></path><path d="M7 6H4a3 3 0 0 0 3 3"></path><path d="M17 6h3a3 3 0 0 1-3 3"></path></svg>`;
        case 'tourism':
            // Sights (formerly configured as `tourism.attraction`) use a camera
            // glyph; Geoapify also returns deeper categories such as
            // `tourism.sights.museum`, which arrive as `sights.museum` here.
            // All other tourism subcategories keep the generic tourism star.
            if (secondaryCategory === 'attraction' || (secondaryCategory || '').startsWith('sights')) {
                return `<svg ${svgAttrs}><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>`;
            }
            return `<svg ${svgAttrs}><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>`;
        default:
            return defaultIcon;
    }
}

/* ==========================================================================
   Global Helper: Localized AroundMe category name
   The place filter is icon-only and therefore language-neutral; the category
   name is only needed for tooltips, accessible names and the active chip.
   Categories without a label (legacy cache rows or a category newly added to
   `geoapify.categories`) fall back to a generic localized name – never to the
   raw Geoapify identifier, which would surface English ids such as
   `public_transport` in every language.
   ========================================================================== */
export function placeCategoryLabel(category) {
    if (!category) return '';
    const key = `places.category.${category}`;
    const label = t(key);
    return label === key ? t('places.category.other') : label;
}

/* ==========================================================================
   Global Helper: Inline SVG icon Renderer for a place's contact/metadata
   details (phone / website / opening hours / wheelchair) on the saver screen.
   ========================================================================== */
export function getPlaceInfoIconSvg(kind) {
    const svgAttrs = `viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"`;

    switch (kind) {
        case 'phone':
            return `<svg ${svgAttrs}><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>`;
        case 'website':
            return `<svg ${svgAttrs}><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>`;
        case 'openingHours':
            return `<svg ${svgAttrs}><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>`;
        case 'wheelchair':
            return `<svg ${svgAttrs}><circle cx="16" cy="4" r="1"></circle><path d="m18 19 1-7-6 1"></path><path d="m5 8 3-3 5.5 3-2.36 3.5"></path><path d="M4.24 14.5a5 5 0 0 0 6.88 6"></path><path d="M13.76 17.5a5 5 0 0 0-6.88-6"></path></svg>`;
        default:
            return `<svg ${svgAttrs}><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;
    }
}

/* ==========================================================================
   Global Helper: HTML escaping for values interpolated into innerHTML.
   ========================================================================== */
export function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

/* ==========================================================================
   Global Helper: Place-details rows (phone / website / opening hours /
   wheelchair). Shared by the saver's PLACE DETAILS card, the places-list
   accordion and the History card accordion, so all three always show the same
   information in the same order. Accepts any object carrying those four fields
   — a Geoapify place or a saved position. Returns an empty string when the
   object carries no detail at all.
   ========================================================================== */
function normalizeWebsite(url) {
    const raw = String(url || '').trim();
    if (!raw) return null;
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
        const parsed = new URL(withScheme);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        return { href: parsed.href, label: parsed.hostname.replace(/^www\./i, '') };
    } catch {
        return null;
    }
}

function telHref(phone) {
    const digits = String(phone || '').replace(/[^+0-9]/g, '');
    return digits ? `tel:${digits}` : null;
}

function placeInfoRow(icon, content) {
    return `<div class="place-info-row">${getPlaceInfoIconSvg(icon)}` +
        `<span class="place-info-content">${content}</span></div>`;
}

export function buildPlaceInfoRows(place) {
    const phone        = place ? String(place.phone        || '').trim() : '';
    const website      = place ? normalizeWebsite(place.website) : null;
    const openingHours = place ? String(place.openingHours || '').trim() : '';
    const wheelchair   = place ? String(place.wheelchair   || '').trim() : '';

    const rows = [];

    const tel = phone ? telHref(phone) : null;
    if (tel) {
        const ariaLabel = t('placeInfo.call', { phone });
        rows.push(placeInfoRow('phone',
            `<a class="place-info-link" href="${escapeHtml(tel)}" aria-label="${escapeHtml(ariaLabel)}">${escapeHtml(phone)}</a>`));
    }

    if (website) {
        rows.push(placeInfoRow('website',
            `<a class="place-info-link" href="${escapeHtml(website.href)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(t('placeInfo.website'))}">${escapeHtml(website.label)}</a>`));
    }

    if (openingHours) {
        rows.push(placeInfoRow('openingHours',
            `<span class="place-info-text">${escapeHtml(openingHours)}</span>`));
    }

    if (wheelchair) {
        let label;
        if (wheelchair === 'yes' || wheelchair === 'designated') label = t('placeInfo.wheelchairYes');
        else if (wheelchair === 'no')      label = t('placeInfo.wheelchairNo');
        else if (wheelchair === 'limited') label = t('placeInfo.wheelchairLimited');
        else                               label = wheelchair;
        rows.push(placeInfoRow('wheelchair',
            `<span class="place-info-text">${escapeHtml(label)}</span>`));
    }

    return rows.join('');
}

/* ==========================================================================
   Predefined Tags – single-select vocabulary, must match the backend
   PositionTag enum. Shared by the Locate save screen (chips) and the History
   filter (chips) so both offer the identical vocabulary.
   ========================================================================== */
export const PREDEFINED_TAGS = ['HOME', 'WORK', 'PARKING', 'SHOPPING', 'EATING', 'LEISURE', 'FRIENDS', 'HEALTH'];

/* ==========================================================================
   History Filter: Match predicate, shared by the List and Map views so both
   filter identically.
   filter = { tag, text }:
   - tag  set  -> position tag must equal it (exact, case-insensitive)
   - text set  -> address (displayName) or comment must contain it
   Both set -> AND combination. Empty filter matches everything.
   ========================================================================== */
export function posMatchesFilter(pos, filter) {
    if (!filter) return true;
    if (!pos) return false;

    const tag  = (filter.tag  || '').trim();
    const text = (filter.text || '').trim().toLowerCase();

    if (!tag && !text) return true;

    if (tag) {
        const posTag = String(pos.tag || '').trim().toLowerCase();
        if (posTag !== tag.toLowerCase()) return false;
    }

    if (text) {
        const displayName = (pos.displayName || '').toLowerCase();
        const comment     = (pos.comment     || '').toLowerCase();
        if (!displayName.includes(text) && !comment.includes(text)) return false;
    }

    return true;
}
