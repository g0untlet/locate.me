//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.locator.boundary;

import static io.restassured.RestAssured.given;
import static org.hamcrest.CoreMatchers.is;
import static org.hamcrest.CoreMatchers.notNullValue;
import static org.hamcrest.CoreMatchers.nullValue;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import java.time.Instant;

import org.eclipse.microprofile.rest.client.inject.RestClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import jakarta.inject.Inject;
import jakarta.json.Json;
import jakarta.json.JsonObject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import net.gauntlet.locate.me.locator.control.GeocodingClient;
import net.gauntlet.locate.me.locator.control.WeatherClient;

@QuarkusTest
public class PositionsResourceIT {

    @Inject
    EntityManager em;

    @InjectMock
    @RestClient
    GeocodingClient geocodingClient;

    @InjectMock
    @RestClient
    WeatherClient weatherClient;

    @BeforeEach
    @Transactional
    public void setup() {
        em.createQuery("DELETE FROM Position").executeUpdate();
        // Provide a default mock for clients to prevent real calls in tests that don't care about the result
        when(geocodingClient.reverse(anyDouble(), anyDouble(), anyString(), anyInt(), anyString()))
            .thenReturn(Json.createObjectBuilder().add("display_name", "Mocked Location").build());
        when(weatherClient.forecast(anyDouble(), anyDouble(), anyString(), anyString(), anyInt(), anyString()))
            .thenReturn(Json.createObjectBuilder().build());
    }


    @Test
    void createAndLifecyclePosition() {
        JsonObject json = Json.createObjectBuilder()
                .add("userId", "validUser")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("accuracy", 5.0)
                .add("displayName", "Test Location")
                .add("timestamp", Instant.now().toString())
                .build();

        // 1. Create Position
        int id = given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=validUser")
                .then()
                .statusCode(201)
                .body("id", notNullValue())
                .body("userId", is("validUser"))
                .body("latitude", is(48.1351f))
                .body("longitude", is(11.5820f))
                .body("accuracy", is(5.0f))
                .body("displayName", is("Test Location"))
                .extract()
                .path("id");

        // 2. Find by User ID
        given()
                .when()
                .get("/api/positions?userId=validUser")
                .then()
                .statusCode(200)
                .body("[0].id", is(id))
                .body("[0].displayName", is("Test Location"));

        // 3. Delete Position
        given()
                .when()
                .delete("/api/positions/" + id + "?userId=validUser")
                .then()
                .statusCode(204);

        // 4. Verify Deleted
        given()
                .when()
                .get("/api/positions?userId=validUser")
                .then()
                .statusCode(200)
                .body("size()", is(0));
    }

    @Test
    void createWithTooLongUserId() {
        String longUserId = "thisUserIdIsLongerThan16Characters";
        JsonObject json = Json.createObjectBuilder()
                .add("userId", longUserId)
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("timestamp", Instant.now().toString())
                .build();

        given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=" + longUserId)
                .then()
                .statusCode(400);
    }

    @Test
    void createWithTooLongDisplayName() {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 256; i++) {
            sb.append("a");
        }
        JsonObject json = Json.createObjectBuilder()
                .add("userId", "validUser")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("displayName", sb.toString())
                .add("timestamp", Instant.now().toString())
                .build();

        given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=validUser")
                .then()
                .statusCode(400);
    }

    @Test
    void createWithoutOptionalAccuracy() {
        JsonObject json = Json.createObjectBuilder()
                .add("userId", "noAccuracyUser")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("timestamp", Instant.now().toString())
                .build();

        int id = given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=noAccuracyUser")
                .then()
                .statusCode(201)
                .body("id", notNullValue())
                .body("accuracy", nullValue())
                .extract()
                .path("id");

        // Cleanup
        given()
                .when()
                .delete("/api/positions/" + id + "?userId=noAccuracyUser")
                .then()
                .statusCode(204);
    }

    @Test
    void createWithTagAndComment() {
        JsonObject json = Json.createObjectBuilder()
                .add("userId", "validUser")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("tag", "WORK")
                .add("comment", "Team meeting")
                .add("timestamp", Instant.now().toString())
                .build();

        int id = given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=validUser")
                .then()
                .statusCode(201)
                .body("id", notNullValue())
                .body("tag", is("WORK"))
                .body("comment", is("Team meeting"))
                .extract()
                .path("id");

        // Round-trip: persisted tag and comment are returned on GET
        given()
                .when()
                .get("/api/positions?userId=validUser")
                .then()
                .statusCode(200)
                .body("[0].id", is(id))
                .body("[0].tag", is("WORK"))
                .body("[0].comment", is("Team meeting"));

        // Cleanup
        given()
                .when()
                .delete("/api/positions/" + id + "?userId=validUser")
                .then()
                .statusCode(204);
    }

    @Test
    void createWithPlaceDetails() {
        JsonObject json = Json.createObjectBuilder()
                .add("userId", "validUser")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("osmName", "Cafe Central, Rosental 1")
                .add("osmCategory", "catering")
                .add("osmType", "catering.cafe")
                .add("phone", "+49 89 123456")
                .add("website", "https://example.org")
                .add("openingHours", "Mo-Fr 09:00-18:00")
                .add("wheelchair", "yes")
                .add("timestamp", Instant.now().toString())
                .build();

        int id = given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=validUser")
                .then()
                .statusCode(201)
                .body("id", notNullValue())
                .body("phone", is("+49 89 123456"))
                .body("website", is("https://example.org"))
                .body("openingHours", is("Mo-Fr 09:00-18:00"))
                .body("wheelchair", is("yes"))
                .extract()
                .path("id");

        // Round-trip: the snapshot survives persistence and both GET variants
        given()
                .when()
                .get("/api/positions?userId=validUser")
                .then()
                .statusCode(200)
                .body("[0].id", is(id))
                .body("[0].phone", is("+49 89 123456"))
                .body("[0].website", is("https://example.org"))
                .body("[0].openingHours", is("Mo-Fr 09:00-18:00"))
                .body("[0].wheelchair", is("yes"));

        given()
                .when()
                .get("/api/positions?userId=validUser&lat=48.14&lon=11.58")
                .then()
                .statusCode(200)
                .body("[0].phone", is("+49 89 123456"))
                .body("[0].openingHours", is("Mo-Fr 09:00-18:00"));

        // Cleanup
        given()
                .when()
                .delete("/api/positions/" + id + "?userId=validUser")
                .then()
                .statusCode(204);
    }

    @Test
    void createWithoutPlaceDetailsOmitsThem() {
        JsonObject json = Json.createObjectBuilder()
                .add("userId", "validUser")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("timestamp", Instant.now().toString())
                .build();

        int id = given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=validUser")
                .then()
                .statusCode(201)
                .body("phone", nullValue())
                .body("website", nullValue())
                .body("openingHours", nullValue())
                .body("wheelchair", nullValue())
                .extract()
                .path("id");

        // Cleanup
        given()
                .when()
                .delete("/api/positions/" + id + "?userId=validUser")
                .then()
                .statusCode(204);
    }

    @Test
    void createWithInvalidTag() {
        JsonObject json = Json.createObjectBuilder()
                .add("userId", "validUser")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("tag", "NOPE")
                .add("timestamp", Instant.now().toString())
                .build();

        given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=validUser")
                .then()
                .statusCode(400);
    }

    @Test
    void createPersistsClientProvidedEnrichmentWithoutServerResolution() {
        // If the backend still resolved enrichment on save, it would overwrite these client values
        when(weatherClient.forecast(anyDouble(), anyDouble(), anyString(), anyString(), anyInt(), anyString()))
                .thenReturn(Json.createObjectBuilder()
                        .add("elevation", 999)
                        .add("current", Json.createObjectBuilder()
                                .add("temperature_2m", 99.9)
                                .add("weather_code", 95)
                                .add("uv_index", 9.9)
                                .build())
                        .build());
        when(geocodingClient.reverse(anyDouble(), anyDouble(), anyString(), anyInt(), anyString()))
                .thenReturn(Json.createObjectBuilder().add("display_name", "Server-Resolved Location").build());

        JsonObject json = Json.createObjectBuilder()
                .add("userId", "validUser")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("accuracy", 10.0)
                .add("displayName", "Munich Office")
                .add("osmCategory", "historic")
                .add("osmType", "memorial")
                .add("osmName", "Marienplatz")
                .add("addressType", "historic")
                .add("road", "Marienplatz")
                .add("city", "Munich")
                .add("country", "Germany")
                .add("temperature", 18.5f)
                .add("uvIndex", 6.6f)
                .add("elevation", 520f)
                .add("weatherCode", 2)
                .add("timestamp", Instant.now().toString())
                .build();

        int id = given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=validUser")
                .then()
                .statusCode(201)
                .body("id", notNullValue())
                .body("displayName", is("Munich Office"))
                .body("temperature", is(18.5f))
                .body("uvIndex", is(6.6f))
                .body("elevation", is(520f))
                .body("weatherCode", is(2))
                .body("road", is("Marienplatz"))
                .extract()
                .path("id");

        // Cleanup
        given()
                .when()
                .delete("/api/positions/" + id + "?userId=validUser")
                .then()
                .statusCode(204);
    }

    @Test
    void createWithoutEnrichmentDataPersistsNullEnrichmentFields() {
        JsonObject json = Json.createObjectBuilder()
                .add("userId", "geoFailUser")
                .add("latitude", 52.5200)
                .add("longitude", 13.4050)
                .add("timestamp", Instant.now().toString())
                .build();

        int id = given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=geoFailUser")
                .then()
                .statusCode(201)
                .body("id", notNullValue())
                .body("displayName", nullValue())
                .extract()
                .path("id");

        // Cleanup
        given()
                .when()
                .delete("/api/positions/" + id + "?userId=geoFailUser")
                .then()
                .statusCode(204);
    }

    @Test
    void fetchCurrentPositionEnrichesAndDoesNotPersist() {
        when(geocodingClient.reverse(48.1351, 11.5820, "jsonv2", 18, "address"))
                .thenReturn(Json.createObjectBuilder().add("display_name", "Mocked OSM Munich").build());
        when(weatherClient.forecast(anyDouble(), anyDouble(), anyString(), anyString(), anyInt(), anyString()))
                .thenReturn(Json.createObjectBuilder()
                        .add("elevation", 520)
                        .add("current", Json.createObjectBuilder()
                                .add("time", "2026-09-18T09:45")
                                .add("temperature_2m", 32.3)
                                .add("weather_code", 2)
                                .add("uv_index", 6.6)
                                .add("is_day", 0)
                                .build())
                        .add("hourly", Json.createObjectBuilder()
                                .add("time", Json.createArrayBuilder()
                                        .add("2026-09-18T09:00")
                                        .add("2026-09-18T10:00")
                                        .add("2026-09-18T11:00")
                                        .add("2026-09-18T12:00")
                                        .add("2026-09-18T13:00"))
                                .add("temperature_2m", Json.createArrayBuilder()
                                        .add(17.0)
                                        .add(18.0)
                                        .add(19.1)
                                        .add(20.2)
                                        .add(21.0))
                                .add("weather_code", Json.createArrayBuilder()
                                        .add(3)
                                        .add(3)
                                        .add(3)
                                        .add(3)
                                        .add(3))
                                .add("uv_index", Json.createArrayBuilder()
                                        .add(2.95)
                                        .add(3.6)
                                        .add(3.75)
                                        .add(4.0)
                                        .add(4.2))
                                .add("precipitation_probability", Json.createArrayBuilder()
                                        .add(0)
                                        .add(5)
                                        .add(10)
                                        .add(15)
                                        .add(20))
                                .add("is_day", Json.createArrayBuilder()
                                        .add(0)
                                        .add(0)
                                        .add(1)
                                        .add(1)
                                        .add(1))
                                .build())
                        .build());

        given()
                .when()
                .get("/api/positions/current?userId=geoUser&lat=48.1351&lon=11.5820")
                .then()
                .statusCode(200)
                .body("displayName", is("Mocked OSM Munich"))
                .body("temperature", is(32.3f))
                .body("uvIndex", is(6.6f))
                .body("elevation", is(520f))
                .body("weatherCode", is(2))
                .body("isDay", is(false))
                .body("forecast.size()", is(4))
                .body("forecast[0].time", is("2026-09-18T10:00"))
                .body("forecast[0].temperature", is(18.0f))
                .body("forecast[0].weatherCode", is(3))
                .body("forecast[0].uvIndex", is(3.6f))
                .body("forecast[0].precipitationProbability", is(5))
                .body("forecast[0].isDay", is(false))
                .body("forecast[1].isDay", is(true))
                .body("forecast[3].time", is("2026-09-18T13:00"))
                .body("forecast[3].precipitationProbability", is(20));

        // Preview must not be persisted
        given()
                .when()
                .get("/api/positions?userId=geoUser")
                .then()
                .statusCode(200)
                .body("size()", is(0));
    }

    @Test
    void fetchCurrentPositionWithoutHourlyReturnsEmptyForecast() {
        when(weatherClient.forecast(anyDouble(), anyDouble(), anyString(), anyString(), anyInt(), anyString()))
                .thenReturn(Json.createObjectBuilder()
                        .add("elevation", 520)
                        .add("current", Json.createObjectBuilder()
                                .add("temperature_2m", 32.3)
                                .add("weather_code", 2)
                                .add("uv_index", 6.6)
                                .build())
                        .build());

        given()
                .when()
                .get("/api/positions/current?userId=geoUser&lat=48.1351&lon=11.5820")
                .then()
                .statusCode(200)
                .body("forecast.size()", is(0));
    }

    @Test
    void createWithUnauthorizedUserId() {
        JsonObject json = Json.createObjectBuilder()
                .add("userId", "unauth")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("timestamp", Instant.now().toString())
                .build();

        given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=unauth")
                .then()
                .statusCode(401);
    }

    @Test
    void createWithNonAlphanumericUserId() {
        JsonObject json = Json.createObjectBuilder()
                .add("userId", "user-123")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("timestamp", Instant.now().toString())
                .build();

        given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=user-123")
                .then()
                .statusCode(400);
    }

    @Test
    void getPositionsWithoutUserId() {
        given()
                .when()
                .get("/api/positions")
                .then()
                .statusCode(400);
    }

    @Test
    void getPositionsWithDistanceCalculation() {
        JsonObject json = Json.createObjectBuilder()
                .add("userId", "validUser")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("timestamp", Instant.now().toString())
                .build();

        // 1. Create a position at Munich
        int id = given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=validUser")
                .then()
                .statusCode(201)
                .extract()
                .path("id");

        // 2. Fetch passing coordinates (at Munich, expect ~0 km distance)
        given()
                .when()
                .get("/api/positions?userId=validUser&lat=48.1351&lon=11.5820")
                .then()
                .statusCode(200)
                .body("[0].id", is(id))
                .body("[0].distance", notNullValue())
                .body("[0].distance", is(0.0f))
                .body("[0].walkingTimeMinutes", notNullValue())
                .body("[0].bikingTimeMinutes", notNullValue())
                .body("[0].drivingTimeMinutes", notNullValue());

        // 3. Fetch passing coordinates far away (Berlin: 52.5200, 13.4050, expect ~500+ km distance)
        given()
                .when()
                .get("/api/positions?userId=validUser&lat=52.5200&lon=13.4050")
                .then()
                .statusCode(200)
                .body("[0].id", is(id))
                .body("[0].distance", notNullValue())
                .body("[0].walkingTimeMinutes", notNullValue())
                .body("[0].bikingTimeMinutes", notNullValue())
                .body("[0].drivingTimeMinutes", notNullValue());

        // 4. Fetch without distance parameters, expect NO distance field in response
        given()
                .when()
                .get("/api/positions?userId=validUser")
                .then()
                .statusCode(200)
                .body("[0].id", is(id))
                .body("[0].distance", nullValue())
                .body("[0].walkingTimeMinutes", nullValue())
                .body("[0].bikingTimeMinutes", nullValue())
                .body("[0].drivingTimeMinutes", nullValue());

        // Cleanup
        given()
                .when()
                .delete("/api/positions/" + id + "?userId=validUser")
                .then()
                .statusCode(204);
    }

    @Test
    void statsWithValidAdminKeyReturnsPerUserCounts() {
        createPosition("validUser", 48.1351, 11.5820);
        createPosition("validUser", 52.5200, 13.4050);
        createPosition("noAccuracyUser", 48.1351, 11.5820);

        given()
                .when()
                .get("/api/positions/stats?adminKey=test-admin-key")
                .then()
                .statusCode(200)
                .body("total", is(3))
                .body("perUser.size()", is(2))
                .body("perUser[0].userId", is("noAccuracyUser"))
                .body("perUser[0].locations", is(1))
                .body("perUser[1].userId", is("validUser"))
                .body("perUser[1].locations", is(2));
    }

    @Test
    void statsWithValidAdminKeyOnEmptyDatabaseReturnsZeroTotal() {
        given()
                .when()
                .get("/api/positions/stats?adminKey=test-admin-key")
                .then()
                .statusCode(200)
                .body("total", is(0))
                .body("perUser.size()", is(0));
    }

    @Test
    void statsWithoutAdminKeyReturns401() {
        given()
                .when()
                .get("/api/positions/stats")
                .then()
                .statusCode(401);
    }

    @Test
    void statsWithWrongAdminKeyReturns401() {
        given()
                .when()
                .get("/api/positions/stats?adminKey=wrong-key")
                .then()
                .statusCode(401);
    }

    private void createPosition(String userId, double lat, double lon) {
        JsonObject json = Json.createObjectBuilder()
                .add("userId", userId)
                .add("latitude", lat)
                .add("longitude", lon)
                .add("timestamp", Instant.now().toString())
                .build();
        given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=" + userId)
                .then()
                .statusCode(201);
    }

    @Test
    void storesSavedLocalTimeAndDropsImplausibleValues() {
        Instant now = Instant.parse("2026-12-14T18:00:00Z");
        String local = "2026-12-14T19:00:00";

        JsonObject json = Json.createObjectBuilder()
                .add("userId", "validUser")
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("timestamp", now.toString())
                .add("savedLocalTime", local)
                .build();
        given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=validUser")
                .then()
                .statusCode(201)
                .body("savedLocalTime", is(local));

        given()
                .when()
                .get("/api/positions?userId=validUser")
                .then()
                .statusCode(200)
                .body("[0].savedLocalTime", is(local));

        JsonObject implausible = Json.createObjectBuilder()
                .add("userId", "validUser")
                .add("latitude", 48.1)
                .add("longitude", 11.5)
                .add("timestamp", now.toString())
                .add("savedLocalTime", "2026-12-16T18:00:00")
                .build();
        given()
                .contentType(ContentType.JSON)
                .body(implausible.toString())
                .when()
                .post("/api/positions?userId=validUser")
                .then()
                .statusCode(201)
                .body("savedLocalTime", nullValue());

        JsonObject withoutLocal = Json.createObjectBuilder()
                .add("userId", "validUser")
                .add("latitude", 48.2)
                .add("longitude", 11.6)
                .add("timestamp", now.toString())
                .build();
        given()
                .contentType(ContentType.JSON)
                .body(withoutLocal.toString())
                .when()
                .post("/api/positions?userId=validUser")
                .then()
                .statusCode(201)
                .body("savedLocalTime", nullValue());
    }

    @Test
    void checkHealthEndpoint() {
        given()
                .when()
                .get("/q/health/ready")
                .then()
                .statusCode(200)
                .body("status", is("UP"))
                .body("checks.find { it.name == 'Database Connection Readiness Check' }.status", is("UP"));
    }
}
