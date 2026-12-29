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
    version: '0.6.1_rc3',
    date: '2026-12-29',
    en: {
        tagline: 'Your places, now in collections — ready to share.',
        items: [
            {
                title: 'Photos on your places',
                text: 'Add a photo to any saved location — it is compressed before upload and stays private to your account unless you share it.'
            },
            {
                title: 'Collections with a timeline',
                text: 'Group places into named collections like a trip or your favourite photo spots — each with a day-by-day timeline, stats, a map trace and photos.'
            },
            {
                title: 'Share by link',
                text: 'Send a place or a whole collection with a short link. Changes appear right away, and you can revoke the link at any time.'
            },
            {
                title: 'Collection story cards',
                text: 'Turn any collection into a 4:5 story card with photos, stop details, weather and a map — generated on your device and ready to save or share.'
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
                text: 'Füge jedem gespeicherten Ort ein Foto hinzu — es wird vor dem Hochladen komprimiert und bleibt privat in deinem Konto, solange du es nicht teilst.'
            },
            {
                title: 'Sammlungen mit Timeline',
                text: 'Fasse Orte zu benannten Sammlungen zusammen — etwa für eine Reise oder deine Lieblings-Fotospots: mit Tagesabschnitten, Statistiken, Kartenverlauf und Fotos.'
            },
            {
                title: 'Per Link teilen',
                text: 'Sende einen Ort oder eine ganze Sammlung per Kurzlink. Änderungen erscheinen sofort, und du kannst den Link jederzeit widerrufen.'
            },
            {
                title: 'Story-Karten für Sammlungen',
                text: 'Mach aus jeder Sammlung eine 4:5-Story-Karte mit Fotos, Ortsdetails, Wetter und Karte — direkt auf deinem Gerät erstellt und bereit zum Speichern oder Teilen.'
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
                text: 'Añade una foto a cualquier lugar guardado: se comprime antes de subirla y queda privada en tu cuenta salvo que la compartas.'
            },
            {
                title: 'Colecciones con cronología',
                text: 'Agrupa lugares en colecciones con nombre, como un viaje o tus rincones favoritos para fotos: con secciones por día, estadísticas, recorrido en el mapa y fotos.'
            },
            {
                title: 'Compartir por enlace',
                text: 'Envía un lugar o una colección completa con un enlace corto. Los cambios aparecen al instante y puedes revocar el enlace cuando quieras.'
            },
            {
                title: 'Tarjetas de historia de colecciones',
                text: 'Convierte cualquier colección en una tarjeta 4:5 con fotos, detalles de cada parada, tiempo y mapa, generada en tu dispositivo y lista para guardar o compartir.'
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
                text: 'Ajoutez une photo à chaque lieu enregistré — elle est compressée avant l’envoi et reste privée dans votre compte tant que vous ne la partagez pas.'
            },
            {
                title: 'Collections avec chronologie',
                text: 'Regroupez vos lieux dans des collections nommées, comme un voyage ou vos spots photo préférés : avec sections par jour, statistiques, tracé sur la carte et photos.'
            },
            {
                title: 'Partager par lien',
                text: 'Envoyez un lieu ou une collection entière avec un lien court. Les modifications apparaissent immédiatement et vous pouvez révoquer le lien à tout moment.'
            },
            {
                title: 'Cartes souvenir de collections',
                text: 'Transformez n’importe quelle collection en carte 4:5 avec photos, détails des arrêts, météo et carte — générée sur votre appareil, prête à enregistrer ou partager.'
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
