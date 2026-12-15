//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.locator.control;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import net.gauntlet.locate.me.locator.entity.Position;

class PositionsLocalTimeTest {

    static final Instant NOW = Instant.parse("2026-12-14T18:00:00Z");

    static Position position(LocalDateTime local) {
        return new Position()
                .userId("user123")
                .latitude(48.1351)
                .longitude(11.5820)
                .timestamp(NOW)
                .savedLocalTime(local);
    }

    @Test
    void keepsLocalTimeWithinTheValidOffsetRange() {
        var berlin = position(LocalDateTime.ofInstant(NOW, ZoneOffset.ofHours(1)));
        var kiritimati = position(LocalDateTime.ofInstant(NOW, ZoneOffset.ofHours(14)));
        var baker = position(LocalDateTime.ofInstant(NOW, ZoneOffset.ofHours(-12)));

        Positions.normalizeLocalTime(berlin);
        Positions.normalizeLocalTime(kiritimati);
        Positions.normalizeLocalTime(baker);

        assertThat(berlin.savedLocalTime()).isEqualTo(LocalDateTime.of(2026, 12, 14, 19, 0, 0));
        assertThat(kiritimati.savedLocalTime()).isEqualTo(LocalDateTime.of(2026, 12, 15, 8, 0, 0));
        assertThat(baker.savedLocalTime()).isEqualTo(LocalDateTime.of(2026, 12, 14, 6, 0, 0));
    }

    @Test
    void dropsLocalTimeThatCannotBelongToTheTimestamp() {
        var tooFarAhead = position(LocalDateTime.ofInstant(NOW, ZoneOffset.ofHours(14)).plusSeconds(1));
        var tooFarBehind = position(LocalDateTime.ofInstant(NOW, ZoneOffset.ofHours(-12)).minusSeconds(1));

        Positions.normalizeLocalTime(tooFarAhead);
        Positions.normalizeLocalTime(tooFarBehind);

        assertThat(tooFarAhead.savedLocalTime()).isNull();
        assertThat(tooFarBehind.savedLocalTime()).isNull();
    }

    @Test
    void leavesNullLocalTimeAlone() {
        var position = position(null);

        Positions.normalizeLocalTime(position);

        assertThat(position.savedLocalTime()).isNull();
    }
}
