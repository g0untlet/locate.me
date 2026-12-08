//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.notifications.control;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.StringReader;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import jakarta.json.Json;
import jakarta.json.JsonObject;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import net.gauntlet.locate.me.users.boundary.AuthTestBase;

/**
 * Proves the asynchronous wiring end to end: a real registration returns
 * normally and the Gotify HTTP call arrives on another thread, with the token
 * in the header and only the userId in the body.
 *
 * <p>A tiny JDK HTTP server stands in for Gotify, so the real REST client and
 * the real serialisation are exercised instead of a mocked bean.
 */
@QuarkusTest
@TestProfile(GotifyNotificationIT.GotifyProfile.class)
class GotifyNotificationIT extends AuthTestBase {

    static final int STUB_PORT = 18085;

    static final List<String> TOKENS = new CopyOnWriteArrayList<>();

    static final List<String> BODIES = new CopyOnWriteArrayList<>();

    static HttpServer stub;

    static volatile CountDownLatch delivered;

    @BeforeAll
    static void startStub() throws IOException {
        stub = HttpServer.create(new InetSocketAddress("127.0.0.1", STUB_PORT), 0);
        stub.createContext("/message", GotifyNotificationIT::handle);
        stub.start();
    }

    @AfterAll
    static void stopStub() {
        if (stub != null) {
            stub.stop(0);
        }
    }

    @BeforeEach
    void resetStub() {
        delivered = new CountDownLatch(1);
        TOKENS.clear();
        BODIES.clear();
    }

    @Test
    void registrationTriggersAnAsynchronousNotification() throws InterruptedException {
        register("tusrgotify", PASSWORD, "tusrgotify@example.test");

        assertThat(delivered.await(3, TimeUnit.SECONDS)).isTrue();
        assertThat(TOKENS).containsExactly("test-token");
        assertThat(BODIES).hasSize(1);

        JsonObject message = Json.createReader(new StringReader(BODIES.get(0))).readObject();
        assertThat(message.getString("title")).isEqualTo("locate.me: new account");
        assertThat(message.getString("message")).isEqualTo("userId=tusrgotify");
        assertThat(message.getInt("priority")).isEqualTo(5);
    }

    static void handle(HttpExchange exchange) throws IOException {
        TOKENS.add(exchange.getRequestHeaders().getFirst("X-Gotify-Key"));
        BODIES.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
        exchange.sendResponseHeaders(200, -1);
        exchange.close();
        delivered.countDown();
    }

    /**
     * Enables notifications for this context against the stub and suppresses
     * the startup legacy import, so the only message comes from the test.
     */
    public static class GotifyProfile implements QuarkusTestProfile {

        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of(
                    "notification.gotify.enabled", "true",
                    "notification.gotify.token", "test-token",
                    "gotify_uri/mp-rest/url", "http://127.0.0.1:" + STUB_PORT,
                    "gotify_uri/mp-rest/connect-timeout", "1000",
                    "gotify_uri/mp-rest/read-timeout", "2000",
                    "allowed.user.ids", "user123");
        }
    }
}
