-- Old invitations are looked for whenever an app checks on its household, which without this read all of them
CREATE INDEX household_invites_created ON household_invites (created_at);
