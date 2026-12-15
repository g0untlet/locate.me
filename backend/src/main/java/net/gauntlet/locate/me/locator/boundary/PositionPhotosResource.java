//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.locator.boundary;

import jakarta.annotation.security.PermitAll;
import jakarta.inject.Inject;
import jakarta.json.Json;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.BadRequestException;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import io.quarkiverse.bucket4j.runtime.RateLimited;
import net.gauntlet.locate.me.Boundary;
import net.gauntlet.locate.me.locator.control.Photos;
import net.gauntlet.locate.me.locator.control.Positions;
import net.gauntlet.locate.me.locator.entity.Position;
import net.gauntlet.locate.me.users.control.CurrentUser;

/**
 * The optional photo of a position: upload/replace, remove and download.
 *
 * <p>The upload body is the already compressed image itself (the app sends a
 * JPEG blob), so there is no multipart parsing and the limit is checked on the
 * raw bytes before any decoding. Both the full copy and the thumbnail are
 * owner-only; the public share page has its own route in the sharing boundary.
 */
@Boundary
@Path("/positions/{id}/photo")
@Produces(MediaType.APPLICATION_JSON)
public class PositionPhotosResource {

    static final System.Logger LOG = System.getLogger(PositionPhotosResource.class.getName());

    @Inject
    Positions positions;

    @Inject
    Photos photos;

    @Inject
    CurrentUser currentUser;

    @POST
    @Transactional
    @PermitAll
    @RateLimited(bucket = "pwa-critical")
    @Consumes({"image/jpeg", "image/png", "image/webp"})
    public Response upload(@PathParam("id") Long id,
            @QueryParam("userId") String requestedUserId,
            byte[] image) {
        String userId = this.currentUser.resolve(requestedUserId);
        Position position = this.positions.findByIdForUser(id, userId)
                .orElseThrow(NotFoundException::new);
        if (image == null || image.length == 0) {
            throw new BadRequestException("Image must not be empty");
        }
        if (image.length > this.photos.maxUploadBytes()) {
            LOG.log(System.Logger.Level.WARNING, "Rejected photo upload of {0} bytes for position {1}",
                    image.length, id);
            return Response.status(Response.Status.REQUEST_ENTITY_TOO_LARGE)
                    .entity(Json.createObjectBuilder()
                            .add("error", "IMAGE_TOO_LARGE")
                            .add("status", 413)
                            .build())
                    .build();
        }
        try {
            Position updated = this.positions.replacePhoto(position, image);
            return Response.ok(updated.toJSON()).build();
        } catch (IllegalArgumentException e) {
            throw new BadRequestException(e.getMessage(), e);
        }
    }

    @DELETE
    @Transactional
    @PermitAll
    @RateLimited(bucket = "pwa-critical")
    public Response delete(@PathParam("id") Long id, @QueryParam("userId") String requestedUserId) {
        String userId = this.currentUser.resolve(requestedUserId);
        Position position = this.positions.findByIdForUser(id, userId)
                .orElseThrow(NotFoundException::new);
        this.positions.removePhoto(position);
        return Response.noContent().build();
    }

    @GET
    @PermitAll
    @RateLimited(bucket = "photo")
    @Produces("image/jpeg")
    public Response download(@PathParam("id") Long id,
            @QueryParam("userId") String requestedUserId,
            @QueryParam("thumb") @DefaultValue("false") boolean thumb) {
        String userId = this.currentUser.resolve(requestedUserId);
        Position position = this.positions.findByIdForUser(id, userId)
                .orElseThrow(NotFoundException::new);
        if (position.photoKey() == null) {
            throw new NotFoundException();
        }
        byte[] image = this.photos.read(position.photoKey(), thumb)
                .orElseThrow(NotFoundException::new);
        return Response.ok(image)
                .type("image/jpeg")
                .header(HttpHeaders.CACHE_CONTROL, "private, max-age=300")
                .build();
    }
}
