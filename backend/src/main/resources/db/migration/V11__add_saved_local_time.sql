--==============================================================================
-- V11__add_saved_local_time.sql
--
-- The wall-clock time at the place when the position was saved. `timestamp` is
-- an absolute instant (UTC) and cannot say what time it was at the location, so
-- a position saved in another timezone rendered the viewer's clock in History
-- (and could land on the wrong calendar day).
--
-- Nullable on purpose: rows saved before this migration have no local time and
-- keep the previous behaviour (the viewer's timezone), while new rows carry the
-- device clock supplied by the client.
--==============================================================================

ALTER TABLE positions ADD COLUMN saved_local_time TIMESTAMP(6);
