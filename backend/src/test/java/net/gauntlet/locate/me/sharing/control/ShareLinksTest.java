//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import net.gauntlet.locate.me.sharing.entity.ShareLink;

class ShareLinksTest {

    final ShareLinks shareLinks = new ShareLinks();

    static ShareLinks.SharePayload place() {
        return new ShareLinks.SharePayload(
                "Viktualienmarkt 2, München", "Clear sky, 21 °C, UV high", 48.13724, 11.57549);
    }

    @Test
    void tokenIsUrlSafeAndNeverRepeats() {
        var tokens = IntStream.range(0, 200).mapToObj(i -> ShareLinks.newToken()).toList();

        assertThat(tokens).allMatch(token -> token.matches("[A-Za-z0-9_-]{22}"));
        assertThat(tokens).doesNotHaveDuplicates();
    }

    @Test
    void payloadSurvivesTheJsonRoundTrip() {
        var payload = place();

        var parsed = ShareLinks.SharePayload.fromJSON(payload.toJSON());

        assertThat(parsed).isEqualTo(payload);
    }

    @Test
    void validationAcceptsAPlaceAndRejectsEverythingElse() {
        assertThatCode(() -> this.shareLinks.validate("tusrshare", ShareLinks.KIND_PLACE, place()))
                .doesNotThrowAnyException();

        assertThatThrownBy(() -> this.shareLinks.validate(
                "tusrshare", ShareLinks.KIND_PLACE,
                new ShareLinks.SharePayload("   ", "", 48.1, 11.5)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("title");

        assertThatThrownBy(() -> this.shareLinks.validate(
                "tusrshare", ShareLinks.KIND_PLACE,
                new ShareLinks.SharePayload("t", "", 91.0, 11.5)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("coordinates");

        assertThatThrownBy(() -> this.shareLinks.validate(
                "tusrshare", ShareLinks.KIND_PLACE,
                new ShareLinks.SharePayload("t", "x".repeat(201), 48.1, 11.5)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("subtitle");

        // Any kind other than place is rejected by the place validator;
        // collection links are created through createCollection.
        assertThatThrownBy(() -> this.shareLinks.validate("tusrshare", "trip", place()))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("kind");
        assertThatThrownBy(() -> this.shareLinks.validate(
                "tusrshare", ShareLinks.KIND_COLLECTION, place()))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("kind");
    }

    @Test
    void expiredLinksAreNotReadable() {
        var expired = new ShareLink().expiresAt(Instant.now().minusSeconds(60));
        var openEnded = new ShareLink();
        var stillValid = new ShareLink().expiresAt(Instant.now().plusSeconds(60));

        assertThat(this.shareLinks.isReadable(expired)).isFalse();
        assertThat(this.shareLinks.isReadable(openEnded)).isTrue();
        assertThat(this.shareLinks.isReadable(stillValid)).isTrue();
    }
}
