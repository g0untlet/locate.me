--==============================================================================
-- V10__create_share_links.sql
--
-- Short, revocable share links. A share is a frozen snapshot: the rendered
-- payload lives in this row, so a link keeps working independently of its
-- source (deleting a position does not blank a link that was already sent).
--
-- `kind` is plain text (like game_highscores.game) instead of an enum, so the
-- upcoming trip shares need no schema change: 'place' today, 'trip' later.
-- `source_id` is the id of the shared position/trip and stays NULL for a place
-- that is shared from the Locate view before it is saved; the unique constraint
-- therefore allows any number of NULL rows (H2 treats NULLs as distinct) while
-- making a re-share of the same source idempotent.
--==============================================================================

CREATE TABLE share_links (
    token      VARCHAR(32) NOT NULL,
    user_id    VARCHAR(32) NOT NULL,
    kind       VARCHAR(16) NOT NULL,
    payload    CLOB        NOT NULL,
    source_id  BIGINT,
    created_at TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    expires_at TIMESTAMP(6) WITH TIME ZONE,
    CONSTRAINT share_links_pk PRIMARY KEY (token),
    CONSTRAINT share_links_unique_source UNIQUE (user_id, kind, source_id)
);

CREATE INDEX share_links_user_created ON share_links (user_id, created_at);
