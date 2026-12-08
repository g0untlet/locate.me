//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.notifications.control;

import java.util.Optional;
import jakarta.enterprise.event.ObservesAsync;
import jakarta.inject.Inject;
import jakarta.json.Json;
import jakarta.json.JsonObject;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.eclipse.microprofile.rest.client.inject.RestClient;
import net.gauntlet.locate.me.Control;
import net.gauntlet.locate.me.users.control.UserEvents;

/**
 * Forwards account lifecycle events to Gotify.
 *
 * <p>Runs as an asynchronous CDI observer, so publishing an event never blocks
 * the authentication request. Delivery is best-effort: with Gotify disabled,
 * unconfigured or unreachable, the failure is logged and the account operation
 * is unaffected. Messages contain only the userId (or the imported count) –
 * never credentials, recovery addresses or request data – and the token is
 * sent in a header, never logged.
 */
@Control
public class NotificationDispatcher {

    static final System.Logger LOG = System.getLogger(NotificationDispatcher.class.getName());

    @Inject
    @RestClient
    GotifyClient gotify;

    @ConfigProperty(name = "notification.gotify.enabled", defaultValue = "false")
    boolean enabled;

    /**
     * Optional so an unset {@code GOTIFY_TOKEN} (an empty property value) is
     * accepted by the config machinery instead of failing startup.
     */
    @ConfigProperty(name = "notification.gotify.token")
    Optional<String> token;

    @ConfigProperty(name = "notification.gotify.priority", defaultValue = "5")
    int priority;

    @ConfigProperty(name = "notification.gotify.security-priority", defaultValue = "8")
    int securityPriority;

    void onAccountEvent(@ObservesAsync UserEvents.AccountEvent event) {
        if (!isConfigured()) {
            return;
        }
        send(switch (event) {
            case UserEvents.Registered registered ->
                    message("locate.me: new account", "userId=" + registered.userId(), this.priority);
            case UserEvents.Claimed claimed ->
                    message("locate.me: account claimed", "userId=" + claimed.userId(), this.priority);
            case UserEvents.AdminCreated created ->
                    message("locate.me: account created by admin", "userId=" + created.userId(), this.priority);
            case UserEvents.PasswordChanged changed ->
                    message("locate.me: password changed", "userId=" + changed.userId(), this.securityPriority);
            case UserEvents.PasswordReset reset ->
                    message("locate.me: password reset by admin", "userId=" + reset.userId(), this.securityPriority);
            case UserEvents.RecoveryEmailChanged changed ->
                    message("locate.me: recovery email changed", "userId=" + changed.userId(), this.securityPriority);
            case UserEvents.AdminUpdated updated ->
                    message("locate.me: account updated", body(updated.userId(), updated.detail()), this.securityPriority);
            case UserEvents.Deactivated deactivated ->
                    message("locate.me: account deactivated", "userId=" + deactivated.userId(), this.securityPriority);
            case UserEvents.Locked locked ->
                    message("locate.me: login locked",
                            "userId=" + locked.userId() + "; locked until " + locked.until(), this.securityPriority);
        });
    }

    void onBootstrapImported(@ObservesAsync UserEvents.BootstrapImported event) {
        if (!isConfigured()) {
            return;
        }
        send(message("locate.me: legacy accounts imported",
                event.count() + " legacy accounts imported", this.priority));
    }

    boolean isConfigured() {
        return this.enabled && this.token.isPresent() && !this.token.get().isBlank();
    }

    void send(Message message) {
        JsonObject payload = Json.createObjectBuilder()
                .add("title", message.title())
                .add("message", message.body())
                .add("priority", message.priority())
                .build();
        try (Response response = this.gotify.send(this.token.orElse(""), payload)) {
            if (response.getStatus() == Response.Status.OK.getStatusCode()) {
                LOG.log(System.Logger.Level.INFO, "Gotify notification sent: {0}", message.title());
            } else {
                LOG.log(System.Logger.Level.WARNING, "Gotify rejected notification \"{0}\" with status {1}",
                        message.title(), response.getStatus());
            }
        } catch (RuntimeException e) {
            LOG.log(System.Logger.Level.WARNING, "Gotify notification \"{0}\" failed: {1}",
                    message.title(), e.toString());
        }
    }

    Message message(String title, String body, int messagePriority) {
        return new Message(title, body, messagePriority);
    }

    String body(String userId, String detail) {
        return detail == null || detail.isBlank()
                ? "userId=" + userId
                : "userId=" + userId + "; " + detail;
    }

    record Message(String title, String body, int priority) {
    }
}
