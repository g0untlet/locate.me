//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.boundary;

import java.time.format.DateTimeFormatter;
import java.util.List;
import jakarta.annotation.security.PermitAll;
import jakarta.inject.Inject;
import jakarta.json.Json;
import jakarta.json.JsonArrayBuilder;
import jakarta.json.JsonObject;
import jakarta.json.JsonObjectBuilder;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.BadRequestException;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import io.quarkiverse.bucket4j.runtime.RateLimited;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import net.gauntlet.locate.me.Boundary;
import net.gauntlet.locate.me.collections.control.Collections;
import net.gauntlet.locate.me.locator.control.Positions;
import net.gauntlet.locate.me.locator.entity.Position;
import net.gauntlet.locate.me.sharing.control.ShareLinks;
import net.gauntlet.locate.me.sharing.entity.ShareLink;
import net.gauntlet.locate.me.users.control.CurrentUser;

/**
 * Authenticated API for share links.
 *
 * <p>Creating a share is a write: the returned URL is the only thing the client
 * needs, and the payload stays on the server. Re-sharing a saved position or
 * collection returns the existing link (200) instead of minting a second token
 * (201). Place payloads are frozen from the client (a place may be shared
 * before it is saved); collection snapshots are assembled server-side from the
 * caller's owned collection — client-supplied stop data is never trusted.
 */
@Boundary
@Path("/shares")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class SharesResource {

    static final System.Logger LOG = System.getLogger(SharesResource.class.getName());

    static final DateTimeFormatter SAVED_LOCAL_TIME_FORMAT =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss");

    @Inject
    ShareLinks shareLinks;

    @Inject
    CurrentUser currentUser;

    @Inject
    Positions positions;

    @Inject
    Collections collections;

    @ConfigProperty(name = "share.public-base-url")
    String publicBaseUrl;

    @POST
    @Transactional
    @PermitAll
    @RateLimited(bucket = "pwa-critical")
    public Response create(@QueryParam("userId") String requestedUserId, JsonObject json) {
        LOG.log(System.Logger.Level.DEBUG, "Received POST request to create a share link");
        String userId = this.currentUser.resolve(requestedUserId);
        if (json == null) {
            throw new BadRequestException("Request body must not be null");
        }

        String kind;
        Long sourceId;
        try {
            kind = json.getString("kind", ShareLinks.KIND_PLACE);
            sourceId = json.containsKey("sourceId") && !json.isNull("sourceId")
                    ? json.getJsonNumber("sourceId").longValue()
                    : null;
        } catch (RuntimeException e) {
            throw new BadRequestException("Invalid share payload", e);
        }

        if (ShareLinks.KIND_COLLECTION.equals(kind)) {
            return this.createCollectionShare(userId, sourceId);
        }

        ShareLinks.SharePayload payload;
        try {
            payload = ShareLinks.SharePayload.fromJSON(json.getJsonObject("payload"));
        } catch (RuntimeException e) {
            throw new BadRequestException("Invalid share payload", e);
        }

        // A place share may only reference a saved position of the caller; the
        // public page additionally checks ownership, this keeps foreign ids out
        // of the table in the first place.
        if (sourceId != null && this.positions.findByIdForUser(sourceId, userId).isEmpty()) {
            throw new BadRequestException("sourceId does not belong to the caller");
        }

        try {
            ShareLinks.Created created = this.shareLinks.create(userId, kind, payload, sourceId);
            return this.createdResponse(created);
        } catch (IllegalArgumentException e) {
            throw new BadRequestException(e.getMessage(), e);
        }
    }

    Response createCollectionShare(String userId, Long sourceId) {
        if (sourceId == null) {
            throw new BadRequestException("sourceId is mandatory for collection shares");
        }
        Collections.CollectionDetail detail = this.collections.findWithPositions(sourceId, userId)
                .orElseThrow(() -> new BadRequestException("sourceId does not belong to the caller"));
        List<Position> positions = detail.positions();
        if (positions.isEmpty()) {
            throw new BadRequestException("collection has no places to share");
        }
        List<ShareLinks.CollectionStop> stops = positions.stream()
                .map(position -> new ShareLinks.CollectionStop(
                        position.id(),
                        Positions.shortAddress(position),
                        position.latitude(),
                        position.longitude(),
                        position.timestamp().toString(),
                        position.savedLocalTime() != null
                                ? position.savedLocalTime().format(SAVED_LOCAL_TIME_FORMAT)
                                : null,
                        position.comment(),
                        position.tag() != null ? position.tag().name() : null,
                        position.photoKey() != null))
                .toList();
        ShareLinks.CollectionPayload payload =
                new ShareLinks.CollectionPayload(detail.collection().name(), stops);
        try {
            ShareLinks.Created created = this.shareLinks.createCollection(userId, payload, sourceId);
            return this.createdResponse(created);
        } catch (IllegalArgumentException e) {
            throw new BadRequestException(e.getMessage(), e);
        }
    }

    Response createdResponse(ShareLinks.Created created) {
        return Response.status(created.existing() ? Response.Status.OK : Response.Status.CREATED)
                .entity(this.toJSON(created.link()))
                .build();
    }

    @GET
    @PermitAll
    @RateLimited(bucket = "pwa-standard")
    public Response list(@QueryParam("userId") String requestedUserId) {
        String userId = this.currentUser.resolve(requestedUserId);
        JsonArrayBuilder shares = Json.createArrayBuilder();
        this.shareLinks.findByUser(userId).stream().map(this::toJSON).forEach(shares::add);
        return Response.ok(shares.build()).build();
    }

    @DELETE
    @Path("/{token}")
    @Transactional
    @PermitAll
    @RateLimited(bucket = "pwa-critical")
    public Response revoke(@PathParam("token") String token, @QueryParam("userId") String requestedUserId) {
        String userId = this.currentUser.resolve(requestedUserId);
        return this.shareLinks.revoke(token, userId)
                ? Response.noContent().build()
                : Response.status(Response.Status.NOT_FOUND).build();
    }

    JsonObject toJSON(ShareLink link) {
        JsonObjectBuilder builder = Json.createObjectBuilder(link.toJSON());
        builder.add("url", this.publicBaseUrl + "/s/" + link.token());
        return builder.build();
    }
}
