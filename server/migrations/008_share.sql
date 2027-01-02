-- The secret part of a link for people without an account. Empty while a document isn't shared.
-- It isn't hashed like a password, so the owner can copy the link again. Someone who can read this table can read the documents anyway.
ALTER TABLE documents ADD share_token text UNIQUE;
