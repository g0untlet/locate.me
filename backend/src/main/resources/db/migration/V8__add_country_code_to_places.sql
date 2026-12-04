--==============================================================================
-- V8__add_country_code_to_places.sql
-- ISO 3166-1 alpha-2 country code of a cached place (Geoapify `country_code`,
-- stored lower case). It lets the anonymous world map group cities by country
-- regardless of the localized `country` name ("Germany" vs "Deutschland") and
-- localize the country label in the UI language.
--
-- Nullable on purpose: rows written before this migration keep working and are
-- filled in by their next upsert (the places cache is upserted on every fetch).
--==============================================================================

ALTER TABLE places ADD COLUMN country_code VARCHAR(2);
