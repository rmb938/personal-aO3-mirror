-- Unfollowed works (Part 4 stage 17a-1). A work in no source is "unfollowed": nothing fetches
-- it automatically any more, but the mirror keeps it. unfollowed_at is when it last became so
-- (its last source_works row went, or it was stored with none), and 0 while a source follows
-- it. The store keeps it in step with source_works on every insert and delete (sources.go).
--
-- Works already in no source get the migration time. The index serves the unfollowed filter
-- and the sort by unfollowed_at, which walks it like the other sorts (the rowid breaks ties).

ALTER TABLE works ADD COLUMN unfollowed_at INTEGER NOT NULL DEFAULT 0;

UPDATE works SET unfollowed_at = unixepoch()
WHERE NOT EXISTS (SELECT 1 FROM source_works sw WHERE sw.work_id = works.id);

CREATE INDEX works_unfollowed ON works (unfollowed_at);
