--==============================================================================
-- V9__backfill_places_country_code.sql
-- Fills places.country_code (added by V8) for cache rows written before the
-- code was captured. The full Geoapify feature is already stored in raw_json,
-- so the ISO 3166-1 alpha-2 code can be recovered from there.
--
-- H2 2.4.240 has JSON_OBJECT but no JSON path functions (JSON_VALUE/JSON_QUERY
-- are not available), so the value is extracted with a regex from the raw
-- feature text. The pattern is deliberately conservative: it only matches the
-- Geoapify property key followed by exactly two ASCII letters, so missing or
-- malformed values (null, "", "deu", escaped name text) are skipped and the
-- row keeps the cached country-name fallback. Because the migration never
-- parses JSON, an invalid or truncated raw_json cannot abort startup.
--
-- Only NULL/blank codes are touched: codes already captured by
-- Places.toPlace() are never overwritten, and a second run is a no-op.
--==============================================================================

UPDATE places
   SET country_code = LOWER(REGEXP_SUBSTR(
           raw_json,
           '"country_code"\s*:\s*"([A-Za-z]{2})"',
           1, 1, NULL, 1))
 WHERE (country_code IS NULL OR country_code = '')
   AND raw_json IS NOT NULL
   AND REGEXP_LIKE(raw_json, '"country_code"\s*:\s*"[A-Za-z]{2}"');
