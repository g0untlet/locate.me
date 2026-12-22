//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.control;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import net.gauntlet.locate.me.Control;
import net.gauntlet.locate.me.locator.control.DistanceCalculator;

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

    public record CollectionLabels(String eyebrow, String openApp, String foot,
            String privacy, String mapTitle, String empty,
            String days, String stops, String distance, String cities, String countries, String highest,
            String timelineStart, String timelineEnd) {
    }

    /** Neutral input for one live stop on the public collection page. */
    public record CollectionStop(Long positionId, String address, double latitude, double longitude,
            String timestamp, String savedLocalTime, String comment, String tag,
            Double elevation, String city, String country) {
    }

    /** Stats header values formatted for the public collection page. */
    public record CollectionStats(int days, int stops, String distance, int cities,
            int countries, String highest) {
    }

    /** One stop rendered on the public collection page. */
    public record StopView(int index, String address, String time, String coordinates,
            String latitude, String longitude, String comment, String tag,
            boolean hasPhoto, String photoUrl, String legDistance) {
    }

    public record DayView(String label, List<StopView> stops) {
    }

    static final Pattern SAVED_LOCAL_TIME = Pattern.compile("^(\\d{4}-\\d{2}-\\d{2})T(\\d{2}:\\d{2})");
    static final DateTimeFormatter TIME_FORMAT = DateTimeFormatter.ofPattern("HH:mm");
    static final DateTimeFormatter DAY_FORMAT_EN =
            DateTimeFormatter.ofPattern("EEEE, d MMMM yyyy", Locale.ENGLISH);
    static final double APPROX_DISTANCE_KM = 300;

    static final CollectionLabels COLLECTION_EN = new CollectionLabels(
            "A collection shared via locate.me",
            "locate.me",
            "locate.me — your places, always within reach.",
            "Anyone with this link can see the current places, photos and comments in this collection. The owner can update it at any time.",
            "Map",
            "No places in this collection.",
            "Days", "Stops", "Distance", "Cities", "Countries", "Highest",
            "Start", "Finish");

    static final CollectionLabels COLLECTION_DE = new CollectionLabels(
            "Eine Sammlung, geteilt über locate.me",
            "locate.me",
            "locate.me — deine Orte, immer in Reichweite.",
            "Jeder mit diesem Link kann die aktuellen Orte, Fotos und Kommentare dieser Sammlung sehen. Der Besitzer kann sie jederzeit ändern.",
            "Karte",
            "Keine Orte in dieser Sammlung.",
            "Tage", "Stopps", "Distanz", "Städte", "Länder", "Höchster Punkt",
            "Start", "Ziel");

    static final CollectionLabels COLLECTION_ES = new CollectionLabels(
            "Una colección compartida con locate.me",
            "locate.me",
            "locate.me — tus lugares, siempre a tu alcance.",
            "Cualquier persona con este enlace puede ver los lugares, las fotos y los comentarios actuales de esta colección. El propietario puede cambiarla en cualquier momento.",
            "Mapa",
            "No hay lugares en esta colección.",
            "Días", "Paradas", "Distancia", "Ciudades", "Países", "Punto más alto",
            "Inicio", "Fin");

    static final CollectionLabels COLLECTION_FR = new CollectionLabels(
            "Une collection partagée via locate.me",
            "locate.me",
            "locate.me — vos lieux, toujours à portée de main.",
            "Toute personne disposant de ce lien peut voir les lieux, les photos et les commentaires actuels de cette collection. Le propriétaire peut la modifier à tout moment.",
            "Carte",
            "Aucun lieu dans cette collection.",
            "Jours", "Étapes", "Distance", "Villes", "Pays", "Point culminant",
            "Départ", "Arrivée");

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

    public CollectionLabels collectionLabels(String language) {
        return switch (language == null ? "" : language) {
            case "de" -> COLLECTION_DE;
            case "es" -> COLLECTION_ES;
            case "fr" -> COLLECTION_FR;
            default -> COLLECTION_EN;
        };
    }

    public String collectionDescription(String language, int stopCount) {
        String count = String.valueOf(stopCount);
        return switch (language == null ? "" : language) {
            case "de" -> stopCount == 1
                    ? "1 Ort, geteilt über locate.me"
                    : count + " Orte, geteilt über locate.me";
            case "es" -> stopCount == 1
                    ? "1 lugar compartido con locate.me"
                    : count + " lugares compartidos con locate.me";
            case "fr" -> stopCount == 1
                    ? "1 lieu partagé avec locate.me"
                    : count + " lieux partagés avec locate.me";
            default -> stopCount == 1
                    ? "1 place shared via locate.me"
                    : count + " places shared via locate.me";
        };
    }

    /**
     * Groups live collection stops into day sections and formats each stop's
     * local time. Saved local time (R2) is preferred; older stops without it
     * fall back to the UTC timestamp so the output stays deterministic. Photo
     * URLs are resolved by the boundary from the owner's current positions;
     * stops whose photo disappeared simply omit it.
     */
    public List<DayView> collectionDays(List<CollectionStop> stops,
            Map<Long, String> photoUrls, String language) {
        Map<String, List<StopView>> byDay = new LinkedHashMap<>();
        int stopIndex = 0;
        for (int i = 0; i < stops.size(); i++) {
            CollectionStop stop = stops.get(i);
            stopIndex++;
            String[] dayAndTime = dayAndTime(stop);
            String dayKey = dayAndTime[0];
            String time = dayAndTime[1];
            String photoUrl = stop.positionId() == null ? null : photoUrls.get(stop.positionId());
            String legDistance = null;
            if (i + 1 < stops.size()) {
                CollectionStop next = stops.get(i + 1);
                double km = DistanceCalculator.haversine(
                        stop.latitude(), stop.longitude(),
                        next.latitude(), next.longitude());
                if (!Double.isNaN(km)) {
                    legDistance = formatLegDistance(km);
                }
            }
            StopView view = new StopView(
                    stopIndex,
                    stop.address(),
                    time,
                    coordinates(stop.latitude(), stop.longitude()),
                    rawCoordinate(stop.latitude()),
                    rawCoordinate(stop.longitude()),
                    stop.comment(),
                    stop.tag(),
                    photoUrl != null,
                    photoUrl,
                    legDistance);
            byDay.computeIfAbsent(dayKey, key -> new ArrayList<>()).add(view);
        }
        DateTimeFormatter formatter = dayFormatter(language);
        List<DayView> days = new ArrayList<>();
        for (var entry : byDay.entrySet()) {
            String label = entry.getKey();
            if (!label.isBlank()) {
                try {
                    label = LocalDate.parse(entry.getKey()).format(formatter);
                } catch (RuntimeException e) {
                    // keep the raw key when an imported stop carries an odd date
                }
            }
            days.add(new DayView(label, List.copyOf(entry.getValue())));
        }
        return List.copyOf(days);
    }

    /**
     * Mirrors the collection detail stats header: days, stops, straight-line
     * distance sum between consecutive stops in timestamp order, distinct
     * cities/countries and the highest elevation. All values derive from data
     * already exposed on the page (or stored fields of its stops).
     */
    public CollectionStats collectionStats(List<CollectionStop> stops) {
        if (stops == null || stops.isEmpty()) {
            return new CollectionStats(0, 0, "0 m", 0, 0, "—");
        }
        Set<String> days = new HashSet<>();
        Set<String> cities = new HashSet<>();
        Set<String> countries = new HashSet<>();
        Double highest = null;
        double totalKm = 0;
        CollectionStop previous = null;
        for (CollectionStop stop : stops) {
            String dayKey = dayAndTime(stop)[0];
            if (!dayKey.isBlank()) {
                days.add(dayKey);
            }
            if (stop.city() != null && !stop.city().isBlank()) {
                cities.add(stop.city().strip().toLowerCase(Locale.ROOT));
            }
            if (stop.country() != null && !stop.country().isBlank()) {
                countries.add(stop.country().strip().toLowerCase(Locale.ROOT));
            }
            Double elevation = stop.elevation();
            if (elevation != null && !Double.isNaN(elevation) && !Double.isInfinite(elevation)) {
                highest = highest == null ? elevation : Math.max(highest, elevation);
            }
            if (previous != null) {
                double distance = DistanceCalculator.haversine(
                        previous.latitude(), previous.longitude(),
                        stop.latitude(), stop.longitude());
                if (!Double.isNaN(distance)) {
                    totalKm += distance;
                }
            }
            previous = stop;
        }
        return new CollectionStats(
                days.size(),
                stops.size(),
                formatDistanceKm(totalKm),
                cities.size(),
                countries.size(),
                formatElevation(highest));
    }

    static String[] dayAndTime(CollectionStop stop) {
        Matcher local = SAVED_LOCAL_TIME.matcher(
                stop.savedLocalTime() == null ? "" : stop.savedLocalTime());
        if (local.find()) {
            return new String[]{local.group(1), local.group(2)};
        }
        if (stop.timestamp() != null && !stop.timestamp().isBlank()) {
            try {
                var instant = Instant.parse(stop.timestamp()).atZone(ZoneOffset.UTC);
                return new String[]{
                        instant.toLocalDate().toString(),
                        instant.toLocalTime().format(TIME_FORMAT)};
            } catch (RuntimeException e) {
                return new String[]{"", ""};
            }
        }
        return new String[]{"", ""};
    }

    static String formatDistanceKm(double km) {
        if (Double.isNaN(km)) {
            return "0 m";
        }
        if (km < 1) {
            return Math.round(km * 1000) + " m";
        }
        if (km < APPROX_DISTANCE_KM) {
            return String.format(Locale.ROOT, "%.1f km", km);
        }
        return "~" + Math.round(km) + " km";
    }

    /**
     * Boundary-safe formatting for a single timeline leg (mirrors the app):
     * below 1 km whole meters, promoting a rounded 1000 m to 1.0 km; 1–300 km
     * one decimal, promoting a rounded 300.0 km to ~300 km; from 300 km the
     * rounded tilde style.
     */
    static String formatLegDistance(double km) {
        if (Double.isNaN(km) || km < 0) {
            return null;
        }
        long roundedMeters = Math.round(km * 1000);
        if (roundedMeters < 1000) {
            return roundedMeters + " m";
        }
        double oneDecimal = Math.round(km * 10.0) / 10.0;
        if (oneDecimal < APPROX_DISTANCE_KM) {
            return String.format(Locale.ROOT, "%.1f km", oneDecimal);
        }
        return "~" + Math.round(km) + " km";
    }

    static String formatElevation(Double elevation) {
        if (elevation == null) {
            return "—";
        }
        if (elevation == Math.rint(elevation)) {
            return ((long) elevation.doubleValue()) + " m";
        }
        return String.format(Locale.ROOT, "%.1f m", elevation);
    }

    static DateTimeFormatter dayFormatter(String language) {
        Locale locale = switch (language == null ? "" : language) {
            case "de" -> Locale.GERMAN;
            case "es" -> Locale.forLanguageTag("es");
            case "fr" -> Locale.FRENCH;
            default -> Locale.ENGLISH;
        };
        return "en".equals(language) || language == null || language.isBlank()
                ? DAY_FORMAT_EN
                : DateTimeFormatter.ofPattern("EEEE, d MMMM yyyy", locale);
    }

    static String rawCoordinate(double value) {
        return String.format(Locale.ROOT, "%.6f", value);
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
