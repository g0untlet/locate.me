//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.control;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class SharePagesTest {

    final SharePages sharePages = new SharePages();

    @Test
    void actionLabelsAreBrandNamesWhileCopyFollowsTheLanguage() {
        // The two action buttons stay "Google Maps" / "locate.me" in every
        // language so they fit side by side on a narrow phone; the rest of the
        // page copy follows the recipient's language with an English fallback.
        for (String language : new String[]{"en", "de", "es", "fr", "pt", null}) {
            SharePages.Labels labels = this.sharePages.labels(language);
            assertThat(labels.openMaps()).isEqualTo("Google Maps");
            assertThat(labels.openApp()).isEqualTo("locate.me");
        }
        assertThat(this.sharePages.labels("de").eyebrow()).isEqualTo("Ein Ort, geteilt über locate.me");
        assertThat(this.sharePages.labels("es").eyebrow()).isEqualTo("Un lugar compartido con locate.me");
        assertThat(this.sharePages.labels("fr").eyebrow()).isEqualTo("Un lieu partagé avec locate.me");
        assertThat(this.sharePages.labels("en").eyebrow()).isEqualTo("A place shared via locate.me");
        assertThat(this.sharePages.labels("pt").eyebrow()).isEqualTo("A place shared via locate.me");
        assertThat(this.sharePages.labels(null).eyebrow()).isEqualTo("A place shared via locate.me");
    }

    @Test
    void urlsUseDotDecimalsIndependentOfTheServerLocale() {
        assertThat(this.sharePages.mapsUrl(48.13724, 11.57549))
                .isEqualTo("https://www.google.com/maps/search/?api=1&query=48.137240,11.575490");
        assertThat(this.sharePages.coordinates(48.13724, 11.57549)).isEqualTo("48.1372, 11.5755");
        assertThat(this.sharePages.osmEmbedUrl(48.13724, 11.57549))
                .isEqualTo("https://www.openstreetmap.org/export/embed.html"
                        + "?bbox=11.563490,48.129240,11.587490,48.145240"
                        + "&layer=mapnik&marker=48.137240,11.575490");
    }

    static SharePages.CollectionStop stop(Long positionId, String address, double latitude, double longitude,
            String timestamp, String savedLocalTime, String comment, String tag,
            Double elevation, String city, String country) {
        return new SharePages.CollectionStop(positionId, address, latitude, longitude,
                timestamp, savedLocalTime, comment, tag, elevation, city, country);
    }

    @Test
    void collectionLabelsAndDescriptionsFollowTheLanguage() {
        assertThat(this.sharePages.collectionLabels("de").eyebrow())
                .isEqualTo("Eine Sammlung, geteilt über locate.me");
        assertThat(this.sharePages.collectionLabels("pt").eyebrow())
                .isEqualTo("A collection shared via locate.me");
        assertThat(this.sharePages.collectionLabels("fr").mapTitle()).isEqualTo("Carte");
        assertThat(this.sharePages.collectionLabels("de").days()).isEqualTo("Tage");
        assertThat(this.sharePages.collectionLabels("es").highest()).isEqualTo("Punto más alto");
        assertThat(this.sharePages.collectionLabels("fr").distance()).isEqualTo("Distance");
        assertThat(this.sharePages.collectionLabels("en").timelineStart()).isEqualTo("Start");
        assertThat(this.sharePages.collectionLabels("en").timelineEnd()).isEqualTo("Finish");
        assertThat(this.sharePages.collectionLabels("de").timelineEnd()).isEqualTo("Ziel");
        assertThat(this.sharePages.collectionLabels("es").timelineStart()).isEqualTo("Inicio");
        assertThat(this.sharePages.collectionLabels("fr").timelineEnd()).isEqualTo("Arrivée");
        assertThat(this.sharePages.collectionDescription("en", 1))
                .isEqualTo("1 place shared via locate.me");
        assertThat(this.sharePages.collectionDescription("en", 3))
                .isEqualTo("3 places shared via locate.me");
        assertThat(this.sharePages.collectionDescription("de", 1))
                .isEqualTo("1 Ort, geteilt über locate.me");
        assertThat(this.sharePages.collectionDescription("es", 2))
                .isEqualTo("2 lugares compartidos con locate.me");
        assertThat(this.sharePages.collectionDescription("fr", 2))
                .isEqualTo("2 lieux partagés avec locate.me");
    }

    @Test
    void collectionDaysGroupBySavedLocalDateAndFallBackToTimestamp() {
        List<SharePages.CollectionStop> stops = List.of(
                stop(1L, "First", 48.13724, 11.57549,
                        "2026-12-14T09:32:00Z", "2026-12-14T19:32:00", "Sunset", "LEISURE",
                        521.0, "München", "Deutschland"),
                stop(2L, "Second", 48.14, 11.58,
                        "2026-12-14T11:00:00Z", "2026-12-14T21:00:00", null, null,
                        null, "München", "Deutschland"),
                stop(3L, "Next day", 48.15, 11.59,
                        "2026-12-15T07:05:00Z", "2026-12-15T08:05:00", null, null,
                        900.5, "Salzburg", "Österreich"),
                stop(4L, "Legacy", 48.16, 11.60,
                        "2026-12-16T23:59:00Z", null, null, null,
                        null, null, null));
        Map<Long, String> photoUrls = new LinkedHashMap<>();
        photoUrls.put(1L, "https://www.locate-me.net/s/token/photo/1");

        List<SharePages.DayView> days = this.sharePages.collectionDays(stops, photoUrls, "en");

        assertThat(days).hasSize(3);
        assertThat(days.get(0).label()).isEqualTo("Monday, 14 December 2026");
        assertThat(days.get(0).stops()).hasSize(2);
        SharePages.StopView first = days.get(0).stops().get(0);
        assertThat(first.index()).isEqualTo(1);
        assertThat(first.time()).isEqualTo("19:32");
        assertThat(first.coordinates()).isEqualTo("48.1372, 11.5755");
        assertThat(first.latitude()).isEqualTo("48.137240");
        assertThat(first.longitude()).isEqualTo("11.575490");
        assertThat(first.comment()).isEqualTo("Sunset");
        assertThat(first.tag()).isEqualTo("LEISURE");
        assertThat(first.hasPhoto()).isTrue();
        assertThat(first.photoUrl()).isEqualTo("https://www.locate-me.net/s/token/photo/1");
        assertThat(first.legDistance()).endsWith(" m");
        assertThat(days.get(0).stops().get(1).hasPhoto()).isFalse();
        assertThat(days.get(0).stops().get(1).legDistance()).isNotNull();
        assertThat(days.get(1).stops().get(0).time()).isEqualTo("08:05");
        assertThat(days.get(1).stops().get(0).legDistance()).isNotNull();
        assertThat(days.get(2).stops().get(0).index()).isEqualTo(4);
        assertThat(days.get(2).stops().get(0).time()).isEqualTo("23:59");
        assertThat(days.get(2).stops().get(0).hasPhoto()).isFalse();
        assertThat(days.get(2).stops().get(0).legDistance()).isNull();

        List<SharePages.DayView> german = this.sharePages.collectionDays(stops, Map.of(), "de");
        assertThat(german.getFirst().label()).isEqualTo("Montag, 14 Dezember 2026");
        assertThat(german.getFirst().stops().getFirst().hasPhoto()).isFalse();
    }

    @Test
    void collectionStatsMirrorTheAppHeader() {
        List<SharePages.CollectionStop> stops = List.of(
                stop(1L, "First", 48.13724, 11.57549,
                        "2026-12-14T09:32:00Z", "2026-12-14T19:32:00", null, null,
                        521.0, "München", "Deutschland"),
                stop(2L, "Second", 48.14, 11.58,
                        "2026-12-14T11:00:00Z", "2026-12-14T21:00:00", null, null,
                        900.5, "München", "Deutschland"),
                stop(3L, "Third", 48.15, 11.59,
                        "2026-12-15T07:05:00Z", "2026-12-15T08:05:00", null, null,
                        null, "Salzburg", "Österreich"));

        SharePages.CollectionStats stats = this.sharePages.collectionStats(stops);

        assertThat(stats.days()).isEqualTo(2);
        assertThat(stats.stops()).isEqualTo(3);
        assertThat(stats.cities()).isEqualTo(2);
        assertThat(stats.countries()).isEqualTo(2);
        assertThat(stats.highest()).isEqualTo("900.5 m");
        assertThat(stats.distance()).endsWith(" km");
        assertThat(stats.distance()).isNotEqualTo("0 m");

        SharePages.CollectionStats empty = this.sharePages.collectionStats(List.of());
        assertThat(empty).isEqualTo(new SharePages.CollectionStats(0, 0, "0 m", 0, 0, "—"));
        assertThat(SharePages.formatDistanceKm(0.3)).isEqualTo("300 m");
        assertThat(SharePages.formatDistanceKm(1.24)).isEqualTo("1.2 km");
        assertThat(SharePages.formatDistanceKm(450)).isEqualTo("~450 km");
        assertThat(SharePages.formatElevation(-12.0)).isEqualTo("-12 m");
        assertThat(SharePages.formatLegDistance(0.150)).isEqualTo("150 m");
        assertThat(SharePages.formatLegDistance(0.9996)).isEqualTo("1.0 km");
        assertThat(SharePages.formatLegDistance(1.24)).isEqualTo("1.2 km");
        assertThat(SharePages.formatLegDistance(299.96)).isEqualTo("~300 km");
        assertThat(SharePages.formatLegDistance(437)).isEqualTo("~437 km");
        assertThat(SharePages.formatLegDistance(-1)).isNull();
        assertThat(SharePages.formatLegDistance(Double.NaN)).isNull();
    }
}
