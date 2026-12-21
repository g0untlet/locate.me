//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.collections.boundary;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;

import java.time.Instant;
import java.util.Map;
import jakarta.json.Json;
import jakarta.json.JsonObjectBuilder;
import org.junit.jupiter.api.Test;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.restassured.http.ContentType;
import net.gauntlet.locate.me.collections.entity.Collection;
import net.gauntlet.locate.me.collections.entity.CollectionEntry;
import net.gauntlet.locate.me.sharing.entity.ShareLink;
import net.gauntlet.locate.me.users.boundary.AuthTestBase;

/**
 * With collections.enabled=false the collections feature is gone from both the
 * API and public collection share pages/photos, and /system/info reports the
 * flag as off; place shares stay unaffected.
 */
@QuarkusTest
@TestProfile(CollectionsDisabledIT.CollectionsDisabledProfile.class)
class CollectionsDisabledIT extends AuthTestBase {

    public static class CollectionsDisabledProfile implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of("collections.enabled", "false");
        }
    }

    @Test
    void collectionsApiAndSharesAreHiddenWhilePlaceSharesStillWork() {
        String token = register("tusrcoloff", PASSWORD, "coloff@example.test");

        given().when().get("/api/system/info")
                .then().statusCode(200)
                .body("features.collections", is(false))
                .body("features.worldMap", is(true));

        given().auth().oauth2(token)
                .when().get("/api/collections")
                .then().statusCode(404);
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"name\":\"Hidden\"}")
                .post("/api/collections")
                .then().statusCode(404);
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"kind\":\"collection\",\"sourceId\":1}")
                .post("/api/shares")
                .then().statusCode(404);

        String placeToken = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("""
                        {"kind":"place","payload":{"title":"Still shared","subtitle":"","lat":48.1,"lon":11.5}}
                        """)
                .post("/api/shares")
                .then().statusCode(201)
                .extract().path("token");
        given().get("/api/s/" + placeToken)
                .then().statusCode(200)
                .contentType(containsString("text/html"));
    }

    @Test
    void existingPublicCollectionLinksStopRendering() {
        String token = register("tusrcoloff2", PASSWORD, "coloff2@example.test");
        JsonObjectBuilder body = Json.createObjectBuilder()
                .add("latitude", 48.13724)
                .add("longitude", 11.57549)
                .add("timestamp", "2026-12-14T09:32:00Z")
                .add("displayName", "Hidden stop");
        long positionId = ((Number) given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(body.build().toString())
                .post("/api/positions")
                .then().statusCode(201)
                .extract().path("id")).longValue();
        String shareToken = "AAAAAAAAAAAAAAAAAAAAAA";

        QuarkusTransaction.requiringNew().run(() -> {
            Collection collection = new Collection()
                    .userId("tusrcoloff2")
                    .name("Hidden trip")
                    .createdAt(Instant.now());
            this.em.persist(collection);
            this.em.flush();
            this.em.persist(new CollectionEntry()
                    .collectionId(collection.id())
                    .positionId(positionId)
                    .addedAt(Instant.now()));
            this.em.persist(new ShareLink()
                    .token(shareToken)
                    .userId("tusrcoloff2")
                    .kind("collection")
                    .payload("{\"live\":true}")
                    .sourceId(collection.id())
                    .createdAt(Instant.now()));
            this.em.flush();
        });

        given().get("/api/s/" + shareToken).then().statusCode(404);
        given().get("/api/s/" + shareToken + "/photo/" + positionId).then().statusCode(404);
    }
}
