import { apiGetSystemInfo } from '../api.js';
import { API_BASE_URL } from '../config.js';
import { showStatusToast } from './toast.js';
import { t, getLocaleTag } from '../i18n.js';

/* ==========================================================================
   Backend Info Renderer (Settings-Seite)
   ========================================================================== */
/* The origin the app actually talks to: the configured dev backend, or the
   app's own origin in production where Caddy proxies /api. */
function serverOrigin() {
    return API_BASE_URL || window.location.origin;
}

function serverInfoHtml() {
    return `<div class="attribution-links attribution-server">` +
        `<span class="attribution-link">${t('settings.server', { url: serverOrigin() })}</span>` +
        `</div>`;
}

function renderBackendInfo(info) {
    const el = document.getElementById('backend-info');
    if (!el) return;

    if (!info) {
        el.innerHTML = `
            <div class="attribution-links">
                <span class="attribution-link attribution-link--offline">${t('settings.backendNotReachable')}</span>
            </div>` + serverInfoHtml();
        return;
    }

    let onlineSince = '–';
    if (info.startupTime) {
        const d = new Date(info.startupTime);
        if (!isNaN(d.getTime())) {
            onlineSince = d.toLocaleString(getLocaleTag(), {
                day: '2-digit', month: '2-digit', year: 'numeric',
                hour: '2-digit', minute: '2-digit'
            });
        }
    }

    el.innerHTML = `
        <div class="attribution-links">
            <span class="attribution-link">${info.artifactId || '–'} ${info.version || ''}</span>
            <span class="attribution-link">${t('settings.onlineSince', { date: onlineSince })}</span>
        </div>` + serverInfoHtml();
}

/* ==========================================================================
   Backend Health Check & Status-Dot Controller
   ========================================================================== */
export async function checkBackendStatus(showToast = false) {
    const statusDot = document.querySelector('.status-dot');
    if (!statusDot) return;

    try {
        const info = await apiGetSystemInfo();
        statusDot.classList.remove('offline');
        statusDot.classList.add('online');
        statusDot.parentElement.title = t('header.applicationOnline');
        if (showToast) showStatusToast('online');
        renderBackendInfo(info);
        // Broadcast the backend metadata so feature-gated UI (the Collections
        // nav tab and the Settings World entry) follows the backend feature
        // flag on every health check, not only at startup. A failed probe keeps
        // the last known flag.
        window.dispatchEvent(new CustomEvent('locateme:backend-info', { detail: info }));
    } catch (error) {
        // A 429 (rate limit) means the backend is up, just throttled – keep the
        // status dot online instead of falsely reporting it as offline.
        if (error && error.status === 429) {
            statusDot.classList.remove('offline');
            statusDot.classList.add('online');
            statusDot.parentElement.title = t('header.applicationOnline');
            return;
        }
        statusDot.classList.remove('online');
        statusDot.classList.add('offline');
        statusDot.parentElement.title = t('header.backendUnreachable');
        if (showToast) showStatusToast('offline');
        renderBackendInfo(null);
    }
}

/* ==========================================================================
   Locate Page: Inline Error Display
   ========================================================================== */
export function showError(message) {
    const statusText = document.getElementById('status');
    statusText.innerText = message;
    statusText.className = "status-error";
}