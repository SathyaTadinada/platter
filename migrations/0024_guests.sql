-- Guest picks: for an evening, whoever has the link can look through someone's records and ask for one. The
-- records are a copy sent for the session, so it doesn't matter whether there's a profile. All of it goes when
-- the session does, and the session goes with the device that opened it.
CREATE TABLE guest_sessions (
  id TEXT PRIMARY KEY, -- a fingerprint of the code in the link
  account TEXT NOT NULL UNIQUE,
  device TEXT NOT NULL REFERENCES devices (token) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX guest_sessions_expires ON guest_sessions (expires_at);
CREATE INDEX guest_sessions_device ON guest_sessions (device);

-- the records, a few hundred to a row, as JSON
CREATE TABLE guest_records (
  session TEXT NOT NULL REFERENCES guest_sessions (id) ON DELETE CASCADE,
  page INTEGER NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (session, page)
);

-- each record can be asked for once. A guest goes by a fingerprint of a random token their browser made.
CREATE TABLE guest_requests (
  session TEXT NOT NULL REFERENCES guest_sessions (id) ON DELETE CASCADE,
  record INTEGER NOT NULL,
  visitor TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting', -- then played or dismissed
  at INTEGER NOT NULL,
  PRIMARY KEY (session, record)
) WITHOUT ROWID;
