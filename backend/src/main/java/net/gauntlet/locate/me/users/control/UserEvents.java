//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.users.control;

import java.time.Instant;
import jakarta.enterprise.event.Event;
import jakarta.inject.Inject;
import net.gauntlet.locate.me.Control;
import net.gauntlet.locate.me.users.entity.User;

/**
 * Account lifecycle events published by the users component.
 *
 * <p>Events are fired asynchronously so a notification can never delay or fail
 * an authentication operation. The payload deliberately carries only the
 * userId (or the imported count), never a password, email, token, request
 * object or request-scoped state: an asynchronous observer runs outside the
 * originating request and transaction.
 *
 * <p>The event types are nested because the BCE architecture rule requires
 * top-level classes in a {@code control} package to be controls; nested
 * records are supporting types of this control.
 */
@Control
public class UserEvents {

    static final System.Logger LOG = System.getLogger(UserEvents.class.getName());

    /**
     * One account state change. Consumed by the notifications component; the
     * event is intentionally free of sensitive or request-specific data.
     */
    public sealed interface AccountEvent permits Registered, Claimed, AdminCreated,
            PasswordChanged, PasswordReset, RecoveryEmailChanged, AdminUpdated, Deactivated, Locked {

        String userId();

        Instant at();
    }

    public record Registered(String userId, Instant at) implements AccountEvent {
    }

    public record Claimed(String userId, Instant at) implements AccountEvent {
    }

    public record AdminCreated(String userId, Instant at) implements AccountEvent {
    }

    public record PasswordChanged(String userId, Instant at) implements AccountEvent {
    }

    public record PasswordReset(String userId, Instant at) implements AccountEvent {
    }

    public record RecoveryEmailChanged(String userId, Instant at) implements AccountEvent {
    }

    /** A status and/or role change; {@code detail} is a short, non-sensitive summary. */
    public record AdminUpdated(String userId, String detail, Instant at) implements AccountEvent {
    }

    public record Deactivated(String userId, Instant at) implements AccountEvent {
    }

    public record Locked(String userId, Instant until, Instant at) implements AccountEvent {
    }

    /** Startup summary of the legacy-id reconciliation; count only, never the ids. */
    public record BootstrapImported(int count, Instant at) {
    }

    @Inject
    Event<AccountEvent> accountEvents;

    @Inject
    Event<BootstrapImported> bootstrapEvents;

    void registered(User user) {
        fire(new Registered(user.userId(), Instant.now()));
    }

    void claimed(User user) {
        fire(new Claimed(user.userId(), Instant.now()));
    }

    void adminCreated(User user) {
        fire(new AdminCreated(user.userId(), Instant.now()));
    }

    void passwordChanged(User user) {
        fire(new PasswordChanged(user.userId(), Instant.now()));
    }

    void passwordReset(User user) {
        fire(new PasswordReset(user.userId(), Instant.now()));
    }

    void recoveryEmailChanged(User user) {
        fire(new RecoveryEmailChanged(user.userId(), Instant.now()));
    }

    void adminUpdated(User user, String detail) {
        fire(new AdminUpdated(user.userId(), detail, Instant.now()));
    }

    void deactivated(User user) {
        fire(new Deactivated(user.userId(), Instant.now()));
    }

    void locked(String userId, Instant until) {
        fire(new Locked(userId, until, Instant.now()));
    }

    void bootstrapImported(int count) {
        this.bootstrapEvents.fireAsync(new BootstrapImported(count, Instant.now()))
                .exceptionally(error -> {
                    LOG.log(System.Logger.Level.WARNING, "Bootstrap event delivery failed: {0}", error);
                    return null;
                });
    }

    void fire(AccountEvent event) {
        this.accountEvents.fireAsync(event)
                .exceptionally(error -> {
                    LOG.log(System.Logger.Level.WARNING, "Account event delivery failed: {0}", error);
                    return null;
                });
    }
}
