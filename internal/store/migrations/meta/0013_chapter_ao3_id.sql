-- Chapter reads by AO3 chapter ID (Part 4 stage 16c). Opening a pasted /chapters/<id> link
-- finds the stored chapter, and so its work, by AO3's chapter ID. A chapter whose ID isn't
-- known is stored with 0, so the index is partial on known IDs.

CREATE INDEX chapters_chapter_id ON chapters (chapter_id) WHERE chapter_id > 0;
