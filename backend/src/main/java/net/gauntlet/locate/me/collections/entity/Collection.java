//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.collections.entity;

import java.time.Instant;
import jakarta.json.Json;
import jakarta.json.JsonObject;
import jakarta.json.JsonObjectBuilder;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * A named collection owned by one user.
 *
 * <p>Kept lean on purpose: the stops live in {@link CollectionEntry}, and the
 * timeline stats (stop count, date range, distance) are derived from the
 * member positions on read instead of being cached here.
 */
@Entity
@Table(name = "collections")
public class Collection {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    Long id;

    @NotBlank
    @Size(max = 32)
    @Column(name = "user_id", length = 32, nullable = false)
    String userId;

    @NotBlank
    @Size(max = 100)
    @Column(length = 100, nullable = false)
    String name;

    @NotNull
    @Column(name = "created_at", nullable = false)
    Instant createdAt;

    public Collection() {
    }

    public Long id() {
        return this.id;
    }

    public Collection id(Long id) {
        this.id = id;
        return this;
    }

    public String userId() {
        return this.userId;
    }

    public Collection userId(String userId) {
        this.userId = userId;
        return this;
    }

    public String name() {
        return this.name;
    }

    public Collection name(String name) {
        this.name = name;
        return this;
    }

    public Instant createdAt() {
        return this.createdAt;
    }

    public Collection createdAt(Instant createdAt) {
        this.createdAt = createdAt;
        return this;
    }

    /**
     * Owner-facing projection of the collection itself. The stop list and stats
     * are assembled by the boundary from the summaries, so the entity never
     * needs to know about its memberships.
     */
    public JsonObject toJSON() {
        JsonObjectBuilder builder = Json.createObjectBuilder()
                .add("name", this.name)
                .add("createdAt", this.createdAt.toString());
        if (this.id != null) {
            builder.add("id", this.id);
        }
        return builder.build();
    }
}
