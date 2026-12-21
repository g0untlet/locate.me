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
import static org.hamcrest.Matchers.nullValue;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.List;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import net.gauntlet.locate.me.users.boundary.AuthTestBase;

/**
 * Integration coverage for the share API and the public share page.
 *
 * <p>The general IT suite disables the Bucket4j annotations, so these tests
 * exercise behaviour, not limits; the page bucket uses the same configuration
 * mechanism as the already covered {@code pwa-*} buckets.
 */
@QuarkusTest
class SharesResourceIT extends AuthTestBase {

    static String placeJson(long sourceId) {
        return """
                {
                  "kind": "place",
                  "sourceId": %d,
                  "payload": {
                    "title": "Viktualienmarkt 2, München",
                    "subtitle": "Clear sky, 21 °C, UV high",
                    "lat": 48.13724,
                    "lon": 11.57549
                  }
                }
                """.formatted(sourceId);
    }

    long createPosition(String bearer) {
        return ((Number) given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("""
                        {"latitude":48.13724,"longitude":11.57549,"timestamp":"2026-12-15T10:00:00Z",
                         "displayName":"Viktualienmarkt 2, München"}
                        """)
                .post("/api/positions")
                .then().statusCode(201)
                .extract().path("id")).longValue();
    }

    String create(String bearerToken) {
        long positionId = createPosition(bearerToken);
        return given().auth().oauth2(bearerToken)
                .contentType(ContentType.JSON)
                .body(placeJson(positionId))
                .post("/api/shares")
                .then()
                .statusCode(201)
                .body("kind", is("place"))
                .body("sourceId", is((int) positionId))
                .body("token", matchesPattern("[A-Za-z0-9_-]{22}"))
                .body("url", containsString("/s/"))
                .extract().path("token");
    }

    @Test
    void createdLinkIsShortAndThePageCarriesThePreviewTags() {
        String bearer = register("tusrshare1", PASSWORD, "tusrshare1@example.test");
        String token = create(bearer);

        String html = given().get("/api/s/" + token)
                .then()
                .statusCode(200)
                .contentType(containsString("text/html"))
                .extract().asString();

        assertThat(html)
                .contains("Viktualienmarkt 2, München")
                .contains("Clear sky, 21 °C, UV high")
                .contains("<meta property=\"og:title\" content=\"Viktualienmarkt 2, München\">")
                .contains("noindex")
                .contains("48.1372, 11.5755")
                .doesNotContain("tusrshare1");
    }

    @Test
    void resharingTheSamePositionKeepsTheSameToken() {
        String bearer = register("tusrshare2", PASSWORD, "tusrshare2@example.test");
        long positionId = createPosition(bearer);
        String place = placeJson(positionId);

        String first = given().auth().oauth2(bearer)
                .contentType(ContentType.JSON)
                .body(place)
                .post("/api/shares")
                .then()
                .statusCode(201)
                .extract().path("token");

        String second = given().auth().oauth2(bearer)
                .contentType(ContentType.JSON)
                .body(place)
                .post("/api/shares")
                .then()
                .statusCode(200)
                .extract().path("token");

        assertThat(second).isEqualTo(first);
    }

    @Test
    void foreignOrUnknownSourceIdIsRejected() {
        String owner = register("tusrsharea", PASSWORD, "tusrsharea@example.test");
        String other = register("tusrshareb", PASSWORD, "tusrshareb@example.test");
        long positionId = createPosition(owner);

        given().auth().oauth2(other).contentType(ContentType.JSON)
                .body(placeJson(positionId))
                .post("/api/shares")
                .then().statusCode(400);

        given().auth().oauth2(other).contentType(ContentType.JSON)
                .body(placeJson(999999))
                .post("/api/shares")
                .then().statusCode(400);
    }

    @Test
    void unsavedPlaceGetsItsOwnLinkAndIsListed() {
        String bearer = register("tusrshare3", PASSWORD, "tusrshare3@example.test");

        given().auth().oauth2(bearer)
                .contentType(ContentType.JSON)
                .body("""
                        {"kind":"place","payload":{"title":"Resolved address","subtitle":"","lat":48.1,"lon":11.5}}
                        """)
                .post("/api/shares")
                .then()
                .statusCode(201)
                .body("sourceId", nullValue());

        String token = create(bearer);

        List<String> tokens = given().auth().oauth2(bearer)
                .get("/api/shares")
                .then()
                .statusCode(200)
                .extract().jsonPath().getList("token", String.class);

        assertThat(tokens).hasSize(2).contains(token);
    }

    @Test
    void revokedLinkStopsRenderingForGood() {
        String bearer = register("tusrshare4", PASSWORD, "tusrshare4@example.test");
        String token = create(bearer);

        given().auth().oauth2(bearer).delete("/api/shares/" + token)
                .then().statusCode(204);
        given().get("/api/s/" + token).then().statusCode(404);
        given().auth().oauth2(bearer).delete("/api/shares/" + token)
                .then().statusCode(404);
        given().get("/api/s/AAAAAAAAAAAAAAAAAAAAAA").then().statusCode(404);
    }

    @Test
    void onlyTheOwnerCanRevokeTheLink() {
        String owner = register("tusrshare5", PASSWORD, "tusrshare5@example.test");
        String other = register("tusrshare6", PASSWORD, "tusrshare6@example.test");
        String token = create(owner);

        given().auth().oauth2(other).delete("/api/shares/" + token)
                .then().statusCode(404);
        given().get("/api/s/" + token).then().statusCode(200);
    }

    @Test
    void sharePageEscapesUserSuppliedText() {
        String bearer = register("tusrshare8", PASSWORD, "tusrshare8@example.test");

        String token = given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("""
                        {"kind":"place","payload":{"title":"<script>alert(1)</script>","subtitle":"a & b","lat":48.1,"lon":11.5}}
                        """)
                .post("/api/shares")
                .then().statusCode(201)
                .extract().path("token");

        String html = given().get("/api/s/" + token)
                .then().statusCode(200)
                .extract().asString();

        assertThat(html)
                .contains("&lt;script&gt;alert(1)&lt;/script&gt;")
                .contains("a &amp; b")
                .doesNotContain("<script>alert(1)</script>");
    }

    @Test
    void invalidSharesAreRejected() {
        String bearer = register("tusrshare7", PASSWORD, "tusrshare7@example.test");

        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("""
                        {"kind":"place","payload":{"title":"x","subtitle":"","lat":999,"lon":11.5}}
                        """)
                .post("/api/shares")
                .then().statusCode(400);

        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("""
                        {"kind":"trip","payload":{"title":"x","subtitle":"","lat":48.1,"lon":11.5}}
                        """)
                .post("/api/shares")
                .then().statusCode(400);

        given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("""
                        {"kind":"place","payload":{"title":"   ","subtitle":"","lat":48.1,"lon":11.5}}
                        """)
                .post("/api/shares")
                .then().statusCode(400);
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

    @Test
    void sharedPageShowsThePositionsPhotoAndFallsBackWhenItIsRemoved() throws Exception {
        String bearer = register("tusrshare9", PASSWORD, "tusrshare9@example.test");

        long positionId = ((Number) given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("""
                        {"latitude":48.13724,"longitude":11.57549,"timestamp":"2026-12-15T10:00:00Z",
                         "displayName":"Viktualienmarkt 2, München"}
                        """)
                .post("/api/positions")
                .then().statusCode(201)
                .extract().path("id")).longValue();

        given().auth().oauth2(bearer).contentType("image/jpeg").body(jpeg())
                .post("/api/positions/" + positionId + "/photo")
                .then().statusCode(200)
                .body("photoKey", notNullValue());

        String token = given().auth().oauth2(bearer).contentType(ContentType.JSON)
                .body("""
                        {"kind":"place","sourceId":%d,
                         "payload":{"title":"Viktualienmarkt 2, München","subtitle":"Clear sky, 21 °C","lat":48.13724,"lon":11.57549}}
                        """.formatted(positionId))
                .post("/api/shares")
                .then().statusCode(201)
                .extract().path("token");

        String html = given().get("/api/s/" + token)
                .then().statusCode(200)
                .extract().asString();
        assertThat(html)
                .contains("og:image\" content=\"http://localhost:8081/api/s/" + token + "/photo?thumb=true\"")
                .contains("og:image:type\" content=\"image/jpeg\"")
                .contains("og:image:width\" content=\"200\"")
                .contains("og:image:height\" content=\"150\"")
                .contains("<div class=\"photo\"><img src=\"http://localhost:8081/api/s/" + token + "/photo\"");

        given().get("/api/s/" + token + "/photo")
                .then().statusCode(200)
                .contentType(containsString("image/jpeg"));

        given().auth().oauth2(bearer).delete("/api/positions/" + positionId + "/photo")
                .then().statusCode(204);

        String fallback = given().get("/api/s/" + token)
                .then().statusCode(200)
                .extract().asString();
        assertThat(fallback)
                .doesNotContain("/s/" + token + "/photo")
                .contains("og-image-v2.png")
                .contains("og:image:type\" content=\"image/png\"")
                .contains("og:image:width\" content=\"1200\"")
                .contains("og:image:height\" content=\"630\"");
        given().get("/api/s/" + token + "/photo")
                .then().statusCode(404);
    }
}
