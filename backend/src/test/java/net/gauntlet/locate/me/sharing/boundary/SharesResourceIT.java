//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.nullValue;

import java.util.List;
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

    static final String PLACE = """
            {
              "kind": "place",
              "sourceId": 42,
              "payload": {
                "title": "Viktualienmarkt 2, München",
                "subtitle": "Clear sky, 21 °C, UV high",
                "lat": 48.13724,
                "lon": 11.57549
              }
            }
            """;

    String create(String bearerToken) {
        return given().auth().oauth2(bearerToken)
                .contentType(ContentType.JSON)
                .body(PLACE)
                .post("/api/shares")
                .then()
                .statusCode(201)
                .body("kind", is("place"))
                .body("sourceId", is(42))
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
        String first = create(bearer);

        String second = given().auth().oauth2(bearer)
                .contentType(ContentType.JSON)
                .body(PLACE)
                .post("/api/shares")
                .then()
                .statusCode(200)
                .extract().path("token");

        assertThat(second).isEqualTo(first);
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
}
