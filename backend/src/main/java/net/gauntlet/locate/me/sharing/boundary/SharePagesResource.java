//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.boundary;

import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import jakarta.annotation.security.PermitAll;
import jakarta.inject.Inject;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.HeaderParam;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import io.quarkiverse.bucket4j.runtime.RateLimited;
import io.quarkus.qute.Location;
import io.quarkus.qute.Template;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import net.gauntlet.locate.me.Boundary;
import net.gauntlet.locate.me.aroundme.control.ClientLanguage;
import net.gauntlet.locate.me.collections.control.Collections;
import net.gauntlet.locate.me.locator.control.Photos;
import net.gauntlet.locate.me.locator.control.Positions;
import net.gauntlet.locate.me.locator.entity.Position;
import net.gauntlet.locate.me.sharing.control.ShareLinks;
import net.gauntlet.locate.me.sharing.control.SharePages;
import net.gauntlet.locate.me.sharing.entity.ShareLink;

/**
 * Public, unauthenticated share pages: {@code GET /api/s/{token}}.
 *
 * <p>Something like {@code https://www.locate-me.net/s/{token}} is exposed by the
 * reverse proxy and rewritten onto this path, so the link the user sees is
 * short and carries no data. Unknown and expired tokens answer 404 without
 * telling them apart. The pages are deliberately {@code noindex} but still
 * crawlable by link-preview fetchers, which ignore robots rules.
 *
 * <p>Place shares render the frozen place snapshot; collection shares render the
 * owner's live collection (name, stats, stops and photos) with a journey
 * timeline, day sections, token-scoped photos and Leaflet markers from DOM data
 * attributes (never from user data injected into script). Collection pages/photos answer
 * {@code Cache-Control: no-store} so edits and revocation are reflected
 * immediately. Neither route logs the token.
 */
@Boundary
@Path("/s")
@Produces(MediaType.TEXT_HTML)
public class SharePagesResource {

    static final System.Logger LOG = System.getLogger(SharePagesResource.class.getName());

    static final DateTimeFormatter SAVED_LOCAL_TIME_FORMAT =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss");

    static final String NOT_FOUND_HTML = """
            <!DOCTYPE html>
            <html lang="en">
            <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <meta name="robots" content="noindex">
            <title>Not found — locate.me</title>
            </head>
            <body style="font-family: system-ui, sans-serif; background:#f8fafc; color:#1e293b;
                         display:flex; min-height:100vh; align-items:center; justify-content:center; margin:0">
            <main style="text-align:center; padding:24px">
            <p style="font-size:1.1rem">This shared link is no longer available.</p>
            <p><a href="https://www.locate-me.net/" style="color:#1a5f8c">locate.me</a></p>
            </main>
            </body>
            </html>
            """;

    @Inject
    ShareLinks shareLinks;

    @Inject
    SharePages sharePages;

    @Inject
    Positions positions;

    @Inject
    Photos photos;

    @Inject
    Collections collections;

    @Inject
    @Location("share.html")
    Template sharePage;

    @Inject
    @Location("share-collection.html")
    Template shareCollectionPage;

    @ConfigProperty(name = "share.public-base-url")
    String publicBaseUrl;

    @ConfigProperty(name = "share.og-image-url")
    String ogImageUrl;

    @ConfigProperty(name = "share.app-url")
    String appUrl;

    @ConfigProperty(name = "collections.enabled", defaultValue = "true")
    boolean collectionsEnabled;

    @GET
    @Path("/{token}")
    @PermitAll
    @RateLimited(bucket = "share-page")
    public Response page(@PathParam("token") String token,
            @HeaderParam("Accept-Language") String acceptLanguage) {
        Optional<ShareLink> found = this.shareLinks.findPublic(token);
        if (found.isEmpty()) {
            return notFoundPage();
        }
        ShareLink link = found.get();
        if (ShareLinks.KIND_COLLECTION.equals(link.kind())) {
            return this.collectionPage(link, acceptLanguage);
        }
        if (!ShareLinks.KIND_PLACE.equals(link.kind())) {
            return notFoundPage();
        }
        return this.placePage(link, acceptLanguage);
    }

    Response placePage(ShareLink link, String acceptLanguage) {
        ShareLinks.SharePayload payload;
        try {
            payload = this.shareLinks.payloadOf(link);
        } catch (RuntimeException e) {
            LOG.log(System.Logger.Level.WARNING, "Invalid place snapshot for share kind {0}", link.kind());
            return notFoundPage();
        }
        String language = ClientLanguage.fromAcceptLanguage(acceptLanguage);
        SharePages.Labels labels = this.sharePages.labels(language);
        boolean hasSubtitle = payload.subtitle() != null && !payload.subtitle().isBlank();
        String description = hasSubtitle ? payload.subtitle() : labels.eyebrow();

        // The text is a frozen snapshot, but the photo belongs to the position:
        // a share of a saved position shows its current photo and uses it as the
        // preview image; without one (unsaved share, removed photo, deleted
        // position) the page falls back to the brand card. The link preview uses
        // the smaller thumbnail variant plus its real dimensions.
        Position photoPosition = this.photoPositionFor(link);
        boolean hasPhoto = photoPosition != null;
        String photoUrl = hasPhoto
                ? this.publicBaseUrl + "/s/" + link.token() + "/photo"
                : null;
        String ogImage = this.ogImageUrl;
        String ogImageType = "image/png";
        int ogImageWidth = 1200;
        int ogImageHeight = 630;
        boolean hasOgImageDimensions = true;
        if (hasPhoto) {
            ogImage = photoUrl + "?thumb=true";
            ogImageType = "image/jpeg";
            Photos.Dimensions dimensions = this.photos.dimensions(photoPosition.photoKey(), true).orElse(null);
            if (dimensions != null) {
                ogImageWidth = dimensions.width();
                ogImageHeight = dimensions.height();
            } else {
                hasOgImageDimensions = false;
            }
        }
        String ogImageAlt = hasPhoto ? payload.title() : labels.eyebrow();

        String html = this.sharePage
                .data("locale", language)
                .data("title", payload.title())
                .data("subtitle", payload.subtitle())
                .data("hasSubtitle", hasSubtitle)
                .data("hasPhoto", hasPhoto)
                .data("photoUrl", photoUrl)
                .data("description", description)
                .data("coordinates", this.sharePages.coordinates(payload.latitude(), payload.longitude()))
                .data("mapsUrl", this.sharePages.mapsUrl(payload.latitude(), payload.longitude()))
                .data("mapUrl", this.sharePages.osmEmbedUrl(payload.latitude(), payload.longitude()))
                .data("ogUrl", this.publicBaseUrl + "/s/" + link.token())
                .data("ogImage", ogImage)
                .data("ogImageType", ogImageType)
                .data("ogImageWidth", ogImageWidth)
                .data("ogImageHeight", ogImageHeight)
                .data("hasOgImageDimensions", hasOgImageDimensions)
                .data("ogImageAlt", ogImageAlt)
                .data("appUrl", this.appUrl)
                .data("labelEyebrow", labels.eyebrow())
                .data("labelOpenMaps", labels.openMaps())
                .data("labelOpenApp", labels.openApp())
                .data("labelFoot", labels.foot())
                .data("labelPrivacy", labels.privacy())
                .data("labelMapTitle", labels.mapTitle())
                .render();

        return pageResponse(html, language, "public, max-age=60");
    }

    Response collectionPage(ShareLink link, String acceptLanguage) {
        if (!this.collectionsEnabled || link.sourceId() == null) {
            return notFoundPage();
        }
        Collections.CollectionDetail detail = this.collections.findWithPositions(link.sourceId(), link.userId())
                .orElse(null);
        if (detail == null) {
            return notFoundPage();
        }
        String language = ClientLanguage.fromAcceptLanguage(acceptLanguage);
        SharePages.CollectionLabels labels = this.sharePages.collectionLabels(language);

        List<Position> positions = detail.positions();
        List<SharePages.CollectionStop> stops = positions.stream()
                .map(position -> new SharePages.CollectionStop(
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
                        position.elevation() != null ? position.elevation().doubleValue() : null,
                        position.city(),
                        position.country()))
                .toList();
        Map<Long, String> photoUrls = new LinkedHashMap<>();
        for (Position position : positions) {
            if (position.photoKey() != null) {
                photoUrls.put(position.id(),
                        this.publicBaseUrl + "/s/" + link.token() + "/photo/" + position.id());
            }
        }
        Position coverPosition = positions.stream()
                .filter(position -> position.photoKey() != null)
                .findFirst()
                .orElse(null);
        boolean hasPhoto = coverPosition != null;
        String ogImage = this.ogImageUrl;
        String ogImageType = "image/png";
        int ogImageWidth = 1200;
        int ogImageHeight = 630;
        boolean hasOgImageDimensions = true;
        if (hasPhoto) {
            ogImage = this.publicBaseUrl + "/s/" + link.token() + "/photo/" + coverPosition.id() + "?thumb=true";
            ogImageType = "image/jpeg";
            Photos.Dimensions dimensions = this.photos.dimensions(coverPosition.photoKey(), true).orElse(null);
            if (dimensions != null) {
                ogImageWidth = dimensions.width();
                ogImageHeight = dimensions.height();
            } else {
                hasOgImageDimensions = false;
            }
        }
        String ogImageAlt = hasPhoto ? detail.collection().name() : labels.eyebrow();
        boolean hasStops = !stops.isEmpty();
        String description = this.sharePages.collectionDescription(language, stops.size());
        SharePages.CollectionStats stats = this.sharePages.collectionStats(stops);

        String html = this.shareCollectionPage
                .data("locale", language)
                .data("title", detail.collection().name())
                .data("description", description)
                .data("stats", stats)
                .data("hasStats", hasStops)
                .data("days", this.sharePages.collectionDays(stops, photoUrls, language))
                .data("hasStops", hasStops)
                .data("hasMap", hasStops)
                .data("hasPhoto", hasPhoto)
                .data("ogUrl", this.publicBaseUrl + "/s/" + link.token())
                .data("ogImage", ogImage)
                .data("ogImageType", ogImageType)
                .data("ogImageWidth", ogImageWidth)
                .data("ogImageHeight", ogImageHeight)
                .data("hasOgImageDimensions", hasOgImageDimensions)
                .data("ogImageAlt", ogImageAlt)
                .data("appUrl", this.appUrl)
                .data("labelEyebrow", labels.eyebrow())
                .data("labelOpenApp", labels.openApp())
                .data("labelFoot", labels.foot())
                .data("labelPrivacy", labels.privacy())
                .data("labelMapTitle", labels.mapTitle())
                .data("labelEmpty", labels.empty())
                .data("labelDays", labels.days())
                .data("labelStops", labels.stops())
                .data("labelDistance", labels.distance())
                .data("labelCities", labels.cities())
                .data("labelCountries", labels.countries())
                .data("labelHighest", labels.highest())
                .data("labelStart", labels.timelineStart())
                .data("labelEnd", labels.timelineEnd())
                .render();

        return pageResponse(html, language, "no-store");
    }

    @GET
    @Path("/{token}/photo")
    @PermitAll
    @RateLimited(bucket = "share-photo")
    @Produces("image/jpeg")
    public Response photo(@PathParam("token") String token,
            @QueryParam("thumb") @DefaultValue("false") boolean thumb) {
        Optional<ShareLink> found = this.shareLinks.findPublic(token);
        if (found.isEmpty()) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        ShareLink link = found.get();
        // Only place shares use the sourceId as a position id; collection shares
        // carry a collection id there and must never resolve a same-numbered
        // position through this legacy route.
        if (!ShareLinks.KIND_PLACE.equals(link.kind()) || link.sourceId() == null) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        Position position = this.positions.findByIdForUser(link.sourceId(), link.userId())
                .orElse(null);
        return photoResponse(position, thumb, "public, max-age=60");
    }

    @GET
    @Path("/{token}/photo/{positionId}")
    @PermitAll
    @RateLimited(bucket = "share-photo")
    @Produces("image/jpeg")
    public Response collectionPhoto(@PathParam("token") String token,
            @PathParam("positionId") Long positionId,
            @QueryParam("thumb") @DefaultValue("false") boolean thumb) {
        Optional<ShareLink> found = this.shareLinks.findPublic(token);
        if (found.isEmpty()) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        ShareLink link = found.get();
        if (!this.collectionsEnabled
                || !ShareLinks.KIND_COLLECTION.equals(link.kind())
                || positionId == null || link.sourceId() == null) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        if (!this.collections.containsPosition(link.sourceId(), link.userId(), positionId)) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        Position position = this.positions.findByIdForUser(positionId, link.userId())
                .orElse(null);
        return photoResponse(position, thumb, "no-store");
    }

    Response photoResponse(Position position, boolean thumb, String cacheControl) {
        if (position == null || position.photoKey() == null) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        Optional<byte[]> image = this.photos.read(position.photoKey(), thumb);
        if (image.isEmpty()) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        return Response.ok(image.get())
                .type("image/jpeg")
                .header(HttpHeaders.CACHE_CONTROL, cacheControl)
                .build();
    }

    Position photoPositionFor(ShareLink link) {
        if (!ShareLinks.KIND_PLACE.equals(link.kind()) || link.sourceId() == null) {
            return null;
        }
        return this.positions.findByIdForUser(link.sourceId(), link.userId())
                .filter(position -> position.photoKey() != null)
                .orElse(null);
    }

    static Response pageResponse(String html, String language, String cacheControl) {
        return Response.ok(html)
                .type(MediaType.TEXT_HTML)
                .header("Content-Language", language)
                .header("X-Robots-Tag", "noindex")
                .header(HttpHeaders.CACHE_CONTROL, cacheControl)
                .build();
    }

    static Response notFoundPage() {
        return Response.status(Response.Status.NOT_FOUND)
                .type(MediaType.TEXT_HTML)
                .header("X-Robots-Tag", "noindex")
                .entity(NOT_FOUND_HTML)
                .build();
    }
}
