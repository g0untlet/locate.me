//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
/**
 * The Collections Business Component owns named, user-curated groups of saved
 * positions (a trip, "best photo spots", …). Membership is a join table, so a
 * position keeps its tag and can belong to any number of collections; deleting
 * a collection never deletes the positions it grouped.
 */
package net.gauntlet.locate.me.collections;
