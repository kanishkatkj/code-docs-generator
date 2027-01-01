-- The README, the architecture overview and the handover guide.
ALTER TABLE documents DROP CONSTRAINT documents_kind_check;
ALTER TABLE documents ADD CONSTRAINT documents_kind_check CHECK (kind IN ('summary', 'report', 'paper', 'readme', 'architecture', 'handover'));
