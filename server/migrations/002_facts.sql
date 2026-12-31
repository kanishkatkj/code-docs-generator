-- Each file is read by a background job: new → waiting → done or failed. Tests and empty or very long files are left out.
ALTER TABLE files
  ADD status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'waiting', 'done', 'failed', 'left out')),
  ADD summary text,
  ADD tags text[] NOT NULL DEFAULT '{}',
  -- Statements that didn't pass the checks, with the reason. Only for measuring, never shown as facts.
  ADD rejected json NOT NULL DEFAULT '[]';

CREATE TABLE facts (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  statement text NOT NULL,
  origin text NOT NULL DEFAULT 'code' CHECK (origin IN ('code', 'author'))
);
CREATE INDEX ON facts (project_id);

CREATE TABLE evidence (
  fact_id uuid NOT NULL REFERENCES facts ON DELETE CASCADE,
  file_id uuid NOT NULL REFERENCES files ON DELETE CASCADE,
  line_start int NOT NULL,
  line_end int NOT NULL CHECK (line_end >= line_start),
  quote text NOT NULL,
  PRIMARY KEY (fact_id, file_id, line_start)
);
CREATE INDEX ON evidence (file_id);

-- What the AI was used for. Kept when a project is deleted, because the money was still spent.
CREATE TABLE ai_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid REFERENCES projects ON DELETE SET NULL,
  purpose text NOT NULL,
  model text NOT NULL,
  input_tokens int NOT NULL,
  output_tokens int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON ai_calls (project_id);
