//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.List;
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

        // 'trip' is reserved for the upcoming trip shares: rejecting it now keeps
        // an unknown kind away from the public renderer.
        assertThatThrownBy(() -> this.shareLinks.validate("tusrshare", "trip", place()))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("kind");
    }

    static ShareLinks.CollectionPayload collection() {
        return new ShareLinks.CollectionPayload("Hawaii", List.of(
                new ShareLinks.CollectionStop(7L, "Viktualienmarkt 2, München", 48.13724, 11.57549,
                        "2026-12-14T09:32:00Z", "2026-12-14T19:32:00", "Sunset", "LEISURE", true),
                new ShareLinks.CollectionStop(8L, "Marienplatz, München", 48.13743, 11.57553,
                        "2026-12-15T08:00:00Z", null, null, null, false)));
    }

    @Test
    void collectionPayloadSurvivesTheJsonRoundTripIncludingNullFields() {
        var payload = collection();

        var parsed = ShareLinks.CollectionPayload.fromJSON(payload.toJSON());

        assertThat(parsed).isEqualTo(payload);
        assertThat(parsed.stops().get(1).comment()).isNull();
        assertThat(parsed.stops().get(1).savedLocalTime()).isNull();
    }

    @Test
    void collectionValidationAcceptsASnapshotAndRejectsUnsafeInput() {
        assertThatCode(() -> this.shareLinks.validateCollection("tusrshare", collection()))
                .doesNotThrowAnyException();

        assertThatThrownBy(() -> this.shareLinks.validateCollection("tusrshare",
                new ShareLinks.CollectionPayload("   ", List.of())))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("title");
        assertThatThrownBy(() -> this.shareLinks.validateCollection("tusrshare",
                new ShareLinks.CollectionPayload("Hawaii", List.of())))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("place");
        assertThatThrownBy(() -> this.shareLinks.validateCollection("tusrshare",
                new ShareLinks.CollectionPayload("Hawaii", List.of(
                        new ShareLinks.CollectionStop(0L, "Address", 48.1, 11.5,
                                "2026-12-14T09:32:00Z", null, null, null, false)))))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("positionId");
        assertThatThrownBy(() -> this.shareLinks.validateCollection("tusrshare",
                new ShareLinks.CollectionPayload("Hawaii", List.of(
                        new ShareLinks.CollectionStop(1L, "Address", 91.0, 11.5,
                                "2026-12-14T09:32:00Z", null, null, null, false)))))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("coordinates");

        var tooMany = IntStream.rangeClosed(1, 201)
                .mapToObj(id -> new ShareLinks.CollectionStop((long) id, "Address", 48.1, 11.5,
                        "2026-12-14T09:32:00Z", null, null, null, false))
                .toList();
        assertThatThrownBy(() -> this.shareLinks.validateCollection("tusrshare",
                new ShareLinks.CollectionPayload("Hawaii", tooMany)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("more than");

        var tooLarge = IntStream.rangeClosed(1, 200)
                .mapToObj(id -> new ShareLinks.CollectionStop((long) id, "A".repeat(512), 48.1, 11.5,
                        "2026-12-14T09:32:00Z", null, null, null, false))
                .toList();
        assertThatThrownBy(() -> this.shareLinks.validateCollection("tusrshare",
                new ShareLinks.CollectionPayload("Hawaii", tooLarge)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("too large");

        // The place validator stays place-only; collection snapshots must go
        // through validateCollection/createCollection.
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
