-- Who runs the household: 1 once it's been handed to them. Until then, and if they leave, it's whoever
-- has been in it longest.
ALTER TABLE household_members ADD COLUMN owner INTEGER NOT NULL DEFAULT 0;
