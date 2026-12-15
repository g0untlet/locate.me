--==============================================================================
-- V12__add_photo_to_positions.sql
--
-- Optional photo per position. Only the random key of the compressed JPEG pair
-- (<key>.jpg and <key>_thumb.jpg under photo.directory) is stored; null means
-- the position has no photo. Existing rows keep null and behave as before.
--==============================================================================

ALTER TABLE positions ADD COLUMN photo_key VARCHAR(36);
