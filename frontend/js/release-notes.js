/* ==========================================================================
   locate.me – App-local release notes
   Compact, app-specific notes for the "What's new" dialog. The static website
   remains the full release archive; this file contains only the latest release
   in all app languages. Unsupported languages fall back to English in the UI.
   Update this file together with the website notes and the APP_VERSION bump
   (and refresh the app.js/style.css cache-busters) for every release.
   Keep the dialog short: one short tagline and at most five one-sentence
   bullets — long notes are simply not read.
   ========================================================================== */

export const RELEASE_NOTES = {
    version: '0.6.0_rc1',
    date: '2026-12-21',
    en: {
        tagline: 'Your places, now in collections — and ready to share.',
        items: [
            {
                title: 'Collections with a timeline',
                text: 'Group places into named collections like a trip or your favourite photo spots — each with a day-by-day timeline, stats, a map trace and photos.'
            },
            {
                title: 'Share live links',
                text: 'Send a place or a whole collection with a short link. Collection links are live, so changes appear immediately, and you can revoke them at any time.'
            },
            {
                title: 'Secure your account',
                text: 'Still using your user ID without a password? Set one now in Settings → Account (with a recovery email) so only you can access your places.'
            }
        ]
    },
    de: {
        tagline: 'Deine Orte, jetzt in Sammlungen — und teilbar.',
        items: [
            {
                title: 'Sammlungen mit Timeline',
                text: 'Fasse Orte zu benannten Sammlungen zusammen — etwa für eine Reise oder deine Lieblings-Fotospots: mit Tagesabschnitten, Statistiken, Kartenverlauf und Fotos.'
            },
            {
                title: 'Live teilen',
                text: 'Sende einen Ort oder eine ganze Sammlung per Kurzlink. Sammlungslinks sind live: Änderungen erscheinen sofort, und du kannst sie jederzeit widerrufen.'
            },
            {
                title: 'Konto absichern',
                text: 'Noch mit deiner Benutzer-ID ohne Passwort unterwegs? Lege jetzt in Einstellungen → Konto ein Passwort (und eine Wiederherstellungs-E-Mail) fest, damit nur du auf deine Orte zugreifen kannst.'
            }
        ]
    },
    es: {
        tagline: 'Tus lugares, ahora en colecciones — y listos para compartir.',
        items: [
            {
                title: 'Colecciones con cronología',
                text: 'Agrupa lugares en colecciones con nombre, como un viaje o tus rincones favoritos para fotos: con secciones por día, estadísticas, recorrido en el mapa y fotos.'
            },
            {
                title: 'Compartir en directo',
                text: 'Envía un lugar o una colección completa con un enlace corto. Los enlaces de colección están activos: los cambios aparecen al instante y puedes revocarlos cuando quieras.'
            },
            {
                title: 'Protege tu cuenta',
                text: '¿Todavía usas tu ID de usuario sin contraseña? Define ahora una contraseña en Ajustes → Cuenta (con un correo de recuperación) para que solo tú puedas acceder a tus lugares.'
            }
        ]
    },
    fr: {
        tagline: 'Vos lieux, désormais en collections — et prêts à partager.',
        items: [
            {
                title: 'Collections avec chronologie',
                text: 'Regroupez vos lieux dans des collections nommées, comme un voyage ou vos spots photo préférés : avec sections par jour, statistiques, tracé sur la carte et photos.'
            },
            {
                title: 'Partage en direct',
                text: 'Envoyez un lieu ou une collection entière avec un lien court. Les liens de collection sont actifs : les modifications apparaissent immédiatement et vous pouvez les révoquer à tout moment.'
            },
            {
                title: 'Sécurisez votre compte',
                text: 'Vous utilisez encore votre ID utilisateur sans mot de passe ? Définissez-en un dans Réglages → Compte (avec un e-mail de récupération) pour que vous seul puissiez accéder à vos lieux.'
            }
        ]
    }
};
