//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.notNullValue;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import javax.imageio.ImageIO;
import jakarta.json.Json;
import jakarta.json.JsonObjectBuilder;
import org.junit.jupiter.api.Test;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import net.gauntlet.locate.me.users.boundary.AuthTestBase;

/**
 * Integration coverage for public collection share links: server-built
 * snapshots, frozen rendering, ownership checks, XSS escaping, token-scoped
 * photo access and revocation/re-sharing. Existing place shares stay untouched
 * and are regression-tested in {@link SharesResourceIT}.
 */
@QuarkusTest
class ShareCollectionsIT extends AuthTestBase {

    long createPosition(String bearer, String timestamp, String displayName,
            double latitude, double longitude, String comment, String tag) {
        return createPosition(bearer, timestamp, displayName, latitude, longitude,
                comment, tag, null, null, null);
    }

    long createPosition(String bearer, String timestamp, String displayName,
            double latitude, double longitude, String comment, String tag,
            String city, String country, Double elevation) {
        JsonObjectBuilder body = Json.createObjectBuilder()
                .add("latitude", latitude)
                .add("longitude", longitude)
                .add("timestamp", timestamp)
                .add("displayName", displayName);
        if (comment != null) {
            body.add("comment", comment);
        }
        if (tag != null) {
            body.add("tag", tag);
        }
        if (city != null) {
            body.add("city", city);
        }
        if (country != null) {
            body.add("country", country);
        }
        if (elevation != null) {
            body.add("elevation", elevation);
        }
        return ((Number) given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body(body.build().toString())
                .post("/api/positions")
                .then().statusCode(201)
                .extract().path("id")).longValue();
    }

    long createPosition(String bearer, String timestamp, String displayName) {
        return createPosition(bearer, timestamp, displayName, 48.13724, 11.57549, null, null);
    }

    long createCollection(String bearer, String name) {
        return ((Number) given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body(Json.createObjectBuilder().add("name", name).build().toString())
                .post("/api/collections")
                .then().statusCode(201)
                .extract().path("id")).longValue();
    }

    void addPositions(String bearer, long collectionId, long... positionIds) {
        var array = Json.createArrayBuilder();
        for (long positionId : positionIds) {
            array.add(positionId);
        }
        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body(Json.createObjectBuilder().add("positionIds", array).build().toString())
                .post("/api/collections/" + collectionId + "/positions")
                .then().statusCode(200);
    }

    String shareCollection(String bearer, long collectionId, int expectedStatus) {
        return given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"kind\":\"collection\",\"sourceId\":" + collectionId + "}")
                .post("/api/shares")
                .then().statusCode(expectedStatus)
                .body("kind", is("collection"))
                .body("sourceId", is((int) collectionId))
                .body("token", matchesPattern("[A-Za-z0-9_-]{22}"))
                .body("url", containsString("/s/"))
                .extract().path("token");
    }

    static byte[] jpeg() throws Exception {
        BufferedImage img = new BufferedImage(200, 150, BufferedImage.TYPE_INT_RGB);
        Graphics2D graphics = img.createGraphics();
        try {
            graphics.setColor(new Color(10, 120, 200));
            graphics.fillRect(0, 0, 200, 150);
            graphics.setColor(Color.WHITE);
            graphics.fillRect(50, 40, 100, 70);
        } finally {
            graphics.dispose();
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, "jpeg", out);
        return out.toByteArray();
    }

    String publicPage(String token, String acceptLanguage) {
        var request = given();
        if (acceptLanguage != null) {
            request = request.header("Accept-Language", acceptLanguage);
        }
        return request.get("/api/s/" + token)
                .then().statusCode(200)
                .contentType(containsString("text/html"))
                .extract().asString();
    }

    @Test
    void collectionShareRendersLiveTimelineStatsAndUpdates() {
        String bearer = register("tusrcolsh1", PASSWORD, "tusrcolsh1@example.test");
        long first = createPosition(bearer, "2026-12-14T09:32:00Z",
                "Viktualienmarkt 2, München", 48.13724, 11.57549,
                "Sunset at the market", "LEISURE", "München", "Deutschland", 521.0);
        long second = createPosition(bearer, "2026-12-15T18:00:00Z",
                "Marienplatz, München", 48.13743, 11.57553,
                null, null, "Salzburg", "Österreich", 900.5);
        long collection = createCollection(bearer, "Hawaii");
        // Add out of timestamp order: the live page must render in timestamp order.
        addPositions(bearer, collection, second, first);

        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"kind\":\"collection\",\"sourceId\":" + collection + "}")
                .post("/api/shares")
                .then().statusCode(201)
                .body("kind", is("collection"))
                .body("sourceId", is((int) collection))
                .body("token", matchesPattern("[A-Za-z0-9_-]{22}"))
                .body("url", containsString("/s/"));
        String token = given().auth().oauth2(bearer).get("/api/shares")
                .then().statusCode(200)
                .body("[0].kind", is("collection"))
                .body("[0].sourceId", is((int) collection))
                .extract().path("[0].token");

        given().get("/api/s/" + token)
                .then().statusCode(200)
                .header("Cache-Control", containsString("no-store"));

        String html = publicPage(token, "en");
        assertThat(html)
                .contains("<title>Hawaii — locate.me</title>")
                .contains("<meta property=\"og:title\" content=\"Hawaii\">")
                .contains("<meta property=\"og:description\" content=\"2 places shared via locate.me\">")
                .contains("og-image-v2.png")
                .contains("noindex")
                .contains("Monday, 14 December 2026")
                .contains("Tuesday, 15 December 2026")
                .contains("Viktualienmarkt 2, München")
                .contains("Marienplatz, München")
                .contains("Sunset at the market")
                .contains("LEISURE")
                .contains("48.1372, 11.5755")
                .contains("data-lat=\"48.137240\"")
                .contains("id=\"collection-map\"")
                .contains("'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'")
                .contains("<span class=\"stat-label\">Days</span>")
                .contains("<span class=\"stat-label\">Stops</span>")
                .contains("<span class=\"stat-label\">Distance</span>")
                .contains("<span class=\"stat-label\">Cities</span>")
                .contains("<span class=\"stat-label\">Countries</span>")
                .contains("<span class=\"stat-label\">Highest</span>")
                .contains(">900.5 m<")
                .contains(">2</span>")
                .contains("class=\"timeline\"")
                .contains("timeline-cap--start")
                .contains("timeline-cap--end")
                .contains(">Start<")
                .contains(">Finish<")
                .contains("class=\"stop-node\"")
                .contains("class=\"leg-pill\"")
                .doesNotContain("L.polyline")
                .doesNotContain("class=\"stop-index\"")
                .doesNotContain("tusrcolsh1");
        // The first stop is ordered before the second in the rendered HTML.
        assertThat(html.indexOf("Viktualienmarkt 2, München"))
                .isLessThan(html.indexOf("Marienplatz, München"));

        String german = publicPage(token, "de");
        assertThat(german)
                .contains("Montag, 14 Dezember 2026")
                .contains("2 Orte, geteilt über locate.me")
                .contains("Eine Sammlung, geteilt über locate.me")
                .contains(">Tage<")
                .contains(">Stopps<")
                .contains(">Distanz<")
                .contains(">Städte<")
                .contains(">Länder<")
                .contains(">Höchster Punkt<")
                .contains(">Start<")
                .contains(">Ziel<");

        // Live updates: adding a third stop appears on the same token, renames
        // change the title, and removing a stop removes it from the page.
        long third = createPosition(bearer, "2026-12-16T10:00:00Z",
                "Berliner Dom, Berlin", 52.51915, 13.40113,
                "Last stop", "LEISURE", "Berlin", "Deutschland", 100.0);
        addPositions(bearer, collection, third);
        String withThird = publicPage(token, "en");
        assertThat(withThird)
                .contains("Berliner Dom, Berlin")
                .contains("3 places shared via locate.me")
                .contains("<span class=\"stat-value\">3</span>")
                .contains(">3</span>");

        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"name\":\"Renamed trip\"}")
                .put("/api/collections/" + collection)
                .then().statusCode(200);
        String renamed = publicPage(token, "en");
        assertThat(renamed)
                .contains("<title>Renamed trip — locate.me</title>")
                .contains("<meta property=\"og:title\" content=\"Renamed trip\">")
                .doesNotContain("<title>Hawaii");

        given().auth().oauth2(bearer).delete("/api/collections/" + collection + "/positions/" + first)
                .then().statusCode(204);
        String afterRemove = publicPage(token, "en");
        assertThat(afterRemove)
                .doesNotContain("Viktualienmarkt 2, München")
                .contains("Marienplatz, München")
                .contains("Berliner Dom, Berlin")
                .contains("2 places shared via locate.me");

        // Re-sharing after edits keeps the token and naturally shows live data.
        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"kind\":\"collection\",\"sourceId\":" + collection + "}")
                .post("/api/shares")
                .then().statusCode(200)
                .body("token", is(token));

        // Deleting the collection makes the live link stop working.
        given().auth().oauth2(bearer).delete("/api/collections/" + collection)
                .then().statusCode(204);
        given().get("/api/s/" + token).then().statusCode(404);
        given().get("/api/s/" + token + "/photo/" + second).then().statusCode(404);
    }

    @Test
    void foreignUnknownAndEmptyCollectionSourcesAreRejected() {
        String owner = register("tusrcolsh2", PASSWORD, "tusrcolsh2@example.test");
        String other = register("tusrcolsh3", PASSWORD, "tusrcolsh3@example.test");
        long collection = createCollection(owner, "Private");
        long positionId = createPosition(owner, "2026-12-14T09:32:00Z", "Owner stop");
        long empty = createCollection(owner, "Empty");

        given().auth().oauth2(other).contentType(ContentType.JSON)
                .body("{\"kind\":\"collection\",\"sourceId\":" + collection + "}")
                .post("/api/shares")
                .then().statusCode(400);
        given().auth().oauth2(owner).contentType(ContentType.JSON)
                .body("{\"kind\":\"collection\"}")
                .post("/api/shares")
                .then().statusCode(400);
        given().auth().oauth2(owner).contentType(ContentType.JSON)
                .body("{\"kind\":\"collection\",\"sourceId\":999999}")
                .post("/api/shares")
                .then().statusCode(400);
        given().auth().oauth2(owner).contentType(ContentType.JSON)
                .body("{\"kind\":\"collection\",\"sourceId\":" + empty + "}")
                .post("/api/shares")
                .then().statusCode(400);

        // A client-supplied payload is never trusted for collection shares:
        // the snapshot comes from the owned collection only.
        addPositions(owner, collection, positionId);
        String token = given().auth().oauth2(owner).contentType(ContentType.JSON)
                .body("""
                        {"kind":"collection","sourceId":%d,
                         "payload":{"title":"Fake title","stops":[
                           {"positionId":999999,"address":"Fake stop","lat":1,"lon":2,"timestamp":"2026-01-01T00:00:00Z"}
                         ]}}
                        """.formatted(collection))
                .post("/api/shares")
                .then().statusCode(201)
                .extract().path("token");

        String html = publicPage(token, "en");
        assertThat(html)
                .contains("Private")
                .contains("Owner stop")
                .doesNotContain("Fake title")
                .doesNotContain("Fake stop")
                .doesNotContain("tusrcolsh2");
    }

    @Test
    void collectionShareEscapesCollectionAndStopText() {
        String bearer = register("tusrcolsh4", PASSWORD, "tusrcolsh4@example.test");
        long position = createPosition(bearer, "2026-12-14T09:32:00Z",
                "<img src=x onerror=alert(1)>", 48.13724, 11.57549,
                "a & b <b>bold</b>", "LEISURE");
        long collection = createCollection(bearer, "<script>alert(1)</script>");
        addPositions(bearer, collection, position);
        String token = shareCollection(bearer, collection, 201);

        String html = publicPage(token, "en");

        assertThat(html)
                .contains("&lt;script&gt;alert(1)&lt;/script&gt;")
                .contains("&lt;img src=x onerror=alert(1)&gt;")
                .contains("a &amp; b &lt;b&gt;bold&lt;/b&gt;")
                .doesNotContain("<script>alert(1)</script>")
                .doesNotContain("<img src=x onerror=alert(1)>");
    }

    @Test
    void collectionPhotoRouteFollowsLiveMembershipAndPhotoState() throws Exception {
        String bearer = register("tusrcolsh5", PASSWORD, "tusrcolsh5@example.test");
        long inCollection = createPosition(bearer, "2026-12-14T09:32:00Z", "In collection");
        long outside = createPosition(bearer, "2026-12-15T09:32:00Z", "Outside collection");
        given().auth().oauth2(bearer).contentType("image/jpeg").body(jpeg())
                .post("/api/positions/" + inCollection + "/photo")
                .then().statusCode(200).body("photoKey", notNullValue());
        given().auth().oauth2(bearer).contentType("image/jpeg").body(jpeg())
                .post("/api/positions/" + outside + "/photo")
                .then().statusCode(200).body("photoKey", notNullValue());
        long collection = createCollection(bearer, "Photos");
        addPositions(bearer, collection, inCollection);
        String token = shareCollection(bearer, collection, 201);

        String html = publicPage(token, "en");
        String photoPath = "/api/s/" + token + "/photo/" + inCollection;
        assertThat(html)
                .contains("og:image\" content=\"http://localhost:8081" + photoPath + "?thumb=true\"")
                .contains("og:image:type\" content=\"image/jpeg\"")
                .contains("og:image:width\" content=\"200\"")
                .contains("og:image:height\" content=\"150\"")
                .contains("<img src=\"http://localhost:8081" + photoPath + "?thumb=true\"")
                .doesNotContain("/photo/" + outside);

        given().get(photoPath).then().statusCode(200)
                .contentType(containsString("image/jpeg"))
                .header("Cache-Control", containsString("no-store"));
        given().get(photoPath + "?thumb=true").then().statusCode(200).contentType(containsString("image/jpeg"));
        given().get("/api/s/" + token + "/photo/" + outside).then().statusCode(404);
        given().get("/api/s/" + token + "/photo").then().statusCode(404);

        // A place share token is isolated from the collection photo route too.
        String placeToken = given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("""
                        {"kind":"place","sourceId":%d,
                         "payload":{"title":"In collection","subtitle":"","lat":48.13724,"lon":11.57549}}
                        """.formatted(inCollection))
                .post("/api/shares")
                .then().statusCode(201)
                .extract().path("token");
        given().get("/api/s/" + placeToken + "/photo/" + inCollection).then().statusCode(404);

        // Removing the stop from the live collection hides it and its photo.
        given().auth().oauth2(bearer)
                .delete("/api/collections/" + collection + "/positions/" + inCollection)
                .then().statusCode(204);
        String withoutStop = publicPage(token, "en");
        assertThat(withoutStop)
                .doesNotContain("In collection")
                .doesNotContain(photoPath)
                .contains("og-image-v2.png")
                .contains("og:image:type\" content=\"image/png\"")
                .contains("No places in this collection.");
        given().get(photoPath).then().statusCode(404);

        // An existing link stays retrievable for revocation while the
        // collection is empty; creating a brand-new link still requires a stop.
        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"kind\":\"collection\",\"sourceId\":" + collection + "}")
                .post("/api/shares")
                .then().statusCode(200)
                .body("token", is(token));
        long otherEmpty = createCollection(bearer, "Empty again");
        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("{\"kind\":\"collection\",\"sourceId\":" + otherEmpty + "}")
                .post("/api/shares")
                .then().statusCode(400);

        // Adding the stop back makes it live again; removing the photo then
        // disappears from the page and the photo route returns 404.
        addPositions(bearer, collection, inCollection);
        assertThat(publicPage(token, "en")).contains(photoPath);
        given().auth().oauth2(bearer).delete("/api/positions/" + inCollection + "/photo")
                .then().statusCode(204);
        String fallback = publicPage(token, "en");
        assertThat(fallback)
                .doesNotContain(photoPath)
                .contains("og-image-v2.png");
        given().get(photoPath).then().statusCode(404);
    }

    @Test
    void collectionShareCanBeRevokedAndResharedWithANewToken() {
        String owner = register("tusrcolsh6", PASSWORD, "tusrcolsh6@example.test");
        String other = register("tusrcolsh7", PASSWORD, "tusrcolsh7@example.test");
        long position = createPosition(owner, "2026-12-14T09:32:00Z", "Stop");
        long collection = createCollection(owner, "Trip");
        addPositions(owner, collection, position);

        String first = shareCollection(owner, collection, 201);
        assertThat(publicPage(first, "en")).contains("Trip");

        given().auth().oauth2(other).delete("/api/shares/" + first).then().statusCode(404);
        given().auth().oauth2(owner).delete("/api/shares/" + first).then().statusCode(204);
        given().get("/api/s/" + first).then().statusCode(404);
        given().get("/api/s/" + first + "/photo/" + position).then().statusCode(404);

        String second = shareCollection(owner, collection, 201);
        assertThat(second).isNotEqualTo(first);
        assertThat(publicPage(second, "en")).contains("Trip");
    }
}
