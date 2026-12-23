//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.collections.control;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import jakarta.inject.Inject;
import jakarta.json.Json;
import jakarta.json.JsonArrayBuilder;
import jakarta.json.JsonObject;
import jakarta.json.JsonObjectBuilder;
import jakarta.persistence.EntityManager;
import net.gauntlet.locate.me.Control;
import net.gauntlet.locate.me.collections.entity.Collection;
import net.gauntlet.locate.me.collections.entity.CollectionEntry;
import net.gauntlet.locate.me.locator.entity.Position;

/**
 * Creates, queries and mutates user collections.
 *
 * <p>Every operation is owner-scoped: a foreign or unknown collection id is
 * indistinguishable from a missing one, and a bulk add accepts only positions
 * that belong to the caller. Memberships are stored in a join table so a stop
 * can be part of several collections and survives deleting a collection; the
 * timeline stats are derived from the members on read.
 */
@Control
public class Collections {

    static final System.Logger LOG = System.getLogger(Collections.class.getName());

    static final int MAX_NAME_LENGTH = 100;

    static final int MAX_BULK_POSITIONS = 500;

    static final int MAX_COVER_THUMBS = 3;

    @Inject
    EntityManager em;

    /** Raw member data used to derive a summary without loading full positions. */
    public record Member(Long positionId, Instant timestamp, boolean hasPhoto, String city) {
    }

    public record CollectionSummary(
            Long id,
            String name,
            Instant createdAt,
            long stopCount,
            int cityCount,
            Instant startedAt,
            Instant endedAt,
            List<Long> positionIds,
            List<Long> photoPositionIds) {

        public JsonObject toJSON() {
            JsonArrayBuilder positions = Json.createArrayBuilder();
            this.positionIds.forEach(positions::add);
            JsonArrayBuilder photoPositions = Json.createArrayBuilder();
            this.photoPositionIds.forEach(photoPositions::add);
            JsonObjectBuilder builder = Json.createObjectBuilder()
                    .add("id", this.id)
                    .add("name", this.name)
                    .add("createdAt", this.createdAt.toString())
                    .add("stopCount", this.stopCount)
                    .add("cityCount", this.cityCount)
                    .add("positionIds", positions)
                    .add("photoPositionIds", photoPositions);
            if (this.startedAt != null) {
                builder.add("startedAt", this.startedAt.toString());
            }
            if (this.endedAt != null) {
                builder.add("endedAt", this.endedAt.toString());
            }
            return builder.build();
        }
    }

    public record CollectionDetail(Collection collection, List<Position> positions) {

        public JsonObject toJSON() {
            JsonArrayBuilder array = Json.createArrayBuilder();
            this.positions.stream().map(Position::toJSON).forEach(array::add);
            return Json.createObjectBuilder(this.collection.toJSON())
                    .add("positions", array)
                    .build();
        }
    }

    public String normalizeName(String name) {
        if (name == null) {
            throw new IllegalArgumentException("name is mandatory");
        }
        String trimmed = name.strip();
        if (trimmed.isEmpty() || trimmed.length() > MAX_NAME_LENGTH) {
            throw new IllegalArgumentException(
                    "name must be 1-" + MAX_NAME_LENGTH + " characters long");
        }
        return trimmed;
    }

    public List<CollectionSummary> listForUser(String userId) {
        List<Collection> owned = this.findOwnedCollections(userId);
        if (owned.isEmpty()) {
            return List.of();
        }
        List<Long> ids = owned.stream().map(Collection::id).toList();
        List<Object[]> rows = this.em.createQuery(
                        "SELECT ce.collectionId, p FROM CollectionEntry ce, Position p "
                                + "WHERE ce.positionId = p.id AND ce.collectionId IN :ids AND p.userId = :userId",
                        Object[].class)
                .setParameter("ids", ids)
                .setParameter("userId", userId)
                .getResultList();
        Map<Long, List<Member>> byCollection = new HashMap<>();
        for (Object[] row : rows) {
            Long collectionId = (Long) row[0];
            Position position = (Position) row[1];
            byCollection.computeIfAbsent(collectionId, key -> new ArrayList<>())
                    .add(new Member(position.id(), position.timestamp(), position.photoKey() != null,
                            position.city()));
        }
        return owned.stream()
                .map(collection -> summarize(collection,
                        byCollection.getOrDefault(collection.id(), List.of())))
                .toList();
    }

    public Optional<CollectionSummary> summary(Long id, String userId) {
        Optional<Collection> found = this.findOwned(id, userId);
        if (found.isEmpty()) {
            return Optional.empty();
        }
        Collection collection = found.get();
        List<Position> positions = this.em.createQuery(
                        "SELECT p FROM CollectionEntry ce, Position p "
                                + "WHERE ce.positionId = p.id AND ce.collectionId = :id AND p.userId = :userId",
                        Position.class)
                .setParameter("id", collection.id())
                .setParameter("userId", userId)
                .getResultList();
        List<Member> members = positions.stream()
                .map(position -> new Member(position.id(), position.timestamp(), position.photoKey() != null,
                        position.city()))
                .toList();
        return Optional.of(summarize(collection, members));
    }

    public Optional<CollectionDetail> findWithPositions(Long id, String userId) {
        Optional<Collection> found = this.findOwned(id, userId);
        if (found.isEmpty()) {
            return Optional.empty();
        }
        List<Position> positions = this.em.createQuery(
                        "SELECT p FROM CollectionEntry ce, Position p "
                                + "WHERE ce.positionId = p.id AND ce.collectionId = :id AND p.userId = :userId "
                                + "ORDER BY p.timestamp ASC, p.id ASC",
                        Position.class)
                .setParameter("id", id)
                .setParameter("userId", userId)
                .getResultList();
        return Optional.of(new CollectionDetail(found.get(), positions));
    }

    public Collection create(String userId, String name) {
        if (userId == null || userId.isBlank()) {
            throw new IllegalArgumentException("userId is mandatory");
        }
        String normalized = normalizeName(name);
        Collection collection = new Collection()
                .userId(userId)
                .name(normalized)
                .createdAt(Instant.now());
        this.em.persist(collection);
        this.em.flush();
        LOG.log(System.Logger.Level.DEBUG, "Created collection {0} for {1}", collection.id(), userId);
        return collection;
    }

    public Optional<Collection> rename(Long id, String userId, String name) {
        String normalized = normalizeName(name);
        Optional<Collection> found = this.findOwned(id, userId);
        if (found.isEmpty()) {
            return Optional.empty();
        }
        Collection collection = found.get();
        collection.name(normalized);
        this.em.flush();
        return Optional.of(collection);
    }

    /**
     * Deletes the collection row; the database cascades remove its memberships
     * and the underlying positions are never touched.
     */
    public boolean delete(Long id, String userId) {
        Optional<Collection> found = this.findOwned(id, userId);
        if (found.isEmpty()) {
            return false;
        }
        this.em.remove(found.get());
        this.em.flush();
        LOG.log(System.Logger.Level.DEBUG, "Deleted collection {0} for {1}", id, userId);
        return true;
    }

    /**
     * Adds positions to a collection. Idempotent: ids already present are
     * skipped and the answer carries how many new memberships were created.
     * Unknown or foreign position ids reject the whole call so a client cannot
     * probe other accounts or end up with a partial bulk add.
     */
    public Optional<Long> addPositions(Long id, String userId, List<Long> positionIds) {
        List<Long> requested = normalizePositionIds(positionIds);
        Optional<Collection> found = this.findOwned(id, userId);
        if (found.isEmpty()) {
            return Optional.empty();
        }
        List<Long> owned = this.em.createQuery(
                        "SELECT p.id FROM Position p WHERE p.userId = :userId AND p.id IN :ids",
                        Long.class)
                .setParameter("userId", userId)
                .setParameter("ids", requested)
                .getResultList();
        if (owned.size() != requested.size()) {
            throw new IllegalArgumentException("One or more positions do not belong to the caller");
        }
        List<Long> existing = this.em.createQuery(
                        "SELECT ce.positionId FROM CollectionEntry ce "
                                + "WHERE ce.collectionId = :collectionId AND ce.positionId IN :ids",
                        Long.class)
                .setParameter("collectionId", found.get().id())
                .setParameter("ids", requested)
                .getResultList();
        Instant now = Instant.now();
        List<Long> missing = requested.stream().filter(positionId -> !existing.contains(positionId)).toList();
        for (Long positionId : missing) {
            this.em.persist(new CollectionEntry()
                    .collectionId(found.get().id())
                    .positionId(positionId)
                    .addedAt(now));
        }
        if (!missing.isEmpty()) {
            this.em.flush();
        }
        LOG.log(System.Logger.Level.DEBUG,
                "Added {0} position(s) to collection {1} for {2}", missing.size(), id, userId);
        return Optional.of((long) missing.size());
    }

    /**
     * Live membership check used by the public collection photo route: a token
     * may only serve a stop photo while the position is still part of the
     * owner's collection.
     */
    public boolean containsPosition(Long collectionId, String userId, Long positionId) {
        if (positionId == null || this.findOwned(collectionId, userId).isEmpty()) {
            return false;
        }
        long count = this.em.createQuery(
                        "SELECT COUNT(ce) FROM CollectionEntry ce "
                                + "WHERE ce.collectionId = :collectionId AND ce.positionId = :positionId",
                        Long.class)
                .setParameter("collectionId", collectionId)
                .setParameter("positionId", positionId)
                .getSingleResult();
        return count > 0;
    }

    /**
     * Removes one membership. Returns false only when the collection itself is
     * unknown or belongs to another user; removing a position that is not in
     * the collection is an idempotent success.
     */
    public boolean removePosition(Long id, String userId, Long positionId) {
        if (this.findOwned(id, userId).isEmpty()) {
            return false;
        }
        if (positionId == null) {
            return true;
        }
        this.em.createQuery(
                        "DELETE FROM CollectionEntry ce "
                                + "WHERE ce.collectionId = :collectionId AND ce.positionId = :positionId")
                .setParameter("collectionId", id)
                .setParameter("positionId", positionId)
                .executeUpdate();
        return true;
    }

    static CollectionSummary summarize(Collection collection, List<Member> members) {
        List<Member> ordered = members.stream()
                .sorted(Comparator.comparing(Member::timestamp, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(Member::positionId, Comparator.nullsLast(Comparator.naturalOrder())))
                .toList();
        List<Long> positionIds = ordered.stream().map(Member::positionId).toList();
        List<Long> photoPositionIds = ordered.stream()
                .filter(Member::hasPhoto)
                .map(Member::positionId)
                .limit(MAX_COVER_THUMBS)
                .toList();
        int cityCount = (int) ordered.stream()
                .map(Member::city)
                .filter(city -> city != null && !city.isBlank())
                .map(city -> city.strip().toLowerCase(Locale.ROOT))
                .distinct()
                .count();
        Instant startedAt = ordered.isEmpty() ? null : ordered.getFirst().timestamp();
        Instant endedAt = ordered.isEmpty() ? null : ordered.getLast().timestamp();
        return new CollectionSummary(
                collection.id(),
                collection.name(),
                collection.createdAt(),
                ordered.size(),
                cityCount,
                startedAt,
                endedAt,
                positionIds,
                photoPositionIds);
    }

    static List<Long> normalizePositionIds(List<Long> positionIds) {
        if (positionIds == null || positionIds.isEmpty()) {
            throw new IllegalArgumentException("positionIds must not be empty");
        }
        if (positionIds.size() > MAX_BULK_POSITIONS) {
            throw new IllegalArgumentException(
                    "at most " + MAX_BULK_POSITIONS + " positions can be added at once");
        }
        LinkedHashSet<Long> unique = new LinkedHashSet<>();
        for (Long positionId : positionIds) {
            if (positionId == null || positionId <= 0) {
                throw new IllegalArgumentException("positionIds must contain positive ids");
            }
            unique.add(positionId);
        }
        return List.copyOf(unique);
    }

    Optional<Collection> findOwned(Long id, String userId) {
        if (id == null) {
            return Optional.empty();
        }
        Collection collection = this.em.find(Collection.class, id);
        return collection != null && collection.userId().equals(userId)
                ? Optional.of(collection)
                : Optional.empty();
    }

    List<Collection> findOwnedCollections(String userId) {
        if (userId == null || userId.isBlank()) {
            return List.of();
        }
        return this.em.createQuery(
                        "SELECT c FROM Collection c WHERE c.userId = :userId "
                                + "ORDER BY c.createdAt DESC, c.id DESC",
                        Collection.class)
                .setParameter("userId", userId)
                .getResultList();
    }
}
