-- Households: people who live together and see each other's collections. Everyone keeps their own
-- Discogs collection. What each one shares is a copy their devices send, only while there's someone
-- in the household to see it.

-- One household each. Whoever has been in it longest can remove the others.
CREATE TABLE household_members (
  account TEXT PRIMARY KEY,
  household TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0, -- goes up with everything they send
  records INTEGER NOT NULL DEFAULT 0,
  picture TEXT,
  published_at INTEGER
) WITHOUT ROWID;
CREATE INDEX household_members_household ON household_members (household);

CREATE TABLE household_invites (
  household TEXT NOT NULL,
  account TEXT NOT NULL,
  invited_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (household, account)
) WITHOUT ROWID;
CREATE INDEX household_invites_account ON household_invites (account);

-- What someone shares about each copy (as on a profile), and the crates they keep to themselves.
-- Apart from the membership, so it can be chosen before joining.
CREATE TABLE household_sharing (
  account TEXT PRIMARY KEY,
  details TEXT NOT NULL DEFAULT '[]',
  hidden_crates TEXT NOT NULL DEFAULT '[]'
) WITHOUT ROWID;

-- One row per record. value is JSON, and null once the record is gone, so other devices hear about it.
CREATE TABLE household_rows (
  account TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT,
  seq INTEGER NOT NULL,
  PRIMARY KEY (account, key)
) WITHOUT ROWID;
CREATE INDEX household_rows_seq ON household_rows (account, seq);
