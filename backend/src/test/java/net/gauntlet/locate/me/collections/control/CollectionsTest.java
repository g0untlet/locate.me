//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.collections.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.Test;
import net.gauntlet.locate.me.collections.entity.Collection;

class CollectionsTest {

    final Collections collections = new Collections();

    @Test
    void namesAreTrimmedAndMustBeOneToHundredCharacters() {
        assertThat(this.collections.normalizeName("  Hawaii  ")).isEqualTo("Hawaii");
        assertThat(this.collections.normalizeName("x".repeat(100))).hasSize(100);

        assertThatThrownBy(() -> this.collections.normalizeName(null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("name");
        assertThatThrownBy(() -> this.collections.normalizeName("   "))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("name");
        assertThatThrownBy(() -> this.collections.normalizeName("x".repeat(101)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("name");
    }

    @Test
    void summaryOrdersMembersByTimestampAndDerivesRangeAndCoverPhotos() {
        Collection collection = new Collection()
                .id(9L)
                .userId("tusrcoll")
                .name("Best photo spots")
                .createdAt(Instant.parse("2026-12-01T10:00:00Z"));
        Instant first = Instant.parse("2026-12-01T10:00:00Z");
        Instant second = Instant.parse("2026-12-02T11:30:00Z");
        Instant third = Instant.parse("2026-12-03T08:15:00Z");

        Collections.CollectionSummary summary = Collections.summarize(collection, List.of(
                new Collections.Member(30L, third, true, "Salzburg"),
                new Collections.Member(10L, first, false, "München"),
                new Collections.Member(20L, second, true, " münchen ")));

        assertThat(summary.stopCount()).isEqualTo(3);
        assertThat(summary.cityCount()).isEqualTo(2);
        assertThat(summary.toJSON().getJsonNumber("cityCount").intValue()).isEqualTo(2);
        assertThat(summary.positionIds()).containsExactly(10L, 20L, 30L);
        assertThat(summary.photoPositionIds()).containsExactly(20L, 30L);
        assertThat(summary.startedAt()).isEqualTo(first);
        assertThat(summary.endedAt()).isEqualTo(third);
        assertThat(List.of(
                summary.toJSON().getJsonArray("positionIds").getJsonNumber(0).longValue(),
                summary.toJSON().getJsonArray("positionIds").getJsonNumber(1).longValue(),
                summary.toJSON().getJsonArray("positionIds").getJsonNumber(2).longValue()))
                .containsExactly(10L, 20L, 30L);
    }

    @Test
    void summaryOfAnEmptyCollectionHasNoRangeOrCoverPhotos() {
        Collection collection = new Collection()
                .id(7L)
                .userId("tusrcoll")
                .name("Empty")
                .createdAt(Instant.parse("2026-12-01T10:00:00Z"));

        Collections.CollectionSummary summary = Collections.summarize(collection, List.of());

        assertThat(summary.stopCount()).isZero();
        assertThat(summary.cityCount()).isZero();
        assertThat(summary.toJSON().getJsonNumber("cityCount").intValue()).isZero();
        assertThat(summary.positionIds()).isEmpty();
        assertThat(summary.photoPositionIds()).isEmpty();
        assertThat(summary.startedAt()).isNull();
        assertThat(summary.endedAt()).isNull();
        assertThat(summary.toJSON().containsKey("startedAt")).isFalse();
    }


    @Test
    void summaryIgnoresBlankCities() {
        Collection collection = new Collection()
                .id(8L)
                .userId("tusrcoll")
                .name("Blank cities")
                .createdAt(Instant.parse("2026-12-01T10:00:00Z"));
        Instant first = Instant.parse("2026-12-01T10:00:00Z");
        Instant second = Instant.parse("2026-12-02T11:30:00Z");

        Collections.CollectionSummary summary = Collections.summarize(collection, List.of(
                new Collections.Member(11L, first, false, null),
                new Collections.Member(12L, second, false, "   ")));

        assertThat(summary.cityCount()).isZero();
    }

    @Test
    void bulkPositionIdsAreDeduplicatedAndValidated() {
        assertThat(Collections.normalizePositionIds(List.of(3L, 1L, 3L, 2L)))
                .containsExactly(3L, 1L, 2L);

        assertThatThrownBy(() -> Collections.normalizePositionIds(List.of()))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("positionIds");
        assertThatThrownBy(() -> Collections.normalizePositionIds(List.of(1L, 0L)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("positionIds");
        assertThatThrownBy(() -> Collections.normalizePositionIds(Arrays.asList(1L, null)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("positionIds");
    }
}
