//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.control;

import static org.assertj.core.api.Assertions.assertThat;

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
}
