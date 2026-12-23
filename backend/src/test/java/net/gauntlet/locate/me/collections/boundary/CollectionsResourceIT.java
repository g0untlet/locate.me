//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.collections.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;

import java.util.List;
import org.junit.jupiter.api.Test;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import io.restassured.path.json.JsonPath;
import net.gauntlet.locate.me.users.boundary.AuthTestBase;

/**
 * Integration coverage for the owner-only collections API: CRUD, ownership
 * isolation, idempotent bulk add, timeline ordering and the cascade rules that
 * keep positions independent of collections.
 */
@QuarkusTest
class CollectionsResourceIT extends AuthTestBase {

    long createPosition(String bearer, String timestamp, String displayName) {
        return ((Number) given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("""
                        {"latitude":48.13724,"longitude":11.57549,"timestamp":"%s",
                         "displayName":"%s","city":"München","country":"Germany"}
                        """.formatted(timestamp, displayName))
                .post("/api/positions")
                .then().statusCode(201)
                .extract().path("id")).longValue();
    }

    long createCollection(String bearer, String name) {
        return ((Number) given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"name\":\"" + name + "\"}")
                .post("/api/collections")
                .then().statusCode(201)
                .extract().path("id")).longValue();
    }

    @Test
    void collectionCrudKeepsNameCountsAndPositions() {
        String bearer = register("tusrcol1", PASSWORD, "tusrcol1@example.test");
        long first = createPosition(bearer, "2026-12-10T09:00:00Z", "First stop");
        long second = createPosition(bearer, "2026-12-11T18:30:00Z", "Second stop");

        long id = ((Number) given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"name\":\"  Hawaii  \"}")
                .post("/api/collections")
                .then().statusCode(201)
                .body("name", is("Hawaii"))
                .body("stopCount", is(0))
                .body("cityCount", is(0))
                .body("positionIds", empty())
                .body("photoPositionIds", empty())
                .body("startedAt", nullValue())
                .extract().path("id")).longValue();

        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"positionIds\":[" + second + "," + first + "]}")
                .post("/api/collections/" + id + "/positions")
                .then().statusCode(200).body("added", is(2));

        given().auth().oauth2(bearer)
                .get("/api/collections")
                .then().statusCode(200)
                .body("$", hasSize(1))
                .body("[0].id", is((int) id))
                .body("[0].name", is("Hawaii"))
                .body("[0].stopCount", is(2))
                .body("[0].cityCount", is(1))
                .body("[0].positionIds", contains((int) first, (int) second))
                .body("[0].startedAt", is("2026-12-10T09:00:00Z"))
                .body("[0].endedAt", is("2026-12-11T18:30:00Z"));

        JsonPath detail = given().auth().oauth2(bearer)
                .get("/api/collections/" + id)
                .then().statusCode(200)
                .body("name", is("Hawaii"))
                .body("positions", hasSize(2))
                .body("positions[0].id", is((int) first))
                .body("positions[1].id", is((int) second))
                .body("positions[0].displayName", is("First stop"))
                .extract().jsonPath();
        assertThat(detail.getList("positions.id", Long.class)).containsExactly(first, second);

        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"name\":\"  Road trip  \"}")
                .put("/api/collections/" + id)
                .then().statusCode(200)
                .body("name", is("Road trip"))
                .body("stopCount", is(2));

        given().auth().oauth2(bearer).delete("/api/collections/" + id)
                .then().statusCode(204);
        given().auth().oauth2(bearer).get("/api/collections/" + id)
                .then().statusCode(404);

        // Deleting a collection never deletes the positions it grouped.
        given().auth().oauth2(bearer).get("/api/positions")
                .then().statusCode(200).body("$", hasSize(2));
    }

    @Test
    void foreignCollectionsAndPositionsAreInvisible() {
        String owner = register("tusrcol2", PASSWORD, "tusrcol2@example.test");
        String other = register("tusrcol3", PASSWORD, "tusrcol3@example.test");
        long id = createCollection(owner, "Private trip");
        long positionId = createPosition(owner, "2026-12-10T09:00:00Z", "Owner stop");

        given().auth().oauth2(other).get("/api/collections")
                .then().statusCode(200).body("$", empty());
        given().auth().oauth2(other).get("/api/collections/" + id)
                .then().statusCode(404);
        given().auth().oauth2(other).contentType(ContentType.JSON)
                .body("{\"name\":\"Hijacked\"}")
                .put("/api/collections/" + id)
                .then().statusCode(404);
        given().auth().oauth2(other).contentType(ContentType.JSON)
                .body("{\"positionIds\":[" + positionId + "]}")
                .post("/api/collections/" + id + "/positions")
                .then().statusCode(404);
        given().auth().oauth2(other).delete("/api/collections/" + id + "/positions/" + positionId)
                .then().statusCode(404);
        given().auth().oauth2(other).delete("/api/collections/" + id)
                .then().statusCode(404);

        long otherCollection = createCollection(other, "Other trip");
        given().auth().oauth2(other).contentType(ContentType.JSON)
                .body("{\"positionIds\":[" + positionId + "]}")
                .post("/api/collections/" + otherCollection + "/positions")
                .then().statusCode(400);
        given().auth().oauth2(other).contentType(ContentType.JSON)
                .body("{\"positionIds\":[999999]}")
                .post("/api/collections/" + otherCollection + "/positions")
                .then().statusCode(400);

        given().auth().oauth2(owner).get("/api/collections/" + id)
                .then().statusCode(200).body("positions", empty());
    }

    @Test
    void invalidNamesAndBodiesAreRejected() {
        String bearer = register("tusrcol4", PASSWORD, "tusrcol4@example.test");

        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"name\":\"   \"}")
                .post("/api/collections")
                .then().statusCode(400);
        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"name\":\"" + "x".repeat(101) + "\"}")
                .post("/api/collections")
                .then().statusCode(400);
        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{}")
                .post("/api/collections")
                .then().statusCode(400);

        long id = createCollection(bearer, "Trip");
        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"positionIds\":[]}")
                .post("/api/collections/" + id + "/positions")
                .then().statusCode(400);
        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"positionIds\":[\"abc\"]}")
                .post("/api/collections/" + id + "/positions")
                .then().statusCode(400);
        given().auth().oauth2(bearer).get("/api/collections/999999")
                .then().statusCode(404);
    }

    @Test
    void bulkAddIsIdempotentAndRemoveKeepsThePosition() {
        String bearer = register("tusrcol5", PASSWORD, "tusrcol5@example.test");
        long positionId = createPosition(bearer, "2026-12-10T09:00:00Z", "Stop");
        long id = createCollection(bearer, "Trip");

        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"positionIds\":[" + positionId + "," + positionId + "]}")
                .post("/api/collections/" + id + "/positions")
                .then().statusCode(200).body("added", is(1));
        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"positionIds\":[" + positionId + "]}")
                .post("/api/collections/" + id + "/positions")
                .then().statusCode(200).body("added", is(0));

        given().auth().oauth2(bearer)
                .delete("/api/collections/" + id + "/positions/" + positionId)
                .then().statusCode(204);
        given().auth().oauth2(bearer)
                .delete("/api/collections/" + id + "/positions/" + positionId)
                .then().statusCode(204);

        given().auth().oauth2(bearer).get("/api/collections/" + id)
                .then().statusCode(200).body("positions", empty());
        given().auth().oauth2(bearer).get("/api/positions")
                .then().statusCode(200).body("$", hasSize(1));
    }

    @Test
    void deletingAPositionDropsItsMembershipsOnly() {
        String bearer = register("tusrcol6", PASSWORD, "tusrcol6@example.test");
        long kept = createPosition(bearer, "2026-12-10T09:00:00Z", "Kept");
        long removed = createPosition(bearer, "2026-12-11T09:00:00Z", "Removed");
        long trip = createCollection(bearer, "Trip");
        long spots = createCollection(bearer, "Spots");

        for (long collectionId : List.of(trip, spots)) {
            given().auth().oauth2(bearer).contentType(ContentType.JSON)
                    .body("{\"positionIds\":[" + kept + "," + removed + "]}")
                    .post("/api/collections/" + collectionId + "/positions")
                    .then().statusCode(200).body("added", is(2));
        }

        given().auth().oauth2(bearer).delete("/api/positions/" + removed)
                .then().statusCode(204);

        given().auth().oauth2(bearer).get("/api/collections/" + trip)
                .then().statusCode(200)
                .body("positions", hasSize(1))
                .body("positions[0].id", is((int) kept));
        given().auth().oauth2(bearer).get("/api/collections/" + spots)
                .then().statusCode(200)
                .body("positions", hasSize(1));
        given().auth().oauth2(bearer).get("/api/collections")
                .then().statusCode(200)
                .body("$", hasSize(2))
                .body("[0].stopCount", is(1))
                .body("[1].stopCount", is(1));
    }

    @Test
    void deletingOneCollectionKeepsThePositionInOtherCollections() {
        String bearer = register("tusrcol7", PASSWORD, "tusrcol7@example.test");
        long positionId = createPosition(bearer, "2026-12-10T09:00:00Z", "Shared stop");
        long first = createCollection(bearer, "First");
        long second = createCollection(bearer, "Second");

        for (long collectionId : List.of(first, second)) {
            given().auth().oauth2(bearer).contentType(ContentType.JSON)
                    .body("{\"positionIds\":[" + positionId + "]}")
                    .post("/api/collections/" + collectionId + "/positions")
                    .then().statusCode(200).body("added", is(1));
        }

        given().auth().oauth2(bearer).delete("/api/collections/" + first)
                .then().statusCode(204);

        given().auth().oauth2(bearer).get("/api/collections/" + second)
                .then().statusCode(200)
                .body("positions", hasSize(1))
                .body("positions[0].id", is((int) positionId));
        given().auth().oauth2(bearer).get("/api/positions")
                .then().statusCode(200).body("$", hasSize(1));
    }
}
