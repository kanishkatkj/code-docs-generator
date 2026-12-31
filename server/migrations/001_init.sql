CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  github_id bigint NOT NULL UNIQUE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON sessions (user_id);

CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  name text NOT NULL,
  origin text NOT NULL CHECK (origin IN ('github', 'zip')),
  repo text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON projects (user_id);

-- One version of a project's code. The map is always read as a whole, so it stays in one piece.
-- json and not jsonb, because jsonb refuses some characters that code can contain.
CREATE TABLE snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  commit_sha text,
  map json NOT NULL,
  skipped json NOT NULL,
  hidden json NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON snapshots (project_id, created_at);

CREATE TABLE files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id uuid NOT NULL REFERENCES snapshots ON DELETE CASCADE,
  path text NOT NULL,
  content_hash text NOT NULL,
  content text NOT NULL,
  UNIQUE (snapshot_id, path)
);
