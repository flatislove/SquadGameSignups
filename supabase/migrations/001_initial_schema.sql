BEGIN;

CREATE TYPE public.player_gender AS ENUM ('male', 'female', 'unknown');
CREATE TYPE public.game_status AS ENUM ('draft', 'open', 'live', 'closed', 'cancelled');
CREATE TYPE public.signup_status AS ENUM ('confirmed', 'reserve', 'cancelled');
CREATE TYPE public.payment_status AS ENUM ('unpaid', 'pending', 'approved', 'rejected');
CREATE TYPE public.match_status AS ENUM ('scheduled', 'live', 'finished');
CREATE TYPE public.announcement_status AS ENUM ('draft', 'scheduled', 'published', 'cancelled');
CREATE TYPE public.announcement_publish_mode AS ENUM ('immediate', 'scheduled');

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

CREATE TABLE public.groups (
  chat_id bigint PRIMARY KEY,
  title text NOT NULL,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TRIGGER trg_groups_updated_at
BEFORE UPDATE ON public.groups
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.venues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint REFERENCES public.groups(chat_id) ON DELETE SET NULL,
  name text NOT NULL,
  map_link text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE public.players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint REFERENCES public.groups(chat_id) ON DELETE SET NULL,
  telegram_id bigint,
  telegram_username text,
  name text NOT NULL,
  gender public.player_gender NOT NULL DEFAULT 'unknown',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE UNIQUE INDEX uq_players_chat_telegram
  ON public.players (chat_id, telegram_id)
  WHERE telegram_id IS NOT NULL;

CREATE TABLE public.player_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  mu double precision NOT NULL DEFAULT 25.0,
  sigma double precision NOT NULL DEFAULT 8.333333333333334,
  games_played integer NOT NULL DEFAULT 0 CHECK (games_played >= 0),
  wins integer NOT NULL DEFAULT 0 CHECK (wins >= 0),
  draws integer NOT NULL DEFAULT 0 CHECK (draws >= 0),
  losses integer NOT NULL DEFAULT 0 CHECK (losses >= 0),
  last_played_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_player_ratings_chat_player UNIQUE (chat_id, player_id)
);

CREATE TRIGGER trg_player_ratings_updated_at
BEFORE UPDATE ON public.player_ratings
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
  date date NOT NULL,
  start_time time without time zone NOT NULL,
  end_time time without time zone NOT NULL,
  price numeric(12, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  player_limit integer NOT NULL DEFAULT 18 CHECK (player_limit > 0),
  organizer_name text NOT NULL DEFAULT '',
  payment_details text NOT NULL DEFAULT '',
  status public.game_status NOT NULL DEFAULT 'open',
  announcement_message_id bigint,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  finished_at timestamptz,
  closed_at timestamptz,
  closed_by bigint,
  rating_recalculated boolean NOT NULL DEFAULT false,
  rating_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  chat_id bigint NOT NULL REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  target_chat_ids bigint[] NOT NULL DEFAULT '{}'::bigint[],
  status public.announcement_status NOT NULL DEFAULT 'draft',
  publish_mode public.announcement_publish_mode NOT NULL DEFAULT 'immediate',
  publish_at timestamptz,
  published_messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  payment_reminders jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by bigint,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TRIGGER trg_announcements_updated_at
BEFORE UPDATE ON public.announcements
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.signups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  signup_status public.signup_status NOT NULL DEFAULT 'confirmed',
  receipt_link text,
  payment_status public.payment_status NOT NULL DEFAULT 'unpaid',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_signups_game_player UNIQUE (game_id, player_id)
);

CREATE TRIGGER trg_signups_updated_at
BEFORE UPDATE ON public.signups
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.game_teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_game_teams_game_name UNIQUE (game_id, name),
  CONSTRAINT uq_game_teams_game_id UNIQUE (game_id, id)
);

CREATE TABLE public.game_lineups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  team_id uuid NOT NULL,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_game_lineups_game_player UNIQUE (game_id, player_id),
  CONSTRAINT fk_game_lineups_game_team FOREIGN KEY (game_id, team_id)
    REFERENCES public.game_teams(game_id, id) ON DELETE CASCADE
);

CREATE TABLE public.game_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  team_a_id uuid NOT NULL,
  team_b_id uuid NOT NULL,
  match_order integer NOT NULL DEFAULT 1 CHECK (match_order > 0),
  set_number integer NOT NULL DEFAULT 1 CHECK (set_number > 0),
  team_a_score integer NOT NULL DEFAULT 0 CHECK (team_a_score >= 0),
  team_b_score integer NOT NULL DEFAULT 0 CHECK (team_b_score >= 0),
  show_score_on_screen boolean NOT NULL DEFAULT true,
  match_status public.match_status NOT NULL DEFAULT 'scheduled',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  finished_at timestamptz,
  CONSTRAINT chk_match_different_teams CHECK (team_a_id <> team_b_id),
  CONSTRAINT fk_game_matches_team_a FOREIGN KEY (game_id, team_a_id)
    REFERENCES public.game_teams(game_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_game_matches_team_b FOREIGN KEY (game_id, team_b_id)
    REFERENCES public.game_teams(game_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.match_substitutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.game_matches(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.game_teams(id) ON DELETE CASCADE,
  set_number integer NOT NULL DEFAULT 1 CHECK (set_number > 0),
  outgoing_player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  incoming_player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT chk_sub_different_players CHECK (outgoing_player_id <> incoming_player_id)
);

CREATE TABLE public.community_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  title text NOT NULL,
  points double precision NOT NULL DEFAULT 1.0,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE public.game_action_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  game_id uuid REFERENCES public.games(id) ON DELETE CASCADE,
  match_id uuid REFERENCES public.game_matches(id) ON DELETE SET NULL,
  action_id uuid NOT NULL REFERENCES public.community_actions(id) ON DELETE RESTRICT,
  player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE public.scoreboards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_key text NOT NULL UNIQUE,
  name text NOT NULL,
  game_id uuid REFERENCES public.games(id) ON DELETE SET NULL,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TRIGGER trg_scoreboards_updated_at
BEFORE UPDATE ON public.scoreboards
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX idx_player_ratings_chat_mu
  ON public.player_ratings (chat_id, mu DESC);

CREATE INDEX idx_games_chat_status_date
  ON public.games (chat_id, status, date DESC, created_at DESC);

CREATE INDEX idx_games_venue_id
  ON public.games (venue_id);

CREATE INDEX idx_announcements_game_id
  ON public.announcements (game_id);

CREATE INDEX idx_announcements_status_publish_at
  ON public.announcements (status, publish_at);

CREATE INDEX idx_signups_game_status
  ON public.signups (game_id, signup_status);

CREATE INDEX idx_signups_game_payment_status
  ON public.signups (game_id, payment_status);

CREATE INDEX idx_signups_player_id
  ON public.signups (player_id);

CREATE INDEX idx_game_teams_game_created
  ON public.game_teams (game_id, created_at);

CREATE INDEX idx_game_lineups_game_team
  ON public.game_lineups (game_id, team_id);

CREATE INDEX idx_game_lineups_player
  ON public.game_lineups (player_id);

CREATE INDEX idx_game_matches_game_order
  ON public.game_matches (game_id, match_order, created_at);

CREATE INDEX idx_game_matches_game_status
  ON public.game_matches (game_id, match_status);

CREATE INDEX idx_match_substitutions_match
  ON public.match_substitutions (match_id, created_at);

CREATE INDEX idx_scoreboards_game_id
  ON public.scoreboards (game_id);

CREATE INDEX idx_action_logs_game_created
  ON public.game_action_logs (game_id, created_at DESC);

CREATE INDEX idx_action_logs_player_created
  ON public.game_action_logs (player_id, created_at DESC);

CREATE INDEX idx_action_logs_action_id
  ON public.game_action_logs (action_id);

COMMIT;