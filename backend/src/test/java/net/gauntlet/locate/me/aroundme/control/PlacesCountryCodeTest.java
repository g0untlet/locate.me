//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.aroundme.control;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/**
 * Normalises the Geoapify country code before it reaches the cache column
 * (VARCHAR(2)). A malformed value must never fail the insert.
 */
class PlacesCountryCodeTest {

    @Test
    void keepsTwoLetterCodesLowercase() {
        assertThat(Places.countryCode("de")).isEqualTo("de");
        assertThat(Places.countryCode("FR")).isEqualTo("fr");
    }

    @Test
    void treatsMalformedOrMissingCodesAsAbsent() {
        assertThat(Places.countryCode(null)).isNull();
        assertThat(Places.countryCode("")).isNull();
        assertThat(Places.countryCode("Germany")).isNull();
        assertThat(Places.countryCode("d")).isNull();
        assertThat(Places.countryCode("de ")).isNull();
    }
}
