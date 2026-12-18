//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.locator.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.CoreMatchers.containsString;
import static org.hamcrest.CoreMatchers.is;
import static org.hamcrest.CoreMatchers.notNullValue;
import static org.hamcrest.CoreMatchers.nullValue;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.time.Instant;
import java.util.Random;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import jakarta.inject.Inject;
import jakarta.json.Json;
import jakarta.json.JsonObject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import net.gauntlet.locate.me.locator.control.Photos;

@QuarkusTest
class PositionPhotosResourceIT {

    @Inject
    EntityManager em;

    @Inject
    Photos photos;

    @BeforeEach
    @Transactional
    void clearPositions() {
        this.em.createQuery("DELETE FROM Position").executeUpdate();
    }

    static byte[] image(int width, int height, String format, boolean noise) throws Exception {
        BufferedImage img = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D graphics = img.createGraphics();
        try {
            if (noise) {
                Random random = new Random(42);
                for (int y = 0; y < height; y++) {
                    for (int x = 0; x < width; x++) {
                        img.setRGB(x, y, random.nextInt(0xFFFFFF));
                    }
                }
            } else {
                graphics.setColor(new Color(10, 120, 200));
                graphics.fillRect(0, 0, width, height);
                graphics.setColor(Color.WHITE);
                graphics.fillRect(width / 4, height / 4, width / 2, height / 2);
            }
        } finally {
            graphics.dispose();
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, format, out);
        return out.toByteArray();
    }

    static BufferedImage decode(byte[] bytes) throws Exception {
        return ImageIO.read(new ByteArrayInputStream(bytes));
    }

    long createPosition(String userId) {
        JsonObject json = Json.createObjectBuilder()
                .add("userId", userId)
                .add("latitude", 48.1351)
                .add("longitude", 11.5820)
                .add("timestamp", Instant.now().toString())
                .build();
        return ((Number) given()
                .contentType(ContentType.JSON)
                .body(json.toString())
                .when()
                .post("/api/positions?userId=" + userId)
                .then()
                .statusCode(201)
                .extract().path("id")).longValue();
    }

    @Test
    void uploadServesFullAndThumbnailAndDeleteRemovesThePhoto() throws Exception {
        long id = createPosition("validUser");

        String firstKey = given()
                .contentType("image/jpeg")
                .body(image(800, 600, "jpeg", false))
                .when()
                .post("/api/positions/" + id + "/photo?userId=validUser")
                .then()
                .statusCode(200)
                .body("photoKey", notNullValue())
                .extract().path("photoKey");

        given()
                .when()
                .get("/api/positions?userId=validUser")
                .then()
                .statusCode(200)
                .body("[0].photoKey", is(firstKey));

        byte[] full = given()
                .when()
                .get("/api/positions/" + id + "/photo?userId=validUser")
                .then()
                .statusCode(200)
                .contentType(containsString("image/jpeg"))
                .extract().asByteArray();
        assertThat(decode(full).getWidth()).isEqualTo(800);
        assertThat(decode(full).getHeight()).isEqualTo(600);

        byte[] thumb = given()
                .when()
                .get("/api/positions/" + id + "/photo?userId=validUser&thumb=true")
                .then()
                .statusCode(200)
                .contentType(containsString("image/jpeg"))
                .extract().asByteArray();
        assertThat(decode(thumb).getWidth()).isEqualTo(400);
        assertThat(decode(thumb).getHeight()).isEqualTo(300);

        given()
                .when()
                .delete("/api/positions/" + id + "/photo?userId=validUser")
                .then()
                .statusCode(204);
        given()
                .when()
                .get("/api/positions/" + id + "/photo?userId=validUser")
                .then()
                .statusCode(404);
        given()
                .when()
                .get("/api/positions?userId=validUser")
                .then()
                .statusCode(200)
                .body("[0].photoKey", nullValue());

        String secondKey = given()
                .contentType("image/png")
                .body(image(640, 480, "png", false))
                .when()
                .post("/api/positions/" + id + "/photo?userId=validUser")
                .then()
                .statusCode(200)
                .body("photoKey", notNullValue())
                .extract().path("photoKey");
        assertThat(secondKey).isNotEqualTo(firstKey);
    }

    @Test
    void rejectsInvalidUploadsAndForeignPositions() throws Exception {
        long id = createPosition("validUser");

        given()
                .contentType("image/jpeg")
                .body("this is not an image".getBytes())
                .when()
                .post("/api/positions/" + id + "/photo?userId=validUser")
                .then()
                .statusCode(400);

        byte[] oversized = image(700, 700, "png", true);
        assertThat(oversized.length).isGreaterThan(this.photos.maxUploadBytes());
        given()
                .contentType("image/png")
                .body(oversized)
                .when()
                .post("/api/positions/" + id + "/photo?userId=validUser")
                .then()
                .statusCode(413);

        given()
                .contentType("image/jpeg")
                .body(image(200, 200, "jpeg", false))
                .when()
                .post("/api/positions/" + id + "/photo?userId=noAccuracyUser")
                .then()
                .statusCode(404);

        given()
                .contentType("image/jpeg")
                .body(image(200, 200, "jpeg", false))
                .when()
                .post("/api/positions/999999/photo?userId=validUser")
                .then()
                .statusCode(404);

        given()
                .when()
                .get("/api/positions/" + id + "/photo?userId=noAccuracyUser")
                .then()
                .statusCode(404);
    }

    @Test
    void deletingThePositionRemovesThePhotoFiles() throws Exception {
        long id = createPosition("validUser");
        String key = given()
                .contentType("image/jpeg")
                .body(image(300, 200, "jpeg", false))
                .when()
                .post("/api/positions/" + id + "/photo?userId=validUser")
                .then()
                .statusCode(200)
                .extract().path("photoKey");

        assertThat(this.photos.read(key, false)).isPresent();

        given()
                .when()
                .delete("/api/positions/" + id + "?userId=validUser")
                .then()
                .statusCode(204);

        assertThat(this.photos.read(key, false)).isEmpty();
        assertThat(this.photos.read(key, true)).isEmpty();
    }
}
