//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.aroundme.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import jakarta.transaction.Transactional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import net.gauntlet.locate.me.aroundme.entity.Place;
import net.gauntlet.locate.me.users.boundary.AuthTestBase;

/**
 * The anonymous world map aggregates the places cache into rounded city pins.
 * It is readable only with a login token: the shared demo identity and
 * unmigrated legacy ids carry no token and get a 401, exactly like the
 * self-service endpoints.
 */
@QuarkusTest
class WorldCitiesIT extends AuthTestBase {

    @BeforeEach
    @Transactional
    void clearPlaces() {
        this.em.createQuery("DELETE FROM Place").executeUpdate();
    }

    @Test
    void listsOneRoundedPinPerCityAndMergesLocalizedCountryNames() {
        // Same city and country code, but cached once in English and once in
        // German: the code-based grouping must produce a single Munich pin.
        cachePlace("muc-1", "Munich", "Germany", "de", 48.1, 11.5);
        cachePlace("muc-2", "Munich", "Deutschland", "de", 48.2, 11.6);
        cachePlace("ber-1", "Berlin", "Germany", "de", 52.5, 13.4);
        cachePlace("legacy-1", "Reykjavík", "Iceland", null, 64.1, -21.9);
        cachePlace("nowhere-1", "Nowhere", null, null, 10.0, 20.0);
        cachePlace("nocity-1", null, "Germany", "de", 48.15, 11.55);

        String token = register("tusrworld", PASSWORD, "world@example.test");

        List<Map<String, Object>> cities = given().auth().oauth2(token)
                .when().get("/api/places/cities")
                .then().statusCode(200)
                .extract().jsonPath().getList("");

        assertThat(cities).hasSize(4);
        assertThat(cities.get(0)).containsEntry("city", "Berlin")
                .containsEntry("country", "Germany")
                .containsEntry("countryCode", "de");
        // The two Munich rows have different fetch origins: the pin is their
        // mean, rounded to two decimals. It is the fetch origin (48.15/11.55),
        // not the POI position 0/0 written by cachePlace().
        assertThat(cities.get(1)).containsEntry("city", "Munich")
                .containsEntry("countryCode", "de");
        assertThat(number(cities.get(1), "latitude")).isCloseTo(48.15, within(0.0001));
        assertThat(number(cities.get(1), "longitude")).isCloseTo(11.55, within(0.0001));
        // A city without any country data is kept and both keys are omitted.
        assertThat(cities.get(2)).containsEntry("city", "Nowhere")
                .doesNotContainKey("country")
                .doesNotContainKey("countryCode");
        // A legacy row without a code keeps the cached country label; the
        // countryCode key is omitted instead of serialized as null.
        assertThat(cities.get(3)).containsEntry("city", "Reykjavík")
                .containsEntry("country", "Iceland")
                .doesNotContainKey("countryCode");
    }

    @Test
    void requiresALoginToken() {
        cachePlace("muc-1", "Munich", "Germany", "de", 48.1, 11.5);

        given().when().get("/api/places/cities").then().statusCode(401);
        given().auth().oauth2("not-a-token").when().get("/api/places/cities").then().statusCode(401);
        given().queryParam("userId", "user123").when().get("/api/places/cities").then().statusCode(401);
        given().queryParam("userId", "validUser").when().get("/api/places/cities").then().statusCode(401);
    }

    private void cachePlace(String placeId, String city, String country, String countryCode,
                            double fetchLat, double fetchLon) {
        Place place = new Place()
                .placeId(placeId)
                .cachedAt(Instant.now())
                .geohash("u281z7j9p")
                .latitude(0.0)
                .longitude(0.0)
                .fetchLat(fetchLat)
                .fetchLon(fetchLon)
                .name("Place " + placeId)
                .city(city)
                .country(country)
                .countryCode(countryCode);
        QuarkusTransaction.requiringNew().run(() -> this.em.persist(place));
    }

    private static double number(Map<String, Object> city, String key) {
        return ((Number) city.get(key)).doubleValue();
    }
}
