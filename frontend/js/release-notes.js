/* ==========================================================================
   locate.me – App-local release notes
   Compact, app-specific notes for the "What's new" dialog. The static website
   remains the full release archive; this file contains only the latest release
   in all app languages. Unsupported languages fall back to English in the UI.
   Update this file together with the website notes and the APP_VERSION bump
   (and refresh the app.js/style.css cache-busters) for every release.
   Keep the dialog short: one short tagline and at most six one-sentence
   bullets — long notes are simply not read.
   ========================================================================== */

export const RELEASE_NOTES = {
    version: '0.6.1',
    date: '2026-12-29',
    en: {
        tagline: 'Your places, now in collections — ready to share.',
        items: [
            {
                title: 'Photos on your places',
                text: 'Add a photo to any place — private unless you share it.'
            },
            {
                title: 'Collections with a timeline',
                text: 'Group places into collections — with a timeline, stats, a map and photos.'
            },
            {
                title: 'Share places and cards',
                text: 'Send a place or collection by link, or share a Story Card as an image. Revoke links anytime.'
            },
            {
                title: 'Story cards',
                text: 'Turn a collection or place into a 4:5 card with photos, weather and a map — made on your device.'
            },
            {
                title: 'Connect 4',
                text: 'Play a quick round of Connect 4 in the Arcade.'
            },
            {
                icon: 'lock',
                emphasis: true,
                title: 'Secure your account',
                text: 'Still using your user ID without a password? Set one now in Settings → Account (with a recovery email) so only you can access your places.'
            }
        ]
    },
    de: {
        tagline: 'Deine Orte, jetzt in Sammlungen — bereit zum Teilen.',
        items: [
            {
                title: 'Fotos zu deinen Orten',
                text: 'Füge jedem Ort ein Foto hinzu — privat, solange du es nicht teilst.'
            },
            {
                title: 'Sammlungen mit Timeline',
                text: 'Fasse Orte zu Sammlungen zusammen — mit Timeline, Statistiken, Karte und Fotos.'
            },
            {
                title: 'Orte und Story-Karten teilen',
                text: 'Teile Orte oder Sammlungen per Link — oder eine Story-Karte als Bild. Links kannst du jederzeit widerrufen.'
            },
            {
                title: 'Story-Karten',
                text: 'Mach aus einer Sammlung oder einem Ort eine 4:5-Karte mit Fotos, Wetter und Karte — direkt auf deinem Gerät.'
            },
            {
                title: '4-Gewinnt',
                text: 'Spiel eine Runde 4-Gewinnt in der Arcade.'
            },
            {
                icon: 'lock',
                emphasis: true,
                title: 'Konto absichern',
                text: 'Noch mit deiner Benutzer-ID ohne Passwort unterwegs? Lege jetzt in Einstellungen → Konto ein Passwort (und eine Wiederherstellungs-E-Mail) fest, damit nur du auf deine Orte zugreifen kannst.'
            }
        ]
    },
    es: {
        tagline: 'Tus lugares, ahora en colecciones — listos para compartir.',
        items: [
            {
                title: 'Fotos en tus lugares',
                text: 'Añade una foto a cualquier lugar: queda privada salvo que la compartas.'
            },
            {
                title: 'Colecciones con cronología',
                text: 'Agrupa lugares en colecciones — con cronología, estadísticas, mapa y fotos.'
            },
            {
                title: 'Compartir lugares y tarjetas de historia',
                text: 'Comparte lugares o colecciones por enlace — o una tarjeta de historia como imagen. Puedes revocar los enlaces.'
            },
            {
                title: 'Tarjetas de historia',
                text: 'Convierte una colección o un lugar en una tarjeta 4:5 con fotos, tiempo y mapa — generada en tu dispositivo.'
            },
            {
                title: 'Conecta 4',
                text: 'Juega una partida de Conecta 4 en Arcade.'
            },
            {
                icon: 'lock',
                emphasis: true,
                title: 'Protege tu cuenta',
                text: '¿Todavía usas tu ID de usuario sin contraseña? Define ahora una contraseña en Ajustes → Cuenta (con un correo de recuperación) para que solo tú puedas acceder a tus lugares.'
            }
        ]
    },
    fr: {
        tagline: 'Vos lieux, désormais en collections — prêts à partager.',
        items: [
            {
                title: 'Des photos sur vos lieux',
                text: 'Ajoutez une photo à un lieu — privée tant que vous ne la partagez pas.'
            },
            {
                title: 'Collections avec chronologie',
                text: 'Regroupez vos lieux en collections — avec chronologie, statistiques, carte et photos.'
            },
            {
                title: 'Partager lieux et cartes souvenir',
                text: 'Partagez lieux ou collections par lien — ou une carte souvenir en image. Les liens sont révocables à tout moment.'
            },
            {
                title: 'Cartes souvenir',
                text: 'Transformez une collection ou un lieu en carte 4:5 avec photos, météo et carte — générée sur votre appareil.'
            },
            {
                title: 'Puissance 4',
                text: 'Jouez une partie de Puissance 4 dans l’Arcade.'
            },
            {
                icon: 'lock',
                emphasis: true,
                title: 'Sécurisez votre compte',
                text: 'Vous utilisez encore votre ID utilisateur sans mot de passe ? Définissez-en un dans Réglages → Compte (avec un e-mail de récupération) pour que vous seul puissiez accéder à vos lieux.'
            }
        ]
    }
};
