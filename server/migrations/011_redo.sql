-- One section that is being written again, with what it should be about: waiting → done, nothing (no better text was found) or failed.
-- The rest of the document stays readable in the meantime, so this has its own status.
ALTER TABLE documents ADD redo json;
-- The content and the edits from before, until the person keeps the new text or changes it.
ALTER TABLE documents ADD before json;
