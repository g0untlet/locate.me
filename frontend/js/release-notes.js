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
    version: '0.6.1_rc1',
    date: '2026-12-27',
    en: {
        tagline: 'Turn a collection into a keepsake card.',
        items: [
            {
                title: 'Collection story cards',
                text: 'Create a beautiful shareable image of any collection — with photos, stats and all its stops — right from the Share dialog.'
            },
            {
                title: 'Private by design',
                text: 'The card is generated on your device; nothing is uploaded and no link is needed.'
            }
        ]
    },
    de: {
        tagline: 'Mach aus einer Sammlung eine Karte zum Behalten.',
        items: [
            {
                title: 'Story-Karten für Sammlungen',
                text: 'Erstelle direkt im Teilen-Dialog ein schönes, teilbares Bild jeder Sammlung — mit Fotos, Statistiken und all ihren Stopps.'
            },
            {
                title: 'Privat auf deinem Gerät',
                text: 'Die Karte wird auf deinem Gerät erstellt; nichts wird hochgeladen und kein Link ist nötig.'
            }
        ]
    },
    es: {
        tagline: 'Convierte una colección en una tarjeta para guardar.',
        items: [
            {
                title: 'Tarjetas de historia de colecciones',
                text: 'Crea una bonita imagen para compartir de cualquier colección — con fotos, estadísticas y todas sus paradas — directamente desde el diálogo de compartir.'
            },
            {
                title: 'Privacidad por diseño',
                text: 'La tarjeta se genera en tu dispositivo: no se sube nada y no hace falta ningún enlace.'
            }
        ]
    },
    fr: {
        tagline: 'Transformez une collection en carte souvenir.',
        items: [
            {
                title: 'Cartes souvenir de collections',
                text: 'Créez une belle image à partager de n’importe quelle collection — avec photos, statistiques et tous ses arrêts — directement depuis la boîte de partage.'
            },
            {
                title: 'Privée par conception',
                text: 'La carte est générée sur votre appareil : rien n’est envoyé et aucun lien n’est nécessaire.'
            }
        ]
    }
};
