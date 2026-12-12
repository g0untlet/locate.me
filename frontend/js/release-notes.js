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
    version: '0.6.0',
    date: '2026-12-12',
    en: {
        tagline: 'Every place now tells its story.',
        items: [
            {
                title: 'Weather, UV and altitude in one line',
                text: 'Each saved place now shows what it was like when you were there — condition, temperature, UV index and elevation, for example “Clear sky, 25 °C, UV high, 521 m above sea level”.'
            },
            {
                title: 'Visible without opening it',
                text: 'The line sits right below the address, so your history reads like a diary instead of a list of coordinates.'
            },
            {
                title: 'In every shared message',
                text: 'When you share a place, the moment travels with it, so the recipient sees more than just a pin on a map.'
            }
        ]
    },
    de: {
        tagline: 'Jeder Ort erzählt jetzt seine Geschichte.',
        items: [
            {
                title: 'Wetter, UV und Höhe in einer Zeile',
                text: 'Jeder gespeicherte Ort zeigt jetzt, wie es dort war, als du ihn gespeichert hast — Wetter, Temperatur, UV-Index und Höhe, zum Beispiel „Klarer Himmel, 25 °C, UV hoch, 521 m über dem Meer“.'
            },
            {
                title: 'Sichtbar, ohne aufklappen',
                text: 'Die Zeile steht direkt unter der Adresse — deine Historie liest sich wie ein Tagebuch statt wie eine Liste von Koordinaten.'
            },
            {
                title: 'In jeder geteilten Nachricht',
                text: 'Wenn du einen Ort teilst, reist der Moment mit, sodass der Empfänger mehr sieht als nur einen Punkt auf der Karte.'
            }
        ]
    },
    es: {
        tagline: 'Ahora cada lugar cuenta su historia.',
        items: [
            {
                title: 'Tiempo, UV y altitud en una línea',
                text: 'Cada lugar guardado muestra ahora cómo estaba cuando lo guardaste: cielo, temperatura, índice UV y altitud, por ejemplo «Cielo despejado, 25 °C, UV alto, 521 m sobre el nivel del mar».'
            },
            {
                title: 'Visible sin abrirlo',
                text: 'La línea aparece justo debajo de la dirección, así tu historial se lee como un diario en lugar de una lista de coordenadas.'
            },
            {
                title: 'En cada mensaje compartido',
                text: 'Al compartir un lugar, el momento viaja con él, para que quien lo recibe vea más que un punto en el mapa.'
            }
        ]
    },
    fr: {
        tagline: 'Chaque lieu raconte désormais son histoire.',
        items: [
            {
                title: 'Météo, UV et altitude sur une ligne',
                text: 'Chaque lieu enregistré indique désormais les conditions au moment où vous l’avez sauvegardé : ciel, température, indice UV et altitude, par exemple « Ciel dégagé, 25 °C, UV élevé, 521 m au-dessus du niveau de la mer ».'
            },
            {
                title: 'Visible sans ouvrir la fiche',
                text: 'La ligne apparaît juste sous l’adresse : votre historique se lit comme un journal au lieu d’une liste de coordonnées.'
            },
            {
                title: 'Dans chaque message partagé',
                text: 'Lorsque vous partagez un lieu, le moment l’accompagne, pour que le destinataire voie plus qu’un simple point sur la carte.'
            }
        ]
    }
};
