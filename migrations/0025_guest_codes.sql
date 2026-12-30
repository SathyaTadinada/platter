-- A code for guest picks that stays the same, to print. It only opens anything while a session is on, whichever
-- one that is, until it's replaced. id is a fingerprint, to find it by, and code is encrypted, to print it again.
CREATE TABLE guest_codes (
  account TEXT PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL
) WITHOUT ROWID;

-- once all the records are there, since a guest with a printed code could come in before that
ALTER TABLE guest_sessions ADD COLUMN ready INTEGER NOT NULL DEFAULT 0;
