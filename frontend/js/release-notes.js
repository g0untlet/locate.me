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
    version: '0.6.2_rc1',
    date: '2027-01-01',
    en: {
        tagline: 'Your places, now in collections — ready to share.',
        items: [
            {
                title: 'Collections with a timeline',
                text: 'Group places into collections — with a timeline, stats, a map and photos.'
            },
            {
                title: 'Story cards',
                text: 'Turn a collection or place into a 4:5 card with photos, weather and a map — made on your device.'
            },
            {
                title: 'Share Story cards',
                text: 'Share a Story Card as an image — right from your phone.'
            },
            {
                title: 'Sudoku joins the game hub',
                text: 'Sudoku is the newest game in the Arcade — three difficulties, notes and hints.'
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
                title: 'Sammlungen mit Timeline',
                text: 'Fasse Orte zu Sammlungen zusammen — mit Timeline, Statistiken, Karte und Fotos.'
            },
            {
                title: 'Story-Karten',
                text: 'Mach aus einer Sammlung oder einem Ort eine 4:5-Karte mit Fotos, Wetter und Karte — direkt auf deinem Gerät.'
            },
            {
                title: 'Story-Karten teilen',
                text: 'Teile eine Story-Karte als Bild — direkt von deinem Handy.'
            },
            {
                title: 'Sudoku erweitert die Arcade',
                text: 'Sudoku ist der neueste Automat in der Arcade — mit drei Schwierigkeitsstufen, Notizen und Hinweisen.'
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
                title: 'Colecciones con cronología',
                text: 'Agrupa lugares en colecciones — con cronología, estadísticas, mapa y fotos.'
            },
            {
                title: 'Story-Cards',
                text: 'Convierte una colección o un lugar en una Story-Card 4:5 con fotos, tiempo y mapa — generada en tu dispositivo.'
            },
            {
                title: 'Compartir Story-Cards',
                text: 'Comparte una Story-Card como imagen — directamente desde tu móvil.'
            },
            {
                title: 'Sudoku se une a la Arcade',
                text: 'Sudoku es el nuevo juego de la Arcade: tres niveles de dificultad, notas y pistas.'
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
                title: 'Collections avec chronologie',
                text: 'Regroupez vos lieux en collections — avec chronologie, statistiques, carte et photos.'
            },
            {
                title: 'Cartes souvenir',
                text: 'Transformez une collection ou un lieu en carte 4:5 avec photos, météo et carte — générée sur votre appareil.'
            },
            {
                title: 'Partager les cartes souvenir',
                text: 'Partagez une carte souvenir en image — directement depuis votre téléphone.'
            },
            {
                title: 'Sudoku rejoint l’Arcade',
                text: 'Sudoku est le nouveau jeu de l’Arcade — trois niveaux de difficulté, notes et indices.'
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
