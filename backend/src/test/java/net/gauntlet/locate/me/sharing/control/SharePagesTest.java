//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.control;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class SharePagesTest {

    final SharePages sharePages = new SharePages();

    @Test
    void labelsFollowTheRecipientLanguageAndFallBackToEnglish() {
        assertThat(this.sharePages.labels("de").openMaps()).isEqualTo("In Google Maps öffnen");
        assertThat(this.sharePages.labels("es").openMaps()).isEqualTo("Abrir en Google Maps");
        assertThat(this.sharePages.labels("fr").openMaps()).isEqualTo("Ouvrir dans Google Maps");
        assertThat(this.sharePages.labels("en").openMaps()).isEqualTo("Open in Google Maps");
        assertThat(this.sharePages.labels("pt").openMaps()).isEqualTo("Open in Google Maps");
        assertThat(this.sharePages.labels(null).openMaps()).isEqualTo("Open in Google Maps");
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
