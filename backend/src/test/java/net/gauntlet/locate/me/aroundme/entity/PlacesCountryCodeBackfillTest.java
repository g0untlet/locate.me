//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.aroundme.entity;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.HashMap;
import java.util.Map;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;

/**
 * Applies the real Flyway chain to a scratch H2 database, stops at V8 (the
 * country_code column, still empty), seeds pre-backfill cache rows and then
 * lets V9 run. This proves the backfill against the actual {@code places}
 * schema, that codes captured later are never overwritten and that malformed,
 * missing or truncated payloads are skipped instead of failing the migration.
 */
class PlacesCountryCodeBackfillTest {

    private static final String URL = "jdbc:h2:mem:places_v9_backfill_" + System.nanoTime() + ";DB_CLOSE_DELAY=-1";

    @Test
    void backfillsCountryCodesFromRawJsonOnlyWhereMissing() throws Exception {
        Flyway.configure().dataSource(URL, "sa", "").target("8").load().migrate();

        seed("upper", null, "{\"properties\":{\"country_code\":\"DE\"}}");
        seed("lower", null, "{\"properties\":{\"country_code\":\"fr\"}}");
        seed("spaced", null, "{ \"properties\" : { \"country_code\" : \"IT\" } }");
        seed("invalid", null, "{\"properties\":{\"country_code\":\"deu\"}}");
        seed("empty", null, "{\"properties\":{\"country_code\":\"\"}}");
        seed("null", null, "{\"properties\":{\"country_code\":null}}");
        seed("nojson", null, "random text without the key");
        seed("raw-null", null, null);
        seed("coded", "us", "{\"properties\":{\"country_code\":\"de\"}}");
        seed("blank", "", "{\"properties\":{\"country_code\":\"es\"}}");
        seed("truncated", null, "{\"properties\":{\"country_code\":\"it");

        Flyway.configure().dataSource(URL, "sa", "").load().migrate();

        Map<String, String> codes = countryCodes();
        assertThat(codes).containsEntry("upper", "de")
                .containsEntry("lower", "fr")
                .containsEntry("spaced", "it")
                .containsEntry("blank", "es")
                .containsEntry("coded", "us")
                .containsEntry("invalid", null)
                .containsEntry("empty", null)
                .containsEntry("null", null)
                .containsEntry("nojson", null)
                .containsEntry("raw-null", null)
                .containsEntry("truncated", null);
    }

    private void seed(String placeId, String countryCode, String rawJson) throws Exception {
        try (Connection connection = DriverManager.getConnection(URL, "sa", "");
             PreparedStatement statement = connection.prepareStatement(
                     "INSERT INTO places (place_id, cached_at, geohash, latitude, longitude, "
                             + "fetch_lat, fetch_lon, name, country_code, raw_json) "
                             + "VALUES (?, CURRENT_TIMESTAMP, 'u281z7j9p', 0, 0, 0, 0, ?, ?, ?)")) {
            statement.setString(1, placeId);
            statement.setString(2, "Place " + placeId);
            statement.setString(3, countryCode);
            statement.setString(4, rawJson);
            statement.executeUpdate();
        }
    }

    private Map<String, String> countryCodes() throws Exception {
        Map<String, String> codes = new HashMap<>();
        try (Connection connection = DriverManager.getConnection(URL, "sa", "");
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT place_id, country_code FROM places ORDER BY place_id");
             ResultSet result = statement.executeQuery()) {
            while (result.next()) {
                codes.put(result.getString(1), result.getString(2));
            }
        }
        return codes;
    }
}
