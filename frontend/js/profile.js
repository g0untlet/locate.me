/* ==========================================================================
   locate.me – Cached account profile (display name)
   The session stores only the bearer token and its userId; the nickname lives
   on the account. The Locate greeting needs it synchronously, so the last
   known name is cached per identity and refreshed in the background from
   GET /users/me. The cache is ignored/removed whenever the active identity
   changes, so a shared device never shows another account's name.
   ========================================================================== */
import { apiGetMe } from './api.js';
import { activeUserId, getToken } from './auth.js';

const PROFILE_KEY = 'locate-me.profile';

/* { userId, name } of the active identity, or null. */
let current = readCache();
let refreshing = null;
let refreshingFor = '';

function matchesActiveIdentity(userId) {
    return typeof userId === 'string'
        && userId.toLowerCase() === activeUserId().toLowerCase();
}

function readCache() {
    try {
        const raw = localStorage.getItem(PROFILE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !matchesActiveIdentity(parsed.userId) || typeof parsed.name !== 'string') {
            // A leftover of another identity (or a malformed entry) must not
            // survive; the active account's name is fetched again.
            localStorage.removeItem(PROFILE_KEY);
            return null;
        }
        return { userId: parsed.userId, name: parsed.name };
    } catch (e) {
        return null;
    }
}

function storeCache(profile) {
    current = profile;
    try {
        if (profile) {
            localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
        } else {
            localStorage.removeItem(PROFILE_KEY);
        }
    } catch (e) {
        /* Storage unavailable – the in-memory value still works. */
    }
}

function announce() {
    window.dispatchEvent(new Event('locateme:profile-changed'));
}

/* The active account's display name, or '' when none is set (demo user,
   unmigrated legacy account, no session, or not loaded yet). The name is only
   trusted while a session exists for the identity it was cached for. */
export function getProfileName() {
    if (!getToken()) return '';
    if (!current || !matchesActiveIdentity(current.userId)) return '';
    return current.name || '';
}

/* Drops the cached name (e.g. on sign-out) and lets the UI re-render. */
export function clearProfile() {
    if (!current) return;
    storeCache(null);
    announce();
}

/* Refreshes the cached profile from GET /users/me when a session exists.
   Failures are silent: the greeting keeps the cached name or none. */
export function refreshProfile() {
    if (!getToken()) {
        clearProfile();
        return Promise.resolve();
    }
    const identity = activeUserId();
    if (refreshing && refreshingFor === identity) return refreshing;

    const request = apiGetMe()
        .then(profile => {
            const userId = profile && typeof profile.userId === 'string'
                ? profile.userId
                : activeUserId();
            // The identity may have been switched while the request was in flight.
            if (!matchesActiveIdentity(userId)) return;
            const name = profile && typeof profile.name === 'string' ? profile.name.trim() : '';
            storeCache({ userId, name });
            announce();
        })
        .catch(() => {
            /* Offline, rate-limited or rejected: keep the cached name. */
        })
        .finally(() => {
            if (refreshing === request) {
                refreshing = null;
                refreshingFor = '';
            }
        });

    refreshing = request;
    refreshingFor = identity;
    return request;
}

/* A different identity must never inherit the previous account's name; the
   same id (e.g. a legacy claim) keeps it and is refreshed in the background. */
window.addEventListener('locateme:identity-changed', () => {
    storeCache(readCache());
    announce();
    refreshProfile();
});

/* An expired or invalidated session drops the token – and the name with it. */
window.addEventListener('locateme:session-expired', clearProfile);
