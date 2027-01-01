-- Summaries and reports, each for one kind of reader. They belong to one version of the code.
-- A background job writes them: waiting → done or failed. The content is always read as a whole.
CREATE TABLE documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id uuid NOT NULL REFERENCES snapshots ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('summary', 'report')),
  reader text NOT NULL,
  -- The reader in the user's own words. Empty for the ready-made ones.
  about text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'done', 'failed')),
  content json,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (snapshot_id, kind, reader, about)
);
