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
    version: '0.5.0_rc7',
    date: '2026-12-04',
    en: {
        tagline: 'Your history now has a world map.',
        items: [
            {
                title: 'New World tab',
                text: 'History gains a third view next to List and Map that opens a world map.'
            },
            {
                title: 'Anonymous city pins',
                text: 'Every pin is a city where locate.me has been used, built only from the anonymous places cache — no user data and no timestamps.'
            },
            {
                title: 'Tap for the city',
                text: 'Tapping a pin shows the city and country; the map fills up as the app is used.'
            },
            {
                title: 'Login required',
                text: 'The world map is visible to logged-in accounts; in the demo you are asked to log in.'
            }
        ]
    },
    de: {
        tagline: 'Deine Historie hat jetzt eine Weltkarte.',
        items: [
            {
                title: 'Neuer Tab „Welt“',
                text: 'Der Verlauf bekommt neben Liste und Karte eine dritte Ansicht, die eine Weltkarte öffnet.'
            },
            {
                title: 'Anonyme Städte-Pins',
                text: 'Jeder Pin ist eine Stadt, in der locate.me genutzt wurde — nur aus dem anonymen Places-Cache, ohne Benutzerdaten und ohne Zeitstempel.'
            },
            {
                title: 'Tippen zeigt die Stadt',
                text: 'Ein Tipp auf einen Pin zeigt Stadt und Land; die Ansicht füllt sich mit der Nutzung.'
            },
            {
                title: 'Anmeldung nötig',
                text: 'Die Weltkarte sehen angemeldete Konten; in der Demo wirst du zum Anmelden aufgefordert.'
            }
        ]
    },
    es: {
        tagline: 'Tu historial ahora tiene un mapa mundial.',
        items: [
            {
                title: 'Nueva pestaña Mundo',
                text: 'El historial recibe una tercera vista junto a Lista y Mapa que abre un mapa mundial.'
            },
            {
                title: 'Pines anónimos de ciudades',
                text: 'Cada pin es una ciudad donde se ha usado locate.me, creado solo con la caché anónima de lugares, sin datos de usuario ni fechas.'
            },
            {
                title: 'Toca para ver la ciudad',
                text: 'Al tocar un pin se muestran la ciudad y el país; la vista se llena a medida que se usa la app.'
            },
            {
                title: 'Inicio de sesión necesario',
                text: 'El mapa mundial está disponible para cuentas con sesión iniciada; en la demo se te pedirá iniciar sesión.'
            }
        ]
    },
    fr: {
        tagline: 'Votre historique a désormais une carte mondiale.',
        items: [
            {
                title: 'Nouvel onglet Monde',
                text: 'L’historique gagne une troisième vue à côté de Liste et Carte, qui ouvre une carte mondiale.'
            },
            {
                title: 'Épingles de villes anonymes',
                text: 'Chaque épingle est une ville où locate.me a été utilisé, construite uniquement à partir du cache anonyme des lieux — sans données utilisateur ni horodatage.'
            },
            {
                title: 'Touchez pour voir la ville',
                text: 'Toucher une épingle affiche la ville et le pays ; la vue se remplit au fil de l’utilisation.'
            },
            {
                title: 'Connexion requise',
                text: 'La carte mondiale est visible pour les comptes connectés ; en mode démo, il vous sera demandé de vous connecter.'
            }
        ]
    }
};
