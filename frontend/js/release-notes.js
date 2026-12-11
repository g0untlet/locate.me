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
    version: '0.5.0_rc10',
    date: '2026-12-11',
    en: {
        tagline: 'Your places — now protected by your own password.',
        items: [
            {
                title: 'Secure your existing account',
                text: 'Until now your user ID alone was the key; set a password and recovery email once and your ID and all saved places stay exactly as they are.'
            },
            {
                title: 'New users can create their own accounts',
                text: 'Choose your own user ID, password and recovery email right in the app — no need to ask for an ID anymore.'
            },
            {
                title: 'Same places, one login',
                text: 'Everything you saved stays, and after the one-time login the app keeps you signed in on your device.'
            },
            {
                title: 'A little Christmas gift 🎁',
                text: 'There is a hidden arcade waiting for you — you will find it in Settings, right next to the version number. Have fun! 😊'
            }
        ]
    },
    de: {
        tagline: 'Deine Orte — jetzt durch dein eigenes Passwort geschützt.',
        items: [
            {
                title: 'Bestehendes Konto absichern',
                text: 'Bisher war deine Benutzer-ID allein der Schlüssel; lege einmalig ein Passwort und eine Wiederherstellungs-E-Mail fest — ID und alle gespeicherten Orte bleiben unverändert.'
            },
            {
                title: 'Neue Nutzer können eigene Konten erstellen',
                text: 'Wähle Benutzer-ID, Passwort und Wiederherstellungs-E-Mail direkt in der App — du musst keine ID mehr anfragen.'
            },
            {
                title: 'Gleiche Orte, eine Anmeldung',
                text: 'Alles Gespeicherte bleibt erhalten, und nach der einmaligen Anmeldung bleibst du auf deinem Gerät angemeldet.'
            },
            {
                title: 'Ein kleines Weihnachtsgeschenk 🎁',
                text: 'Es gibt eine versteckte Arcade — du findest sie in den Einstellungen, direkt neben der Versionsnummer. Viel Spaß! 😊'
            }
        ]
    },
    es: {
        tagline: 'Tus lugares — ahora protegidos por tu propia contraseña.',
        items: [
            {
                title: 'Protege tu cuenta actual',
                text: 'Hasta ahora tu ID de usuario era la única llave; define una vez una contraseña y un correo de recuperación: tu ID y todos los lugares guardados no cambian.'
            },
            {
                title: 'Los nuevos usuarios pueden crear su propia cuenta',
                text: 'Elige tu ID, contraseña y correo de recuperación directamente en la app; ya no hace falta pedir un ID.'
            },
            {
                title: 'Los mismos lugares, un solo inicio',
                text: 'Todo lo guardado sigue igual y, tras el primer inicio de sesión, la app te mantiene conectado en tu dispositivo.'
            },
            {
                title: 'Un pequeño regalo de Navidad 🎁',
                text: 'Hay una arcade escondida: la encontrarás en Ajustes, justo al lado del número de versión. ¡Que te diviertas! 😊'
            }
        ]
    },
    fr: {
        tagline: 'Vos lieux — désormais protégés par votre propre mot de passe.',
        items: [
            {
                title: 'Sécurisez votre compte existant',
                text: 'Jusqu’ici, votre ID utilisateur était la seule clé ; définissez une fois un mot de passe et un e-mail de récupération : votre ID et tous vos lieux enregistrés restent inchangés.'
            },
            {
                title: 'Les nouveaux utilisateurs peuvent créer leur propre compte',
                text: 'Choisissez votre ID, mot de passe et e-mail de récupération directement dans l’app — plus besoin d’en demander un.'
            },
            {
                title: 'Les mêmes lieux, une seule connexion',
                text: 'Tout ce qui est enregistré reste intact et, après la première connexion, l’app vous garde connecté sur votre appareil.'
            },
            {
                title: 'Un petit cadeau de Noël 🎁',
                text: 'Une arcade cachée vous attend — vous la trouverez dans les réglages, juste à côté du numéro de version. Amusez-vous bien ! 😊'
            }
        ]
    }
};
