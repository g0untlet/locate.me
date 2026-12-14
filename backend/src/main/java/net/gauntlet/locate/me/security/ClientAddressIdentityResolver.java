//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.security;

import io.quarkiverse.bucket4j.runtime.resolver.IdentityResolver;
import io.vertx.core.net.SocketAddress;
import io.vertx.ext.web.RoutingContext;
import jakarta.enterprise.context.RequestScoped;
import jakarta.inject.Inject;

/**
 * Identity key for unauthenticated endpoints, which have no user identity to
 * segment on: the public share page is keyed by client address instead.
 *
 * <p>The proxy forwards the real client address
 * ({@code quarkus.http.proxy.proxy-address-forwarding=true}), so this is the
 * visitor and not Caddy.
 */
@RequestScoped
public class ClientAddressIdentityResolver implements IdentityResolver {

    @Inject
    RoutingContext routingContext;

    @Override
    public String getIdentityKey() {
        SocketAddress address = this.routingContext.request().remoteAddress();
        return address != null && address.host() != null ? address.host() : "unknown";
    }
}
