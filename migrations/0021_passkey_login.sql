-- Signing in with a passkey alone. kept_login is the account's Discogs sign-in, locked in the browser with
-- something only this passkey gives, like the password's in accounts. Null unless its owner turned it on.
ALTER TABLE passkeys ADD COLUMN kept_login TEXT;
