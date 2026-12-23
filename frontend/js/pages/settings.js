import { t, getLanguage, setLanguage } from '../i18n.js';
import { readSession } from '../auth.js';
import { getProfileName } from '../profile.js';

/* ==========================================================================
   Page: Settings
   Verwaltet LocalStorage (userId), Password-Toggle und die automatische
   Speicherung der User-ID. Abhängigkeiten kommen als Parameter rein – kein
   direkter Modulimport nötig.
   ========================================================================== */

/* Accepts both legacy ids (alphanumeric, ≤16) and the new account ids
   (`[a-z0-9_-]{3,32}`, the backend normalizes to lowercase). Validated inline
   so a typo cannot silently switch every request to an unknown user. */
const USER_ID_PATTERN   = /^[A-Za-z0-9_-]{1,32}$/;
const STATUS_VISIBLE_MS = 2000;

export function initSettingsPage({ onSave, getActiveUserId, onOpenAccount }) {

    const accountButton = document.getElementById('settings-account-btn');
    const accountStatus = document.getElementById('settings-account-status');
    const accountStatusTitle = document.getElementById('settings-account-status-title');
    const accountStatusDetail = document.getElementById('settings-account-status-detail');
    const accountHelp = document.getElementById('settings-account-help');

    if (accountButton && onOpenAccount) {
        accountButton.addEventListener('click', onOpenAccount);
    }

    // Reflect the local bearer session in the Account section so a signed-in
    // user can see at a glance that they are logged in (and which account).
    function renderAccountStatus() {
        if (!accountStatus || !accountStatusTitle || !accountStatusDetail) return;
        const session = readSession();
        const signedIn = session !== null;
        accountStatus.classList.toggle('account-status--signed-in', signedIn);
        accountStatus.classList.toggle('account-status--signed-out', !signedIn);
        if (signedIn) {
            const userId = session.userId || getActiveUserId();
            const nickname = getProfileName();
            const label = nickname ? `${userId} (${nickname})` : userId;
            accountStatusTitle.textContent = t('settings.accountStatusSignedInAs', { name: label });
            accountStatusDetail.textContent = t('settings.accountStatusSignedInHelp');
            if (accountHelp) accountHelp.classList.add('hidden');
            if (accountButton) accountButton.textContent = t('settings.accountSwitch');
        } else {
            const userId = getActiveUserId();
            accountStatusTitle.textContent = t('settings.accountStatusSignedOut');
            accountStatusDetail.textContent = userId === 'user123'
                ? t('settings.accountStatusDemo')
                : t('settings.accountStatusLegacy');
            if (accountHelp) accountHelp.classList.remove('hidden');
            if (accountButton) accountButton.textContent = t('settings.accountAction');
        }
    }
    renderAccountStatus();

    // Login, claim, registration and the demo path change the active id from
    // the auth panel; keep the field and account status in sync.
    window.addEventListener('locateme:identity-changed', (event) => {
        const input = document.getElementById('username-input');
        if (input) {
            input.value = (event.detail && event.detail.userId) || '';
        }
        renderAccountStatus();
    });
    window.addEventListener('locateme:session-expired', renderAccountStatus);
    window.addEventListener('locateme:profile-changed', renderAccountStatus);
    window.addEventListener('i18n:languagechanged', renderAccountStatus);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') renderAccountStatus();
    });

    // --- Appearance: device default, light or dark override ---
    const THEME_MEDIA_QUERY = '(prefers-color-scheme: dark)';
    const themeSelect = document.getElementById('theme-select');

    function readThemePreference() {
        try {
            const stored = localStorage.getItem('theme');
            return stored === 'light' || stored === 'dark' ? stored : 'system';
        } catch (e) {
            return 'system';
        }
    }

    function applyThemePreference(preference) {
        const prefersDark = typeof window.matchMedia === 'function'
            && window.matchMedia(THEME_MEDIA_QUERY).matches;
        document.documentElement.dataset.theme = preference === 'system'
            ? (prefersDark ? 'dark' : 'light')
            : preference;
    }

    if (themeSelect) {
        themeSelect.value = readThemePreference();
        themeSelect.addEventListener('change', () => {
            const value = themeSelect.value === 'light' || themeSelect.value === 'dark'
                ? themeSelect.value
                : 'system';
            try {
                if (value === 'system') localStorage.removeItem('theme');
                else localStorage.setItem('theme', value);
            } catch (e) {
                /* storage unavailable – the appearance still applies for this session */
            }
            applyThemePreference(value);
        });
    }

    if (typeof window.matchMedia === 'function') {
        const themeMedia = window.matchMedia(THEME_MEDIA_QUERY);
        const onSystemThemeChange = () => {
            if (readThemePreference() !== 'system') return;
            applyThemePreference('system');
        };
        if (typeof themeMedia.addEventListener === 'function') {
            themeMedia.addEventListener('change', onSystemThemeChange);
        } else if (typeof themeMedia.addListener === 'function') {
            themeMedia.addListener(onSystemThemeChange);
        }
    }

    // --- Language selector: aktuelle Sprache setzen, Wechsel persistiert + reload ---
    const languageSelect = document.getElementById('language-select');
    if (languageSelect) {
        languageSelect.value = getLanguage();
        languageSelect.addEventListener('change', () => setLanguage(languageSelect.value));
    }

    // --- LocalStorage: userId beim Start ins Feld laden ---
    const savedId = localStorage.getItem('userId');
    if (savedId) {
        document.getElementById('username-input').value = savedId;
    }

    // --- User-ID: saved automatically (no Save button) -----------------------
    // The button only ever wrote this one value — theme and language already
    // persist on interaction. The field saves when leaving it, on Enter and when
    // the app is hidden/closed; typing alone never switches the identity, so a
    // pause to think cannot trigger a login/claim prompt. A blank value keeps
    // meaning "demo user123", exactly as before.
    const idInput   = document.getElementById('username-input');
    const statusDiv = document.getElementById('settings-status');
    let statusTimer = null;

    function showStatus(key, isError) {
        clearTimeout(statusTimer);
        statusDiv.textContent = key ? t(key) : '';
        statusDiv.classList.toggle('settings-status--ok', Boolean(key) && !isError);
        statusDiv.classList.toggle('settings-status--error', Boolean(key) && isError);
        if (key) statusTimer = setTimeout(() => showStatus(null), STATUS_VISIBLE_MS);
    }

    function persistUserId() {
        const value = idInput.value.trim();
        if (value !== '' && !USER_ID_PATTERN.test(value)) {
            // The previously stored id stays active, so a typo never breaks
            // requests silently — the user just sees this hint.
            showStatus('settings.invalidUserId', true);
            return;
        }
        if (value === (localStorage.getItem('userId') || '').trim()) return;
        localStorage.setItem('userId', value);
        if (onSave) onSave(getActiveUserId());
        renderAccountStatus();
        showStatus('settings.saved', false);
    }

    idInput.addEventListener('input', () => {
        // Never persist while typing: the id is saved on blur, Enter or when
        // the app is hidden, so a pause to think cannot switch the identity.
        if (statusDiv.classList.contains('settings-status--ok')) showStatus(null);
    });
    idInput.addEventListener('blur', persistUserId);
    idInput.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        persistUserId();
        idInput.blur();
    });
    // Closing the PWA or switching apps never blurs the field on all platforms.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') persistUserId();
    });

    // --- Password-Toggle (Eye-Icon) ---
    const togglePasswordBtn = document.getElementById('toggle-password-btn');
    if (togglePasswordBtn) {
        togglePasswordBtn.addEventListener('click', () => {
            const usernameInput = document.getElementById('username-input');
            const eyeVisible    = document.getElementById('eye-icon-visible');
            const eyeHidden     = document.getElementById('eye-icon-hidden');

            if (!usernameInput) return;

            if (usernameInput.type === 'password') {
                usernameInput.type = 'text';
                eyeVisible.classList.add('hidden');
                eyeHidden.classList.remove('hidden');
            } else {
                usernameInput.type = 'password';
                eyeVisible.classList.remove('hidden');
                eyeHidden.classList.add('hidden');
            }
        });
    }
}