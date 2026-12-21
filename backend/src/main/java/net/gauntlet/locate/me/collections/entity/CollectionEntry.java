//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.collections.entity;

import java.time.Instant;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotNull;

/**
 * One membership: a saved position is part of a collection.
 *
 * <p>Flat rows (no JPA relationships) like the other entities; the unique
 * constraint on {@code (collection_id, position_id)} keeps a stop from being
 * added twice, and the database cascades remove memberships when either side
 * is deleted.
 */
@Entity
@Table(name = "collection_positions")
public class CollectionEntry {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    Long id;

    @NotNull
    @Column(name = "collection_id", nullable = false)
    Long collectionId;

    @NotNull
    @Column(name = "position_id", nullable = false)
    Long positionId;

    @NotNull
    @Column(name = "added_at", nullable = false)
    Instant addedAt;

    public CollectionEntry() {
    }

    public Long id() {
        return this.id;
    }

    public Long collectionId() {
        return this.collectionId;
    }

    public CollectionEntry collectionId(Long collectionId) {
        this.collectionId = collectionId;
        return this;
    }

    public Long positionId() {
        return this.positionId;
    }

    public CollectionEntry positionId(Long positionId) {
        this.positionId = positionId;
        return this;
    }

    public Instant addedAt() {
        return this.addedAt;
    }

    public CollectionEntry addedAt(Instant addedAt) {
        this.addedAt = addedAt;
        return this;
    }
}
