import { apiGetPositions, apiGetCollections } from '../api.js';

/* ==========================================================================
   History Badge State Controller
   ========================================================================== */
export function updateHistoryBadge(count) {
    const badge = document.getElementById('history-badge');
    if (!badge) return;

    if (count > 0) {
        badge.textContent = count;
        badge.style.display = 'flex';
    } else {
        badge.style.display = 'none';
    }
}

/* ==========================================================================
   Background Silent Badge Sync (für Startup und nach Settings-Speichern)
   onError-Callback verhindert zirkuläre Abhängigkeit zu status.js –
   der Aufrufer entscheidet, was bei einem Sync-Fehler passiert.
   ========================================================================== */
export function silentBadgeSync(userId, onError) {
    apiGetPositions(userId)
        .then(data => {
            if (Array.isArray(data)) {
                updateHistoryBadge(data.length);
            }
        })
        .catch(() => {
            console.log("Silent badge sync paused. Offline or server unreachable.");
            if (onError) onError();
        });
}

/* ==========================================================================
   Collections Badge State Controller
   ========================================================================== */
export function updateCollectionsBadge(count) {
    const badge = document.getElementById('collections-badge');
    if (!badge) return;

    if (count > 0) {
        badge.textContent = count;
        badge.style.display = 'flex';
    } else {
        badge.style.display = 'none';
    }
}

/* ==========================================================================
   Background silent collections badge sync (startup/identity change)
   ========================================================================== */
export function silentCollectionsBadgeSync(userId, onError) {
    let cachedEnabled = true;
    try {
        cachedEnabled = localStorage.getItem('locate-me.collections') !== '0';
    } catch (e) {
        /* private mode – assume enabled like the module default */
    }
    const navButton = document.getElementById('nav-collections');
    if (!cachedEnabled || (navButton && navButton.classList.contains('hidden'))) {
        updateCollectionsBadge(0);
        return;
    }
    apiGetCollections(userId)
        .then(data => {
            if (Array.isArray(data)) {
                updateCollectionsBadge(data.length);
            }
        })
        .catch(() => {
            console.log("Silent collections badge sync paused. Offline or feature unavailable.");
            if (onError) onError();
        });
}