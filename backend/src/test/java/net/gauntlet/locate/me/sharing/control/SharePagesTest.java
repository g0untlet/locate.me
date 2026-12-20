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

    @Test
    void collectionLabelsAndDescriptionsFollowTheLanguage() {
        assertThat(this.sharePages.collectionLabels("de").eyebrow())
                .isEqualTo("Eine Sammlung, geteilt über locate.me");
        assertThat(this.sharePages.collectionLabels("pt").eyebrow())
                .isEqualTo("A collection shared via locate.me");
        assertThat(this.sharePages.collectionLabels("fr").mapTitle()).isEqualTo("Carte");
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
        var payload = new ShareLinks.CollectionPayload("Hawaii", List.of(
                new ShareLinks.CollectionStop(1L, "First", 48.13724, 11.57549,
                        "2026-12-14T09:32:00Z", "2026-12-14T19:32:00", "Sunset", "LEISURE", true),
                new ShareLinks.CollectionStop(2L, "Second", 48.14, 11.58,
                        "2026-12-14T11:00:00Z", "2026-12-14T21:00:00", null, null, false),
                new ShareLinks.CollectionStop(3L, "Next day", 48.15, 11.59,
                        "2026-12-15T07:05:00Z", "2026-12-15T08:05:00", null, null, false),
                new ShareLinks.CollectionStop(4L, "Legacy", 48.16, 11.60,
                        "2026-12-16T23:59:00Z", null, null, null, false)));
        Map<Long, String> photoUrls = new LinkedHashMap<>();
        photoUrls.put(1L, "https://www.locate-me.net/s/token/photo/1");

        List<SharePages.DayView> days = this.sharePages.collectionDays(payload, photoUrls, "en");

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
        assertThat(days.get(0).stops().get(1).hasPhoto()).isFalse();
        assertThat(days.get(1).stops().get(0).time()).isEqualTo("08:05");
        assertThat(days.get(2).stops().get(0).index()).isEqualTo(4);
        assertThat(days.get(2).stops().get(0).time()).isEqualTo("23:59");
        assertThat(days.get(2).stops().get(0).hasPhoto()).isFalse();

        List<SharePages.DayView> german = this.sharePages.collectionDays(payload, Map.of(), "de");
        assertThat(german.getFirst().label()).isEqualTo("Montag, 14 Dezember 2026");
        assertThat(german.getFirst().stops().getFirst().hasPhoto()).isFalse();
    }
}
