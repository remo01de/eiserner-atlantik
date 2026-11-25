-- Eiserner Atlantik – Datenbankschema (PRD 6.2), idempotent.

CREATE TABLE IF NOT EXISTS captains (
    id SERIAL PRIMARY KEY,
    name VARCHAR(64) NOT NULL,
    rank VARCHAR(32) DEFAULT 'Oberleutnant zur See',
    total_brt BIGINT DEFAULT 0,
    patrols_completed INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW()
);
-- Ergänzung zum PRD: Kapitäne werden über den Namen identifiziert (API nutzt captainName)
CREATE UNIQUE INDEX IF NOT EXISTS captains_name_key ON captains (name);

CREATE TABLE IF NOT EXISTS savegames (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    captain_id INT REFERENCES captains(id) ON DELETE CASCADE,
    patrol_number INT NOT NULL,
    marine_grid VARCHAR(10) NOT NULL,
    state_json JSONB NOT NULL,
    updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS savegames_captain_idx ON savegames (captain_id, updated_at);

CREATE TABLE IF NOT EXISTS sunk_ships_leaderboard (
    id SERIAL PRIMARY KEY,
    captain_name VARCHAR(64) NOT NULL,
    ship_name VARCHAR(100) NOT NULL,
    ship_type VARCHAR(50) NOT NULL,
    brt INT NOT NULL,
    marine_grid VARCHAR(10) NOT NULL,
    sunk_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sunk_captain_idx ON sunk_ships_leaderboard (captain_name);
