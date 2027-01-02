-- The sentences as the person changed them, for each section. What the AI wrote stays in content, so changes can be undone.
ALTER TABLE documents ADD edits json;

-- What only the author knows. It belongs to the project, so all documents and later versions of the code can use it.
CREATE TABLE answers (
  project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  question text NOT NULL,
  answer text NOT NULL,
  PRIMARY KEY (project_id, question)
);
