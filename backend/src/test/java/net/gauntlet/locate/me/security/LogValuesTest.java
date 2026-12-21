//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.security;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class LogValuesTest {

    @Test
    void replacesLineBreaksAndTabs() {
        assertThat(LogValues.safe("hero\r\nname\tend")).isEqualTo("hero??name?end");
    }

    @Test
    void capsOverlongValues() {
        String safe = LogValues.safe("x".repeat(100));

        assertThat(safe).hasSize(65).endsWith("…");
    }

    @Test
    void rendersNullAsLiteral() {
        assertThat(LogValues.safe(null)).isEqualTo("null");
    }

    @Test
    void redactsShareTokensFromLoggedPaths() {
        assertThat(LogValues.redactSharePath("/api/s/abc123XYZ_-"))
                .isEqualTo("/api/s/{token}");
        assertThat(LogValues.redactSharePath("/api/s/abc123XYZ_-/photo/42"))
                .isEqualTo("/api/s/{token}/photo/42");
        assertThat(LogValues.redactSharePath("/s/abc123XYZ_-"))
                .isEqualTo("/s/{token}");
        assertThat(LogValues.redactSharePath("/api/positions"))
                .isEqualTo("/api/positions");
        assertThat(LogValues.redactSharePath(null)).isEmpty();
    }
}
