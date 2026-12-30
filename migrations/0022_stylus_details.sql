-- The rest of a shared stylus, the same on every row in a household like the date and lifespan: JSON with its
-- model, what it cost and in which currency, and the ones before it.
ALTER TABLE household_stylus ADD COLUMN details TEXT NOT NULL DEFAULT '{}';
