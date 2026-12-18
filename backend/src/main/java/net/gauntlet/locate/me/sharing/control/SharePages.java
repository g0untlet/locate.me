//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.control;

import java.util.Locale;
import net.gauntlet.locate.me.Control;

/**
 * Presentation helpers for the public share page: the recipient's language and
 * the links a shared place needs. Kept in the control layer so the page
 * boundary stays a thin adapter and the strings are unit-testable.
 */
@Control
public class SharePages {

    /**
     * Fixed labels of the public page. The place itself (title, moment) is user
     * data and is never translated.
     */
    public record Labels(String eyebrow, String openMaps, String openApp, String foot,
            String privacy, String mapTitle) {
    }

    // The two action labels are brand names and stay untranslated: they must sit
    // side by side on a 320 px phone, and the long "Open in Google Maps" forms
    // wrapped onto separate rows.
    static final Labels ENGLISH = new Labels(
            "A place shared via locate.me",
            "Google Maps",
            "locate.me",
            "locate.me — your places, always within reach.",
            "The place is read from this link only — nothing about it is stored on the server.",
            "Map");

    static final Labels GERMAN = new Labels(
            "Ein Ort, geteilt über locate.me",
            "Google Maps",
            "locate.me",
            "locate.me — deine Orte, immer in Reichweite.",
            "Der Ort steckt nur in diesem Link — auf dem Server wird nichts dazu gespeichert.",
            "Karte");

    static final Labels SPANISH = new Labels(
            "Un lugar compartido con locate.me",
            "Google Maps",
            "locate.me",
            "locate.me — tus lugares, siempre a tu alcance.",
            "El lugar solo está en este enlace: en el servidor no se guarda nada sobre él.",
            "Mapa");

    static final Labels FRENCH = new Labels(
            "Un lieu partagé avec locate.me",
            "Google Maps",
            "locate.me",
            "locate.me — vos lieux, toujours à portée de main.",
            "Le lieu n’existe que dans ce lien — rien n’est enregistré à son sujet sur le serveur.",
            "Carte");

    public Labels labels(String language) {
        return switch (language == null ? "" : language) {
            case "de" -> GERMAN;
            case "es" -> SPANISH;
            case "fr" -> FRENCH;
            default -> ENGLISH;
        };
    }

    public String coordinates(double latitude, double longitude) {
        return String.format(Locale.ROOT, "%.4f, %.4f", latitude, longitude);
    }

    public String mapsUrl(double latitude, double longitude) {
        return String.format(Locale.ROOT,
                "https://www.google.com/maps/search/?api=1&query=%f,%f", latitude, longitude);
    }

    /**
     * A ~1.5 km box around the point with a marker, using the official OSM embed
     * (no JavaScript library, no API key).
     */
    public String osmEmbedUrl(double latitude, double longitude) {
        double latDelta = 0.008;
        double lonDelta = 0.012;
        return String.format(Locale.ROOT,
                "https://www.openstreetmap.org/export/embed.html?bbox=%f,%f,%f,%f&layer=mapnik&marker=%f,%f",
                longitude - lonDelta, latitude - latDelta,
                longitude + lonDelta, latitude + latDelta,
                latitude, longitude);
    }
}
