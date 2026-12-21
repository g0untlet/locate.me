/* ==========================================================================
   locate.me – Application Entry Point
   Importiert alle Module und verdrahtet die App-Initialisierung.
   ========================================================================== */
import { initI18n } from './js/i18n.js';
import { checkBackendStatus } from './js/ui/status.js';
import { silentBadgeSync, silentCollectionsBadgeSync } from './js/ui/badge.js';
import { setHistoryView, initMapListeners } from './js/ui/map.js';
import { initWorldMap, showWorldMap } from './js/ui/world.js';
import { initInstallPrompt } from './js/ui/install.js';
import { requestHeadingPermission } from './js/ui/compass.js';
import { maybeShowReleaseNotes, openReleaseNotes } from './js/ui/release-notes.js';
import { initSettingsPage } from './js/pages/settings.js';
import { initAuthPage } from './js/pages/auth.js';
import { clearSession } from './js/auth.js';
import { refreshProfile } from './js/profile.js';
import { initLocatePage, resetLocatePage, refreshReadyGreeting } from './js/pages/locate.js';
import {
    fetchAndRenderHistory,
    showHistorySkeleton,
    invalidateHistoryI18n,
    onHistoryPageShown,
    onHistoryPageHidden
} from './js/pages/history.js';
import {
    initCollectionsPage,
    showCollectionsPage,
    onCollectionsPageHidden
} from './js/pages/collections.js';

/* ==========================================================================
   Global Helper: Aktive User-ID aus LocalStorage lesen
   Default: "user123" wenn nicht gesetzt oder leer.
   ========================================================================== */
function getActiveUserId() {
    const savedId = localStorage.getItem('userId');
    return (savedId && savedId.trim() !== "") ? savedId.trim() : "user123";
}

/* ==========================================================================
   Demo Mode Note: flashing hint on the Locate page while the app runs with
   the default "user123" ID. Hidden once a custom User ID is set.
   ========================================================================== */
function updateDemoModeNote() {
    const note = document.getElementById('demo-mode-note');
    if (!note) return;
    note.classList.toggle('hidden', getActiveUserId() !== 'user123');
}

/* ==========================================================================
   SPA Navigation Framework (Tab Controller)
   ========================================================================== */
function setActiveNavItem(targetPageId) {
    // The World page is opened from Settings, so the Settings tab stays
    // highlighted while it is shown.
    const navTarget = targetPageId === 'page-world' ? 'page-settings' : targetPageId;
    document.querySelectorAll('.nav-item').forEach(btn => {
        const active = btn.getAttribute('data-target') === navTarget;
        btn.classList.toggle('active', active);
        if (active) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
    });
}

function navigateToPage(targetPageId) {
    const targetPage = document.getElementById(targetPageId);
    if (!targetPage) return;

    const currentPage = document.querySelector('.app-page:not(.hidden)');
    const currentPageId = currentPage ? currentPage.id : '';

    if (currentPageId === 'page-history' && targetPageId !== 'page-history') {
        // Leaving history page: stop live direction tracking and reset to list
        // view so the next visit starts fresh.
        onHistoryPageHidden();
        setHistoryView('list');
    }
    if (currentPageId === 'page-collections' && targetPageId !== 'page-collections') {
        onCollectionsPageHidden();
    }

    setActiveNavItem(targetPageId);
    document.querySelectorAll('.app-page').forEach(page => page.classList.add('hidden'));
    targetPage.classList.remove('hidden');

    if (targetPageId === 'page-history') {
        // Live direction arrows: subscribe to the heading source and start the
        // movement-gated GPS watcher for this page only.
        onHistoryPageShown();
        showHistorySkeleton();
        fetchAndRenderHistory({ getActiveUserId, checkBackendStatus });
    } else if (targetPageId === 'page-collections') {
        showCollectionsPage();
    } else if (targetPageId === 'page-world') {
        // The World page loads its map only when it is actually shown.
        showWorldMap();
    } else {
        // Keep the idle Locate greeting on the current time slot.
        refreshReadyGreeting();
    }
}

function initNavigation() {
    document.querySelectorAll('.nav-item').forEach(button => {
        button.addEventListener('click', () => {
            const targetPageId = button.getAttribute('data-target');

            // iOS only grants the motion sensors inside a user gesture, and the
            // tab tap is that gesture. Must stay the FIRST statement here: an
            // await before it would void the gesture and the arrows would stay
            // static. No-op on Android/Brave/Desktop and once already granted.
            if (targetPageId === 'page-history') {
                requestHeadingPermission();
            }

            // A feature-gated nav entry can be hidden while its page is still
            // handled by the backend flag; ignore stale programmatic clicks.
            if (targetPageId === 'page-collections' && button.classList.contains('hidden')) return;

            navigateToPage(targetPageId);
        });
    });

    const worldButton = document.getElementById('settings-world-btn');
    if (worldButton) {
        worldButton.addEventListener('click', () => navigateToPage('page-world'));
    }

    const worldBackButton = document.getElementById('btn-world-back');
    if (worldBackButton) {
        worldBackButton.addEventListener('click', () => navigateToPage('page-settings'));
    }

    // The backend flag can turn off at runtime: leave the World page back to
    // Settings. The Settings entry itself is hidden by world.js; this only
    // handles the navigation.
    window.addEventListener('locateme:world-disabled', () => {
        const worldPage = document.getElementById('page-world');
        if (!worldPage || worldPage.classList.contains('hidden')) return;
        navigateToPage('page-settings');
    });

    // Similarly, when Collections is switched off while its page is open, fall
    // back to History; collections.js hides the nav entry and clears the badge.
    window.addEventListener('locateme:collections-disabled', () => {
        const collectionsPage = document.getElementById('page-collections');
        if (!collectionsPage || collectionsPage.classList.contains('hidden')) return;
        navigateToPage('page-history');
    });
}

/* ==========================================================================
   PWA Service Worker – Registrierung
   Workbox-basierter SW (Network-First, siehe sw.js): liefert index.html,
   JS-Module und CSS online immer frisch und dient offline als Fallback.
   ========================================================================== */
function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js').catch(err => {
            console.error('Service Worker registration failed:', err);
        });
    }
}

/* ==========================================================================
   Native-App Feel: Zoom-Guards
   iOS Safari/PWA ignoriert "user-scalable=no", daher zusätzlich:
   - iOS-Gesture-Events (Pinch) unterdrücken
   - Mehrfinger-Pinch außerhalb der Leaflet-Karten unterdrücken
   Einfinger-Scrollen und Leaflet-eigener Zoom bleiben unberührt.
   ========================================================================== */
function initViewportZoomGuards() {
    ['gesturestart', 'gesturechange', 'gestureend'].forEach(type => {
        document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    });

    document.addEventListener('touchmove', (e) => {
        if (e.touches.length > 1 &&
            !(e.target instanceof Element && e.target.closest('.leaflet-container'))) {
            e.preventDefault();
        }
    }, { passive: false });
}

/* ==========================================================================
   Bottom Navigation: Android standalone reload guard
   A full reload inside an installed PWA can leave the layout viewport taller
   than the visible area, which clips the absolutely positioned bottom nav.
   This guard only lifts the nav when it is actually below the visual viewport,
   so normal iPhone and Android loads are untouched.
   ========================================================================== */
const NAV_SAFE_GAP = 10;
let navCheckTimer = null;

function keepBottomNavVisible() {
    const nav = document.querySelector('.bottom-nav');
    if (!nav) return;

    document.documentElement.style.removeProperty('--nav-viewport-lift');

    const viewport = window.visualViewport;
    const visibleBottom = viewport
        ? viewport.offsetTop + viewport.height
        : window.innerHeight;
    if (!visibleBottom) return;

    const overflow = nav.getBoundingClientRect().bottom - visibleBottom;
    if (overflow > 1) {
        document.documentElement.style.setProperty(
            '--nav-viewport-lift',
            Math.ceil(overflow) + NAV_SAFE_GAP + 'px'
        );
    }
}

function scheduleBottomNavCheck(delay) {
    window.clearTimeout(navCheckTimer);
    navCheckTimer = window.setTimeout(keepBottomNavVisible, delay || 0);
}

window.addEventListener('pageshow', () => scheduleBottomNavCheck(0));
window.addEventListener('orientationchange', () => scheduleBottomNavCheck(150));
window.addEventListener('resize', () => {
    const active = document.activeElement;
    if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
    scheduleBottomNavCheck(100);
});
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleBottomNavCheck(0);
});

/* ==========================================================================
   App Bootstrap
   ========================================================================== */
document.addEventListener('DOMContentLoaded', async () => {

    // Load the stored language and translate the static markup before any
    // page module renders (t() is used throughout the app).
    await initI18n();

    initViewportZoomGuards();

    initMapListeners();

    initInstallPrompt();

    // The auth gate owns the claim/login/register panel. The backend decides
    // which mode applies; failures keep the app on its current (legacy/demo)
    // path instead of blocking it.
    const authPage = initAuthPage({ getActiveUserId });

    // World map (Settings entry): the entry follows the backend feature flag
    // (features.worldMap from /system/info); its login prompt reuses the
    // account panel, so this must run after initAuthPage.
    initWorldMap({ onLogin: () => authPage.open() });

    // Warm the cached nickname for the Locate greeting. Called after the auth
    // gate so a 401 can open the login panel; errors stay silent.
    refreshProfile();

    // Identity changes from the auth panel (login, claim, register, demo) or
    // from the Settings user-id field refresh the per-user UI/state.
    window.addEventListener('locateme:identity-changed', (event) => {
        const userId = event.detail && event.detail.userId ? event.detail.userId : '';
        updateDemoModeNote();
        silentBadgeSync(userId || getActiveUserId(), checkBackendStatus);
        silentCollectionsBadgeSync(userId || getActiveUserId(), checkBackendStatus);
        resetLocatePage();
        const historyPage = document.getElementById('page-history');
        if (historyPage && !historyPage.classList.contains('hidden')) {
            showHistorySkeleton();
            fetchAndRenderHistory({ getActiveUserId, checkBackendStatus });
        }
    });

    initSettingsPage({
        onSave: (userId) => {
            // A new identity never inherits the previous account's token.
            clearSession();
            silentBadgeSync(userId, checkBackendStatus);
            silentCollectionsBadgeSync(userId, checkBackendStatus);
            updateDemoModeNote();
            // The cleared session also drops the cached nickname immediately.
            refreshReadyGreeting();
            authPage.evaluate();
        },
        getActiveUserId,
        onOpenAccount: () => authPage.open()
    });

    initLocatePage({
        getActiveUserId,
        checkBackendStatus,
        silentBadgeSync
    });

    initCollectionsPage({ getActiveUserId, checkBackendStatus });

    updateDemoModeNote();

    initNavigation();

    // Tap on status indicator: re-check backend and show toast
    const statusIndicator = document.querySelector('.header-status-indicator');
    if (statusIndicator) {
        statusIndicator.style.cursor = 'pointer';
        statusIndicator.addEventListener('click', () => checkBackendStatus(true));
    }

    // Tap the version in Settings: re-open the release notes on demand.
    const versionDisplay = document.getElementById('app-version-display');
    if (versionDisplay) {
        versionDisplay.addEventListener('click', openReleaseNotes);
    }

    // Trigger 1: Core Startup Sequence
    silentBadgeSync(getActiveUserId(), checkBackendStatus);
    silentCollectionsBadgeSync(getActiveUserId(), checkBackendStatus);
    checkBackendStatus();

    // Show the one-time "What's new" before the auth gate opens, so a user who
    // is asked to claim or log in has read the explanation first. The promise
    // resolves when the dialog is closed (or immediately when it is not due).
    maybeShowReleaseNotes().then(() => authPage.evaluate());

    // Check the bottom nav once layout has settled (Android PWA reload issue).
    keepBottomNavVisible();
    window.requestAnimationFrame(keepBottomNavVisible);
    scheduleBottomNavCheck(250);
});

// Trigger 3: Event-driven recovery when app moves back into foreground
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        checkBackendStatus();
    }
});

/* ==========================================================================
   Language switch: setLanguage() applies the static markup in place (no
   reload) and fires "i18n:languagechanged". Refresh the page-specific
   dynamic content so nothing keeps rendering in the previous language.
   ========================================================================== */
document.addEventListener('i18n:languagechanged', () => {
    checkBackendStatus();          // Settings backend-info + status title
    resetLocatePage();             // discard preview, rebuild dynamic strings
    invalidateHistoryI18n();       // filter bar + offline banner rebuild lazily

    const settingsStatus = document.getElementById('settings-status');
    if (settingsStatus) settingsStatus.innerText = '';
});

registerServiceWorker();