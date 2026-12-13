//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.boundary;

import java.util.Optional;
import jakarta.annotation.security.PermitAll;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.HeaderParam;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import io.quarkiverse.bucket4j.runtime.RateLimited;
import io.quarkus.qute.Location;
import io.quarkus.qute.Template;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import net.gauntlet.locate.me.Boundary;
import net.gauntlet.locate.me.aroundme.control.ClientLanguage;
import net.gauntlet.locate.me.sharing.control.ShareLinks;
import net.gauntlet.locate.me.sharing.control.SharePages;
import net.gauntlet.locate.me.sharing.entity.ShareLink;

/**
 * Public, unauthenticated share page: {@code GET /api/s/{token}}.
 *
 * <p>Something like {@code https://www.locate-me.net/s/{token}} is exposed by the
 * reverse proxy and rewritten onto this path, so the link the user sees is
 * short and carries no data. Unknown and expired tokens answer 404 without
 * telling them apart. The page is deliberately {@code noindex} but still
 * crawlable by link-preview fetchers, which ignore robots rules.
 */
@Boundary
@Path("/s")
@Produces(MediaType.TEXT_HTML)
public class SharePagesResource {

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
            <p style="font-size:1.1rem">This shared place is no longer available.</p>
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
    @Location("share.html")
    Template sharePage;

    @ConfigProperty(name = "share.public-base-url")
    String publicBaseUrl;

    @ConfigProperty(name = "share.og-image-url")
    String ogImageUrl;

    @ConfigProperty(name = "share.app-url")
    String appUrl;

    @GET
    @Path("/{token}")
    @PermitAll
    @RateLimited(bucket = "share-page")
    public Response page(@PathParam("token") String token,
            @HeaderParam("Accept-Language") String acceptLanguage) {
        Optional<ShareLink> found = this.shareLinks.findPublic(token);
        if (found.isEmpty()) {
            return Response.status(Response.Status.NOT_FOUND)
                    .type(MediaType.TEXT_HTML)
                    .header("X-Robots-Tag", "noindex")
                    .entity(NOT_FOUND_HTML)
                    .build();
        }

        ShareLink link = found.get();
        ShareLinks.SharePayload payload = this.shareLinks.payloadOf(link);
        String language = ClientLanguage.fromAcceptLanguage(acceptLanguage);
        SharePages.Labels labels = this.sharePages.labels(language);
        boolean hasSubtitle = payload.subtitle() != null && !payload.subtitle().isBlank();
        String description = hasSubtitle ? payload.subtitle() : labels.eyebrow();

        String html = this.sharePage
                .data("locale", language)
                .data("title", payload.title())
                .data("subtitle", payload.subtitle())
                .data("hasSubtitle", hasSubtitle)
                .data("description", description)
                .data("coordinates", this.sharePages.coordinates(payload.latitude(), payload.longitude()))
                .data("mapsUrl", this.sharePages.mapsUrl(payload.latitude(), payload.longitude()))
                .data("mapUrl", this.sharePages.osmEmbedUrl(payload.latitude(), payload.longitude()))
                .data("ogUrl", this.publicBaseUrl + "/s/" + link.token())
                .data("ogImage", this.ogImageUrl)
                .data("appUrl", this.appUrl)
                .data("labelEyebrow", labels.eyebrow())
                .data("labelOpenMaps", labels.openMaps())
                .data("labelOpenApp", labels.openApp())
                .data("labelFoot", labels.foot())
                .data("labelPrivacy", labels.privacy())
                .data("labelMapTitle", labels.mapTitle())
                .render();

        return Response.ok(html)
                .type(MediaType.TEXT_HTML)
                .header("Content-Language", language)
                .header("X-Robots-Tag", "noindex")
                .header(HttpHeaders.CACHE_CONTROL, "public, max-age=60")
                .build();
    }
}
