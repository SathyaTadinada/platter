-- One stylus for the people in a household who share a turntable. A row means they've turned it on. days is
-- JSON, the seconds and plays on each day, and says nothing about which records. fitted and lifespan are the
-- same on every row in a household.
CREATE TABLE household_stylus (
  account TEXT PRIMARY KEY,
  days TEXT NOT NULL,
  fitted INTEGER,
  lifespan INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) WITHOUT ROWID;
