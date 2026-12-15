//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.locator.entity;

import java.time.Instant;
import java.time.LocalDateTime;
import jakarta.json.Json;
import jakarta.json.JsonObject;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class PositionTest {

    @Test
    void serializeToJSON() {
        Instant now = Instant.now();
        Position position = new Position()
                .id(1L)
                .userId("user123")
                .latitude(48.1351)
                .longitude(11.5820)
                .accuracy(10.5)
                .displayName("Munich Office")
                .temperature(18.5f)
                .uvIndex(6.6f)
                .elevation(520f)
                .weatherCode(WeatherCode.PARTLY_CLOUDY)
                .tag(PositionTag.WORK)
                .comment("Team meeting")
                .phone("+49 89 123456")
                .website("https://example.org")
                .openingHours("Mo-Fr 09:00-18:00")
                .wheelchair("yes")
                .timestamp(now)
                .savedLocalTime(LocalDateTime.of(2026, 12, 14, 19, 32, 0))
                .photoKey("photo-key-1");

        JsonObject json = position.toJSON();

        assertThat(json.getJsonNumber("id").longValue()).isEqualTo(1L);
        assertThat(json.getString("userId")).isEqualTo("user123");
        assertThat(json.getJsonNumber("latitude").doubleValue()).isEqualTo(48.1351);
        assertThat(json.getJsonNumber("longitude").doubleValue()).isEqualTo(11.5820);
        assertThat(json.getJsonNumber("accuracy").doubleValue()).isEqualTo(10.5);
        assertThat(json.getString("displayName")).isEqualTo("Munich Office");
        assertThat((float) json.getJsonNumber("temperature").doubleValue()).isEqualTo(18.5f);
        assertThat((float) json.getJsonNumber("uvIndex").doubleValue()).isEqualTo(6.6f);
        assertThat((float) json.getJsonNumber("elevation").doubleValue()).isEqualTo(520f);
        assertThat(json.getJsonNumber("weatherCode").intValue()).isEqualTo(2);
        assertThat(json.getString("tag")).isEqualTo("WORK");
        assertThat(json.getString("comment")).isEqualTo("Team meeting");
        assertThat(json.getString("phone")).isEqualTo("+49 89 123456");
        assertThat(json.getString("website")).isEqualTo("https://example.org");
        assertThat(json.getString("openingHours")).isEqualTo("Mo-Fr 09:00-18:00");
        assertThat(json.getString("wheelchair")).isEqualTo("yes");
        assertThat(json.getString("timestamp")).isEqualTo(now.toString());
        assertThat(json.getString("savedLocalTime")).isEqualTo("2026-12-14T19:32:00");
        assertThat(json.getString("photoKey")).isEqualTo("photo-key-1");
    }

    @Test
    void photoKeyIsServerManagedAndNeverReadFromClientJson() {
        JsonObject json = Json.createObjectBuilder()
                .add("userId", "user123")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("timestamp", Instant.now().toString())
                .add("photoKey", "forged-key")
                .build();

        Position position = Position.fromJSON(json);

        assertThat(position.photoKey()).isNull();
    }

    @Test
    void deserializeFromJSON() {
        Instant now = Instant.now();
        JsonObject json = Json.createObjectBuilder()
                .add("id", 1L)
                .add("userId", "user123")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("accuracy", 10.5)
                .add("displayName", "Munich Office")
                .add("temperature", 18.5f)
                .add("uvIndex", 6.6f)
                .add("elevation", 520f)
                .add("weatherCode", 2)
                .add("tag", "WORK")
                .add("comment", "Team meeting")
                .add("phone", "+49 89 123456")
                .add("website", "https://example.org")
                .add("openingHours", "Mo-Fr 09:00-18:00")
                .add("wheelchair", "yes")
                .add("timestamp", now.toString())
                .add("savedLocalTime", "2026-12-14T19:32:00")
                .build();

        Position position = Position.fromJSON(json);

        assertThat(position.id()).isEqualTo(1L);
        assertThat(position.userId()).isEqualTo("user123");
        assertThat(position.latitude()).isEqualTo(48.1351);
        assertThat(position.longitude()).isEqualTo(11.5820);
        assertThat(position.accuracy()).isEqualTo(10.5);
        assertThat(position.displayName()).isEqualTo("Munich Office");
        assertThat(position.temperature()).isEqualTo(18.5f);
        assertThat(position.uvIndex()).isEqualTo(6.6f);
        assertThat(position.elevation()).isEqualTo(520f);
        assertThat(position.weatherCode()).isEqualTo(WeatherCode.PARTLY_CLOUDY);
        assertThat(position.tag()).isEqualTo(PositionTag.WORK);
        assertThat(position.comment()).isEqualTo("Team meeting");
        assertThat(position.phone()).isEqualTo("+49 89 123456");
        assertThat(position.website()).isEqualTo("https://example.org");
        assertThat(position.openingHours()).isEqualTo("Mo-Fr 09:00-18:00");
        assertThat(position.wheelchair()).isEqualTo("yes");
        assertThat(position.timestamp()).isEqualTo(now);
        assertThat(position.savedLocalTime()).isEqualTo(LocalDateTime.of(2026, 12, 14, 19, 32, 0));
    }

    @Test
    void omitsAbsentPlaceDetails() {
        Position position = new Position()
                .userId("user123")
                .latitude(48.1351)
                .longitude(11.5820)
                .timestamp(Instant.now());

        JsonObject json = position.toJSON();

        assertThat(json.containsKey("phone")).isFalse();
        assertThat(json.containsKey("website")).isFalse();
        assertThat(json.containsKey("openingHours")).isFalse();
        assertThat(json.containsKey("wheelchair")).isFalse();
        assertThat(json.containsKey("savedLocalTime")).isFalse();
    }
}
