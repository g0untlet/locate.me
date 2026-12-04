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
                text: 'Every pin is a city where locate.me has been used, built only from the anonymous places cache — tap it for the city and country.'
            },
            {
                title: 'Browse by country',
                text: 'Country chips zoom the map into one country and its cities; All returns to the whole world.'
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
                text: 'Jeder Pin ist eine Stadt, in der locate.me genutzt wurde — nur aus dem anonymen Places-Cache; ein Tipp zeigt Stadt und Land.'
            },
            {
                title: 'Nach Ländern stöbern',
                text: 'Die Länder-Chips zoomen die Karte in ein Land und seine Städte; „Alle“ zeigt wieder die ganze Welt.'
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
                text: 'Cada pin es una ciudad donde se ha usado locate.me, creado solo con la caché anónima de lugares; al tocarlo se muestran la ciudad y el país.'
            },
            {
                title: 'Explora por país',
                text: 'Los chips de países acercan el mapa a un país y sus ciudades; Todos vuelve al mundo entero.'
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
                text: 'Chaque épingle est une ville où locate.me a été utilisé, construite uniquement à partir du cache anonyme des lieux ; touchez-la pour voir la ville et le pays.'
            },
            {
                title: 'Parcourir par pays',
                text: 'Les pastilles de pays zooment la carte sur un pays et ses villes ; Tous revient au monde entier.'
            },
            {
                title: 'Connexion requise',
                text: 'La carte mondiale est visible pour les comptes connectés ; en mode démo, il vous sera demandé de vous connecter.'
            }
        ]
    }
};
