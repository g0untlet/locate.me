//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.collections.boundary;

import java.net.URI;
import java.util.List;
import java.util.Optional;
import io.quarkiverse.bucket4j.runtime.RateLimited;
import jakarta.annotation.security.PermitAll;
import jakarta.inject.Inject;
import jakarta.json.Json;
import jakarta.json.JsonArrayBuilder;
import jakarta.json.JsonNumber;
import jakarta.json.JsonObject;
import jakarta.json.JsonString;
import jakarta.json.JsonValue;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.BadRequestException;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import net.gauntlet.locate.me.Boundary;
import net.gauntlet.locate.me.collections.control.Collections;
import net.gauntlet.locate.me.collections.entity.Collection;
import net.gauntlet.locate.me.users.control.CurrentUser;

/**
 * Owner-only API for curated collections of saved positions.
 *
 * <p>Identity follows the position policy ({@link CurrentUser}: bearer token,
 * shared demo user or unmigrated legacy account), and every operation is
 * scoped to the resolved owner: a collection of another account or an unknown
 * id answers 404, never 403, so existence is not disclosed. Reads use the
 * {@code pwa-standard} bucket, writes and deletes {@code pwa-critical}.
 */
@Boundary
@Path("/collections")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class CollectionsResource {

    static final System.Logger LOG = System.getLogger(CollectionsResource.class.getName());

    @Inject
    Collections collections;

    @Inject
    CurrentUser currentUser;

    @ConfigProperty(name = "collections.enabled", defaultValue = "true")
    boolean collectionsEnabled;

    void requireFeatureEnabled() {
        if (!this.collectionsEnabled) {
            throw new NotFoundException();
        }
    }

    @GET
    @PermitAll
    @RateLimited(bucket = "pwa-standard")
    public Response list(@QueryParam("userId") String requestedUserId) {
        this.requireFeatureEnabled();
        String userId = this.currentUser.resolve(requestedUserId);
        JsonArrayBuilder array = Json.createArrayBuilder();
        this.collections.listForUser(userId).stream()
                .map(Collections.CollectionSummary::toJSON)
                .forEach(array::add);
        return Response.ok(array.build()).build();
    }

    @POST
    @Transactional
    @PermitAll
    @RateLimited(bucket = "pwa-critical")
    public Response create(@QueryParam("userId") String requestedUserId, JsonObject json) {
        this.requireFeatureEnabled();
        String userId = this.currentUser.resolve(requestedUserId);
        String name = nameFrom(json);
        try {
            Collection created = this.collections.create(userId, name);
            Collections.CollectionSummary summary = this.collections.summary(created.id(), userId)
                    .orElseThrow(NotFoundException::new);
            return Response.created(URI.create("/collections/" + created.id()))
                    .entity(summary.toJSON())
                    .build();
        } catch (IllegalArgumentException e) {
            throw new BadRequestException(e.getMessage(), e);
        }
    }

    @GET
    @Path("/{id}")
    @PermitAll
    @RateLimited(bucket = "pwa-standard")
    public Response get(@PathParam("id") Long id, @QueryParam("userId") String requestedUserId) {
        this.requireFeatureEnabled();
        String userId = this.currentUser.resolve(requestedUserId);
        Collections.CollectionDetail detail = this.collections.findWithPositions(id, userId)
                .orElseThrow(NotFoundException::new);
        return Response.ok(detail.toJSON()).build();
    }

    @PUT
    @Path("/{id}")
    @Transactional
    @PermitAll
    @RateLimited(bucket = "pwa-critical")
    public Response rename(@PathParam("id") Long id,
            @QueryParam("userId") String requestedUserId,
            JsonObject json) {
        this.requireFeatureEnabled();
        String userId = this.currentUser.resolve(requestedUserId);
        String name = nameFrom(json);
        try {
            Collection collection = this.collections.rename(id, userId, name)
                    .orElseThrow(NotFoundException::new);
            Collections.CollectionSummary summary = this.collections.summary(collection.id(), userId)
                    .orElseThrow(NotFoundException::new);
            return Response.ok(summary.toJSON()).build();
        } catch (IllegalArgumentException e) {
            throw new BadRequestException(e.getMessage(), e);
        }
    }

    @DELETE
    @Path("/{id}")
    @Transactional
    @PermitAll
    @RateLimited(bucket = "pwa-critical")
    public Response delete(@PathParam("id") Long id, @QueryParam("userId") String requestedUserId) {
        this.requireFeatureEnabled();
        String userId = this.currentUser.resolve(requestedUserId);
        return this.collections.delete(id, userId)
                ? Response.noContent().build()
                : Response.status(Response.Status.NOT_FOUND).build();
    }

    @POST
    @Path("/{id}/positions")
    @Transactional
    @PermitAll
    @RateLimited(bucket = "pwa-critical")
    public Response addPositions(@PathParam("id") Long id,
            @QueryParam("userId") String requestedUserId,
            JsonObject json) {
        this.requireFeatureEnabled();
        String userId = this.currentUser.resolve(requestedUserId);
        List<Long> positionIds = positionIdsFrom(json);
        try {
            Optional<Long> added = this.collections.addPositions(id, userId, positionIds);
            if (added.isEmpty()) {
                throw new NotFoundException();
            }
            return Response.ok(Json.createObjectBuilder()
                    .add("added", added.get())
                    .build()).build();
        } catch (IllegalArgumentException e) {
            throw new BadRequestException(e.getMessage(), e);
        }
    }

    @DELETE
    @Path("/{id}/positions/{positionId}")
    @Transactional
    @PermitAll
    @RateLimited(bucket = "pwa-critical")
    public Response removePosition(@PathParam("id") Long id,
            @PathParam("positionId") Long positionId,
            @QueryParam("userId") String requestedUserId) {
        this.requireFeatureEnabled();
        String userId = this.currentUser.resolve(requestedUserId);
        return this.collections.removePosition(id, userId, positionId)
                ? Response.noContent().build()
                : Response.status(Response.Status.NOT_FOUND).build();
    }

    static String nameFrom(JsonObject json) {
        if (json == null) {
            throw new BadRequestException("Request body must not be null");
        }
        JsonValue value = json.get("name");
        if (value == null || value.getValueType() != JsonValue.ValueType.STRING) {
            throw new BadRequestException("name is mandatory");
        }
        return ((JsonString) value).getString();
    }

    static List<Long> positionIdsFrom(JsonObject json) {
        if (json == null) {
            throw new BadRequestException("Request body must not be null");
        }
        JsonValue value = json.get("positionIds");
        if (value == null || value.getValueType() != JsonValue.ValueType.ARRAY) {
            throw new BadRequestException("positionIds must be an array");
        }
        List<Long> ids = value.asJsonArray().stream().map(CollectionsResource::toLongId).toList();
        if (ids.isEmpty()) {
            throw new BadRequestException("positionIds must not be empty");
        }
        return ids;
    }

    static Long toLongId(JsonValue value) {
        if (value == null || value.getValueType() != JsonValue.ValueType.NUMBER) {
            throw new BadRequestException("positionIds must contain numeric ids");
        }
        try {
            return ((JsonNumber) value).bigDecimalValue().stripTrailingZeros().longValueExact();
        } catch (RuntimeException e) {
            throw new BadRequestException("positionIds must contain integer ids", e);
        }
    }
}
