-- There are three kinds of people now: with GitHub, with an email and password, and guests.
-- Guests have no account. They and their projects are deleted after guest_until.
ALTER TABLE users
  ALTER COLUMN github_id DROP NOT NULL,
  ADD COLUMN email text UNIQUE,
  ADD COLUMN password_hash text,
  ADD COLUMN guest_until timestamptz,
  ADD CONSTRAINT users_kind CHECK (num_nonnulls(github_id, email, guest_until) = 1 AND (email IS NULL) = (password_hash IS NULL));

ALTER TABLE projects DROP CONSTRAINT projects_origin_check;
ALTER TABLE projects ADD CONSTRAINT projects_origin_check CHECK (origin IN ('github', 'zip', 'folder'));
