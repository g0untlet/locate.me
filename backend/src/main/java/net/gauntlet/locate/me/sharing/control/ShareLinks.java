//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.control;

import java.io.StringReader;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import jakarta.inject.Inject;
import jakarta.json.Json;
import jakarta.json.JsonArray;
import jakarta.json.JsonArrayBuilder;
import jakarta.json.JsonObject;
import jakarta.json.JsonObjectBuilder;
import jakarta.json.JsonValue;
import jakarta.persistence.EntityManager;
import net.gauntlet.locate.me.Control;
import net.gauntlet.locate.me.sharing.entity.ShareLink;

/**
 * Creates, resolves and revokes share links.
 *
 * <p>A share stores a rendered snapshot instead of a reference: the link must
 * keep working after the position is deleted (it was sent as a snapshot), and a
 * place can be shared from the Locate view before it is saved at all.
 * {@code sourceId} is optional for places and only makes a re-share of a saved
 * position idempotent, so a second tap does not mint a second token; for
 * collection shares it is the mandatory collection id.
 *
 * <p>{@code kind} is a plain string: {@link #KIND_PLACE} and
 * {@link #KIND_COLLECTION} are accepted, and any other value is rejected rather
 * than stored, so an unknown kind can never reach the public renderer. The
 * collection snapshot is assembled server-side from the caller's owned
 * collection — never from client-supplied stop data.
 */
@Control
public class ShareLinks {

    static final System.Logger LOG = System.getLogger(ShareLinks.class.getName());

    public static final String KIND_PLACE = "place";

    public static final String KIND_COLLECTION = "collection";

    static final int MAX_TITLE_LENGTH = 200;
    static final int MAX_SUBTITLE_LENGTH = 200;
    static final int MAX_ADDRESS_LENGTH = 1024;
    static final int MAX_COLLECTION_STOPS = 200;

    // A place needs a few hundred bytes; the cap only protects the file database
    // from a client that parks megabytes in a payload. Collection snapshots stay
    // far below it as well (a 50-stop trip is roughly 15 KB).
    static final int MAX_PAYLOAD_CHARS = 64 * 1024;

    static final int TOKEN_BYTES = 16;

    static final SecureRandom RANDOM = new SecureRandom();

    @Inject
    EntityManager em;

    /**
     * The frozen render model of a place share. Kept flat and versionless on
     * purpose: the kind decides how the payload is rendered, and adding a field
     * later must stay backwards compatible with links already sent.
     */
    public record SharePayload(String title, String subtitle, double latitude, double longitude) {

        public JsonObject toJSON() {
            return Json.createObjectBuilder()
                    .add("title", this.title)
                    .add("subtitle", this.subtitle)
                    .add("lat", this.latitude)
                    .add("lon", this.longitude)
                    .build();
        }

        public static SharePayload fromJSON(JsonObject json) {
            return new SharePayload(
                    json.getString("title", ""),
                    json.getString("subtitle", ""),
                    json.getJsonNumber("lat").doubleValue(),
                    json.getJsonNumber("lon").doubleValue());
        }
    }

    /**
     * Frozen snapshot of one stop in a collection share. The address, time and
     * optional comment/tag/moment fields are copied at share time; only the
     * position id is kept for resolving the live photo under the share token.
     */
    public record CollectionStop(
            Long positionId,
            String address,
            double latitude,
            double longitude,
            String timestamp,
            String savedLocalTime,
            String comment,
            String tag,
            boolean hasPhoto) {

        public JsonObject toJSON() {
            JsonObjectBuilder builder = Json.createObjectBuilder()
                    .add("positionId", this.positionId)
                    .add("address", this.address)
                    .add("lat", this.latitude)
                    .add("lon", this.longitude)
                    .add("timestamp", this.timestamp)
                    .add("hasPhoto", this.hasPhoto);
            if (this.savedLocalTime != null) {
                builder.add("savedLocalTime", this.savedLocalTime);
            }
            if (this.comment != null) {
                builder.add("comment", this.comment);
            }
            if (this.tag != null) {
                builder.add("tag", this.tag);
            }
            return builder.build();
        }

        public static CollectionStop fromJSON(JsonObject json) {
            return new CollectionStop(
                    json.getJsonNumber("positionId").longValue(),
                    json.getString("address", ""),
                    json.getJsonNumber("lat").doubleValue(),
                    json.getJsonNumber("lon").doubleValue(),
                    json.getString("timestamp", ""),
                    json.getString("savedLocalTime", null),
                    json.getString("comment", null),
                    json.getString("tag", null),
                    json.getBoolean("hasPhoto", false));
        }
    }

    /**
     * Frozen render model of a collection share. Stops are stored in timestamp
     * order at share time; later edits to the collection do not rewrite the
     * snapshot.
     */
    public record CollectionPayload(String title, List<CollectionStop> stops) {

        public JsonObject toJSON() {
            JsonArrayBuilder array = Json.createArrayBuilder();
            this.stops.stream().map(CollectionStop::toJSON).forEach(array::add);
            return Json.createObjectBuilder()
                    .add("title", this.title)
                    .add("stops", array)
                    .build();
        }

        public static CollectionPayload fromJSON(JsonObject json) {
            List<CollectionStop> stops = new ArrayList<>();
            JsonArray array = json.getJsonArray("stops");
            if (array != null) {
                for (JsonValue value : array) {
                    if (value instanceof JsonObject object) {
                        stops.add(CollectionStop.fromJSON(object));
                    }
                }
            }
            return new CollectionPayload(json.getString("title", ""), List.copyOf(stops));
        }
    }

    public record Created(ShareLink link, boolean existing) {
    }

    public Created create(String userId, String kind, SharePayload payload, Long sourceId) {
        validate(userId, kind, payload);

        if (sourceId != null) {
            Optional<ShareLink> existing = this.findBySource(userId, kind, sourceId);
            if (existing.isPresent()) {
                return new Created(existing.get(), true);
            }
        }

        ShareLink link = new ShareLink()
                .token(newToken())
                .userId(userId)
                .kind(kind)
                .payload(payload.toJSON().toString())
                .sourceId(sourceId)
                .createdAt(Instant.now());
        this.em.persist(link);
        this.em.flush();
        LOG.log(System.Logger.Level.DEBUG, "Created {0} share for {1}", kind, userId);
        return new Created(link, false);
    }

    /**
     * Creates (or reuses) a collection share from an already server-built
     * snapshot. Re-sharing the same collection returns the existing link so the
     * token stays stable until it is explicitly revoked.
     */
    public Created createCollection(String userId, CollectionPayload payload, Long collectionId) {
        validateCollection(userId, payload);
        if (collectionId == null) {
            throw new IllegalArgumentException("collectionId is mandatory");
        }
        Optional<ShareLink> existing = this.findBySource(userId, KIND_COLLECTION, collectionId);
        if (existing.isPresent()) {
            return new Created(existing.get(), true);
        }
        CollectionPayload normalized = new CollectionPayload(payload.title().strip(), payload.stops());
        ShareLink link = new ShareLink()
                .token(newToken())
                .userId(userId)
                .kind(KIND_COLLECTION)
                .payload(normalized.toJSON().toString())
                .sourceId(collectionId)
                .createdAt(Instant.now());
        this.em.persist(link);
        this.em.flush();
        LOG.log(System.Logger.Level.DEBUG, "Created {0} share for {1}", KIND_COLLECTION, userId);
        return new Created(link, false);
    }

    public Optional<ShareLink> findPublic(String token) {
        if (token == null || token.isBlank()) {
            return Optional.empty();
        }
        return this.em.createQuery("SELECT s FROM ShareLink s WHERE s.token = :token", ShareLink.class)
                .setParameter("token", token)
                .getResultStream()
                .filter(this::isReadable)
                .findFirst();
    }

    public List<ShareLink> findByUser(String userId) {
        return this.em.createQuery(
                        "SELECT s FROM ShareLink s WHERE s.userId = :userId ORDER BY s.createdAt DESC",
                        ShareLink.class)
                .setParameter("userId", userId)
                .getResultStream()
                .filter(this::isReadable)
                .toList();
    }

    /**
     * Removes the link instead of flagging it: a revoked token must stop working
     * immediately, and a hard delete keeps the unique source constraint free for
     * the next share of the same position.
     */
    public boolean revoke(String token, String userId) {
        return this.em.createQuery("DELETE FROM ShareLink s WHERE s.token = :token AND s.userId = :userId")
                .setParameter("token", token)
                .setParameter("userId", userId)
                .executeUpdate() > 0;
    }

    public SharePayload payloadOf(ShareLink link) {
        try (var reader = Json.createReader(new StringReader(link.payload()))) {
            return SharePayload.fromJSON(reader.readObject());
        }
    }

    public CollectionPayload collectionPayloadOf(ShareLink link) {
        try (var reader = Json.createReader(new StringReader(link.payload()))) {
            return CollectionPayload.fromJSON(reader.readObject());
        }
    }

    Optional<ShareLink> findBySource(String userId, String kind, Long sourceId) {
        return this.em.createQuery(
                        "SELECT s FROM ShareLink s WHERE s.userId = :userId AND s.kind = :kind "
                                + "AND s.sourceId = :sourceId",
                        ShareLink.class)
                .setParameter("userId", userId)
                .setParameter("kind", kind)
                .setParameter("sourceId", sourceId)
                .getResultStream()
                .filter(this::isReadable)
                .findFirst();
    }

    boolean isReadable(ShareLink link) {
        return link.expiresAt() == null || link.expiresAt().isAfter(Instant.now());
    }

    void validate(String userId, String kind, SharePayload payload) {
        if (userId == null || userId.isBlank()) {
            throw new IllegalArgumentException("userId is mandatory");
        }
        if (!KIND_PLACE.equals(kind)) {
            throw new IllegalArgumentException("Unsupported share kind");
        }
        if (payload == null) {
            throw new IllegalArgumentException("payload is mandatory");
        }
        String title = payload.title() == null ? "" : payload.title().strip();
        if (title.isEmpty() || title.length() > MAX_TITLE_LENGTH) {
            throw new IllegalArgumentException("title must be 1-" + MAX_TITLE_LENGTH + " characters long");
        }
        if (payload.subtitle() != null && payload.subtitle().length() > MAX_SUBTITLE_LENGTH) {
            throw new IllegalArgumentException("subtitle must be at most " + MAX_SUBTITLE_LENGTH + " characters long");
        }
        if (Double.isNaN(payload.latitude()) || Double.isNaN(payload.longitude())
                || Math.abs(payload.latitude()) > 90 || Math.abs(payload.longitude()) > 180) {
            throw new IllegalArgumentException("coordinates are out of range");
        }
        if (payload.toJSON().toString().length() > MAX_PAYLOAD_CHARS) {
            throw new IllegalArgumentException("payload is too large");
        }
    }

    void validateCollection(String userId, CollectionPayload payload) {
        if (userId == null || userId.isBlank()) {
            throw new IllegalArgumentException("userId is mandatory");
        }
        if (payload == null) {
            throw new IllegalArgumentException("payload is mandatory");
        }
        String title = payload.title() == null ? "" : payload.title().strip();
        if (title.isEmpty() || title.length() > MAX_TITLE_LENGTH) {
            throw new IllegalArgumentException("title must be 1-" + MAX_TITLE_LENGTH + " characters long");
        }
        List<CollectionStop> stops = payload.stops();
        if (stops == null || stops.isEmpty()) {
            throw new IllegalArgumentException("collection must contain at least one place");
        }
        if (stops.size() > MAX_COLLECTION_STOPS) {
            throw new IllegalArgumentException(
                    "collection must not contain more than " + MAX_COLLECTION_STOPS + " places");
        }
        for (CollectionStop stop : stops) {
            if (stop == null || stop.positionId() == null || stop.positionId() <= 0) {
                throw new IllegalArgumentException("stop positionId is mandatory");
            }
            if (stop.address() == null || stop.address().isBlank()
                    || stop.address().length() > MAX_ADDRESS_LENGTH) {
                throw new IllegalArgumentException(
                        "stop address must be 1-" + MAX_ADDRESS_LENGTH + " characters long");
            }
            if (Double.isNaN(stop.latitude()) || Double.isNaN(stop.longitude())
                    || Math.abs(stop.latitude()) > 90 || Math.abs(stop.longitude()) > 180) {
                throw new IllegalArgumentException("coordinates are out of range");
            }
            if (stop.timestamp() == null || stop.timestamp().isBlank()) {
                throw new IllegalArgumentException("stop timestamp is mandatory");
            }
        }
        if (payload.toJSON().toString().length() > MAX_PAYLOAD_CHARS) {
            throw new IllegalArgumentException("payload is too large");
        }
    }

    static String newToken() {
        byte[] bytes = new byte[TOKEN_BYTES];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
