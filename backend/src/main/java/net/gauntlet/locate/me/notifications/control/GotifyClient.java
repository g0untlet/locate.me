//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.notifications.control;

import jakarta.json.JsonObject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.HeaderParam;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.rest.client.inject.RegisterRestClient;

/**
 * Minimal Gotify client: one message post, authenticated by the application
 * token in the {@code X-Gotify-Key} header (never in the URL, so the token
 * cannot leak through request logging).
 *
 * <p>The base URI is configured through {@code gotify_uri/mp-rest/url}
 * ({@code GOTIFY_URL}); connect/read timeouts are bounded there as well.
 */
@Path("/message")
@RegisterRestClient(configKey = "gotify_uri")
@Consumes(MediaType.APPLICATION_JSON)
@Produces(MediaType.APPLICATION_JSON)
public interface GotifyClient {

    @POST
    Response send(@HeaderParam("X-Gotify-Key") String token, JsonObject message);
}
