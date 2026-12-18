CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'participant' CHECK (role IN ('admin', 'participant')),
  suit_color TEXT NOT NULL DEFAULT 'cyan',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  scoring_mode TEXT NOT NULL DEFAULT 'dynamic' CHECK (scoring_mode IN ('dynamic', 'fixed')),
  theme_color TEXT NOT NULL DEFAULT '#5CE1E6',
  banner_motif TEXT NOT NULL DEFAULT 'skeld',
  max_team_size INTEGER NOT NULL DEFAULT 4 CHECK (max_team_size >= 1 AND max_team_size <= 20),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_time > start_time)
);

CREATE TABLE IF NOT EXISTS teams (
  id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  invite_code TEXT NOT NULL,
  suit_color TEXT NOT NULL DEFAULT 'red',
  is_solo BOOLEAN NOT NULL DEFAULT FALSE,
  captain_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, name),
  UNIQUE (event_id, invite_code)
);

CREATE TABLE IF NOT EXISTS team_members (
  id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS challenges (
  id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Web', 'Crypto', 'Pwn', 'Forensics', 'Misc')),
  difficulty TEXT NOT NULL DEFAULT 'Medium' CHECK (difficulty IN ('Easy', 'Medium', 'Hard')),
  base_points INTEGER NOT NULL CHECK (base_points > 0),
  min_points INTEGER NOT NULL CHECK (min_points > 0),
  decay INTEGER NOT NULL DEFAULT 10 CHECK (decay >= 1),
  flag_mode TEXT NOT NULL DEFAULT 'static' CHECK (flag_mode IN ('static', 'dynamic')),
  flag_salt TEXT NOT NULL,
  flag_hash TEXT NOT NULL,
  dynamic_prefix TEXT NOT NULL DEFAULT 'CTF{',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (min_points <= base_points)
);

CREATE TABLE IF NOT EXISTS challenge_attachments (
  id UUID PRIMARY KEY,
  challenge_id UUID NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  sha256 TEXT NOT NULL,
  file_data BYTEA,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE challenge_attachments ADD COLUMN IF NOT EXISTS file_data BYTEA;

CREATE TABLE IF NOT EXISTS submissions (
  id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  challenge_id UUID NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  submitted_preview TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('correct', 'incorrect', 'already_solved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS solves (
  id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  challenge_id UUID NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_first_blood BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (challenge_id, team_id)
);

CREATE INDEX IF NOT EXISTS idx_challenges_event ON challenges (event_id);
CREATE INDEX IF NOT EXISTS idx_teams_event ON teams (event_id);
CREATE INDEX IF NOT EXISTS idx_team_members_team ON team_members (team_id);
CREATE INDEX IF NOT EXISTS idx_team_members_user ON team_members (user_id);
CREATE INDEX IF NOT EXISTS idx_submissions_event_created ON submissions (event_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_solves_event_created ON solves (event_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_solves_team ON solves (team_id);
CREATE INDEX IF NOT EXISTS idx_solves_challenge ON solves (challenge_id);
