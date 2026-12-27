-- Signing in with a password alone. kept_login is the account's Discogs sign-in, locked in the browser with
-- the password, so the server can hand it to a new device but can't read it. Null unless its owner turned
-- it on. tries counts password sign-ins on tries_day (days since 1970), and goes back to 0 when one works.
ALTER TABLE accounts ADD COLUMN kept_login TEXT;
ALTER TABLE accounts ADD COLUMN tries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD COLUMN tries_day INTEGER;
