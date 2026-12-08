//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.notifications.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import jakarta.json.JsonObject;
import jakarta.ws.rs.core.Response;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import net.gauntlet.locate.me.users.control.UserEvents;

class NotificationDispatcherTest {

    static final Instant NOW = Instant.parse("2026-12-08T10:00:00Z");

    final RecordingGotifyClient client = new RecordingGotifyClient();

    final NotificationDispatcher dispatcher = new NotificationDispatcher();

    @BeforeEach
    void configure() {
        this.dispatcher.gotify = this.client;
        this.dispatcher.enabled = true;
        this.dispatcher.token = Optional.of("test-token");
        this.dispatcher.priority = 5;
        this.dispatcher.securityPriority = 8;
    }

    @Test
    void registrationIsSentWithTheNormalPriority() {
        this.dispatcher.onAccountEvent(new UserEvents.Registered("alice", NOW));

        Sent sent = this.client.onlyMessage();
        assertThat(sent.token()).isEqualTo("test-token");
        assertThat(sent.message().getString("title")).isEqualTo("locate.me: new account");
        assertThat(sent.message().getString("message")).isEqualTo("userId=alice");
        assertThat(sent.message().getInt("priority")).isEqualTo(5);
    }

    @Test
    void securityEventsUseTheSecurityPriority() {
        this.dispatcher.onAccountEvent(new UserEvents.PasswordReset("alice", NOW));

        assertThat(this.client.onlyMessage().message().getInt("priority")).isEqualTo(8);
        assertThat(this.client.onlyMessage().message().getString("title"))
                .isEqualTo("locate.me: password reset by admin");
    }

    @Test
    void adminUpdateCarriesTheChangeSummary() {
        this.dispatcher.onAccountEvent(new UserEvents.AdminUpdated(
                "alice", "status ACTIVE→DISABLED", NOW));

        assertThat(this.client.onlyMessage().message().getString("message"))
                .isEqualTo("userId=alice; status ACTIVE→DISABLED");
    }

    @Test
    void lockedEventCarriesTheLockEnd() {
        Instant until = NOW.plusSeconds(900);
        this.dispatcher.onAccountEvent(new UserEvents.Locked("alice", until, NOW));

        assertThat(this.client.onlyMessage().message().getString("message"))
                .isEqualTo("userId=alice; locked until " + until);
    }

    @Test
    void bootstrapImportCarriesOnlyTheCount() {
        this.dispatcher.onBootstrapImported(new UserEvents.BootstrapImported(38, NOW));

        Sent sent = this.client.onlyMessage();
        assertThat(sent.message().getString("title")).isEqualTo("locate.me: legacy accounts imported");
        assertThat(sent.message().getString("message")).isEqualTo("38 legacy accounts imported");
        assertThat(sent.message().getInt("priority")).isEqualTo(5);
    }

    @Test
    void disabledOrUnconfiguredNotificationsAreSkipped() {
        this.dispatcher.enabled = false;
        this.dispatcher.onAccountEvent(new UserEvents.Registered("alice", NOW));

        this.dispatcher.enabled = true;
        this.dispatcher.token = Optional.of("  ");
        this.dispatcher.onAccountEvent(new UserEvents.Registered("alice", NOW));

        assertThat(this.client.sent).isEmpty();
    }

    @Test
    void gotifyFailuresAreSwallowed() {
        this.client.status = 500;
        this.dispatcher.onAccountEvent(new UserEvents.Registered("alice", NOW));

        this.client.fail = true;
        assertThatCode(() -> this.dispatcher.onAccountEvent(new UserEvents.Registered("bob", NOW)))
                .doesNotThrowAnyException();
    }

    record Sent(String token, JsonObject message) {
    }

    static final class RecordingGotifyClient implements GotifyClient {

        final List<Sent> sent = new ArrayList<>();

        int status = 200;

        boolean fail;

        @Override
        public Response send(String token, JsonObject message) {
            if (this.fail) {
                throw new IllegalStateException("gotify unavailable");
            }
            this.sent.add(new Sent(token, message));
            return Response.status(this.status).build();
        }

        Sent onlyMessage() {
            assertThat(this.sent).hasSize(1);
            return this.sent.get(0);
        }
    }
}
