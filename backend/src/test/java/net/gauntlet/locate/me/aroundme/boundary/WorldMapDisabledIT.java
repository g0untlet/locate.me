//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.aroundme.boundary;

import static io.restassured.RestAssured.given;
import static org.hamcrest.CoreMatchers.is;

import java.util.Map;

import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import net.gauntlet.locate.me.users.boundary.AuthTestBase;

/**
 * With world.map.enabled=false the world map is gone from the API as well: the
 * endpoint answers 404 (not just "empty") and the frontend is told to hide the
 * History tab, so disabling the feature never leaves the aggregate readable.
 */
@QuarkusTest
@TestProfile(WorldMapDisabledIT.WorldMapDisabledProfile.class)
class WorldMapDisabledIT extends AuthTestBase {

    public static class WorldMapDisabledProfile implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of("world.map.enabled", "false");
        }
    }

    @Test
    void endpointIsHiddenAndReportedAsOff() {
        String token = register("tusrworldoff", PASSWORD, "worldoff@example.test");

        given().auth().oauth2(token)
                .when().get("/api/places/cities")
                .then().statusCode(404);

        given().when().get("/api/system/info")
                .then().statusCode(200)
                .body("features.worldMap", is(false));
    }
}
