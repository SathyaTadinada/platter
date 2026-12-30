-- Records on someone's wantlist that a visitor to their profile has said they're getting. The visitor has no
-- account and goes by a token their browser keeps, of which this is only a fingerprint, different for each
-- profile. Off until the profile's owner turns it on.
ALTER TABLE profiles ADD COLUMN gifts INTEGER NOT NULL DEFAULT 0;

CREATE TABLE gifts (
  account TEXT NOT NULL, -- whose wantlist
  release_id INTEGER NOT NULL,
  visitor TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (account, release_id)
) WITHOUT ROWID;
CREATE INDEX gifts_expires ON gifts (expires_at);
