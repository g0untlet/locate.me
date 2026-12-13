import { t } from '../i18n.js';

/* ==========================================================================
   Status Toast Notification
   Zeigt einen temporären Hinweis am oberen Bildschirmrand. `kind` wählt die
   Farbgebung (online = grün, offline = Warnung); der Text kommt vom Aufrufer,
   damit derselbe Toast auch für Fehlermeldungen (z. B. Share) nutzbar ist.
   ========================================================================== */
export function showToast(text, kind = 'online') {
    // Remove any existing toast to avoid stacking
    const existing = document.getElementById('status-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'status-toast';
    toast.className = `status-toast status-toast--${kind}`;
    toast.textContent = text;

    document.querySelector('.app-container').appendChild(toast);

    // Trigger reflow to enable CSS transition
    toast.getBoundingClientRect();
    toast.classList.add('status-toast--visible');

    const duration = kind === 'online' ? 2000 : 3000;
    setTimeout(() => {
        toast.classList.remove('status-toast--visible');
        toast.addEventListener('transitionend', () => toast.remove(), { once: true });
    }, duration);
}

export function showStatusToast(state) {
    showToast(state === 'online' ? t('toast.online') : t('toast.offline'), state);
}