//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.sharing.entity;

import java.time.Instant;
import jakarta.json.Json;
import jakarta.json.JsonObject;
import jakarta.json.JsonObjectBuilder;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Lob;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * One short share link: an opaque token pointing at shared content.
 *
 * <p>A place share stores a frozen snapshot in the payload as JSON text rather
 * than a reference to a source row, so a link keeps rendering after the source
 * changes or disappears, and a place can be shared from the Locate view before
 * it is saved at all. A collection share is a live reference: {@code sourceId}
 * is the collection id and the payload holds only a marker; the public page
 * reads the owner's current collection on each request. {@code kind} is plain
 * text (like {@code GameHighscore.game}) so place and collection shares share
 * the same table; {@code sourceId} also makes a re-share of the same
 * position/collection idempotent and is null for an unsaved place.
 */
@Entity
@Table(name = "share_links")
public class ShareLink {

    @Id
    @Size(max = 32)
    @Column(length = 32, nullable = false)
    String token;

    @NotBlank
    @Size(max = 32)
    @Column(name = "user_id", length = 32, nullable = false)
    String userId;

    @NotBlank
    @Size(max = 16)
    @Column(length = 16, nullable = false)
    String kind;

    @Lob
    @NotBlank
    @Column(nullable = false)
    String payload;

    @Column(name = "source_id")
    Long sourceId;

    @NotNull
    @Column(name = "created_at", nullable = false)
    Instant createdAt;

    @Column(name = "expires_at")
    Instant expiresAt;

    public ShareLink() {
    }

    public String token() {
        return this.token;
    }

    public ShareLink token(String token) {
        this.token = token;
        return this;
    }

    public String userId() {
        return this.userId;
    }

    public ShareLink userId(String userId) {
        this.userId = userId;
        return this;
    }

    public String kind() {
        return this.kind;
    }

    public ShareLink kind(String kind) {
        this.kind = kind;
        return this;
    }

    public String payload() {
        return this.payload;
    }

    public ShareLink payload(String payload) {
        this.payload = payload;
        return this;
    }

    public Long sourceId() {
        return this.sourceId;
    }

    public ShareLink sourceId(Long sourceId) {
        this.sourceId = sourceId;
        return this;
    }

    public Instant createdAt() {
        return this.createdAt;
    }

    public ShareLink createdAt(Instant createdAt) {
        this.createdAt = createdAt;
        return this;
    }

    public Instant expiresAt() {
        return this.expiresAt;
    }

    public ShareLink expiresAt(Instant expiresAt) {
        this.expiresAt = expiresAt;
        return this;
    }

    /**
     * Public metadata of a share. The URL itself is added by the boundary, which
     * owns the configured public base, and the payload never leaves the server
     * through the authenticated API.
     */
    public JsonObject toJSON() {
        JsonObjectBuilder builder = Json.createObjectBuilder()
                .add("token", this.token)
                .add("kind", this.kind)
                .add("createdAt", this.createdAt.toString());
        if (this.sourceId != null) {
            builder.add("sourceId", this.sourceId);
        }
        if (this.expiresAt != null) {
            builder.add("expiresAt", this.expiresAt.toString());
        }
        return builder.build();
    }
}
