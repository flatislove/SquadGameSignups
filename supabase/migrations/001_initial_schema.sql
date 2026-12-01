BEGIN;

-- =========================================================================
-- 1. ENUM TYPES (IDEMPOTENT)
-- =========================================================================
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'player_gender') THEN
        CREATE TYPE public.player_gender AS ENUM ('male', 'female', 'unknown');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'game_status') THEN
        CREATE TYPE public.game_status AS ENUM ('draft', 'scheduled', 'open', 'live', 'closed', 'cancelled');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'signup_status') THEN
        CREATE TYPE public.signup_status AS ENUM ('confirmed', 'reserve', 'cancelled');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_status') THEN
        CREATE TYPE public.payment_status AS ENUM ('unpaid', 'pending', 'approved', 'rejected');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'match_status') THEN
        CREATE TYPE public.match_status AS ENUM ('scheduled', 'live', 'finished');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'announcement_status') THEN
        CREATE TYPE public.announcement_status AS ENUM ('draft', 'scheduled', 'published', 'cancelled');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'announcement_publish_mode') THEN
        CREATE TYPE public.announcement_publish_mode AS ENUM ('immediate', 'scheduled');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'receipt_verify_status') THEN
        CREATE TYPE public.receipt_verify_status AS ENUM ('accepted', 'rejected', 'pending_review');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'deposit_txn_type') THEN
        CREATE TYPE public.deposit_txn_type AS ENUM ('deposit', 'game_charge', 'refund', 'adjustment');
    END IF;
END
$$;

-- ALTER TYPE ... ADD VALUE нельзя выполнять внутри блока транзакции с новым значением до COMMIT в старых версиях PG,
-- поэтому делаем это в отдельном DO-блоке с проверкой pg_enum.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'game_status'
    ) AND NOT EXISTS (
        SELECT 1
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'game_status' AND e.enumlabel = 'scheduled'
    ) THEN
        ALTER TYPE public.game_status ADD VALUE 'scheduled' BEFORE 'open';
    END IF;
END
$$;

-- =========================================================================
-- 2. COMMON TRIGGER FUNCTION
-- =========================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

-- =========================================================================
-- 3. GROUPS, ROLES & USE_SCOREBOARD SETTING
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.groups (
  chat_id bigint PRIMARY KEY,
  title text NOT NULL,
  owner_id bigint,
  settings jsonb NOT NULL DEFAULT '{"use_scoreboard": false}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS owner_id bigint,
  ALTER COLUMN settings SET DEFAULT '{"use_scoreboard": false}'::jsonb;

UPDATE public.groups
SET settings = jsonb_set(
  COALESCE(settings, '{}'::jsonb),
  '{use_scoreboard}',
  COALESCE(settings->'use_scoreboard', 'false'::jsonb),
  true
)
WHERE settings IS NULL OR NOT (settings ? 'use_scoreboard');

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_groups_updated_at') THEN
        CREATE TRIGGER trg_groups_updated_at
        BEFORE UPDATE ON public.groups
        FOR EACH ROW
        EXECUTE FUNCTION public.set_updated_at();
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.chat_user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  user_id bigint NOT NULL,
  role text NOT NULL DEFAULT 'player',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_chat_user_roles_chat_user_role UNIQUE (chat_id, user_id, role)
);

CREATE INDEX IF NOT EXISTS idx_chat_user_roles_user
  ON public.chat_user_roles (user_id);

CREATE INDEX IF NOT EXISTS idx_chat_user_roles_chat
  ON public.chat_user_roles (chat_id);

-- =========================================================================
-- 4. VENUES, PLAYERS & RATINGS
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.venues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint REFERENCES public.groups(chat_id) ON DELETE SET NULL,
  name text NOT NULL,
  map_link text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint REFERENCES public.groups(chat_id) ON DELETE SET NULL,
  telegram_id bigint,
  telegram_username text,
  name text NOT NULL,
  gender public.player_gender NOT NULL DEFAULT 'unknown',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_players_chat_telegram
  ON public.players (chat_id, telegram_id)
  WHERE telegram_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.player_ratings (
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

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_player_ratings_updated_at') THEN
        CREATE TRIGGER trg_player_ratings_updated_at
        BEFORE UPDATE ON public.player_ratings
        FOR EACH ROW
        EXECUTE FUNCTION public.set_updated_at();
    END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_player_ratings_chat_mu
  ON public.player_ratings (chat_id, mu DESC);

-- =========================================================================
-- 5. GAMES, ANNOUNCEMENTS & SIGNUPS
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
  date date NOT NULL,
  start_time time without time zone NOT NULL,
  end_time time without time zone NOT NULL,
  price numeric(12, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  entry_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (entry_fee >= 0),
  player_limit integer NOT NULL DEFAULT 18 CHECK (player_limit > 0),
  organizer_name text NOT NULL DEFAULT '',
  payment_details text NOT NULL DEFAULT '',
  status public.game_status NOT NULL DEFAULT 'open',
  publish_at timestamptz,
  scheduled_at timestamptz,
  announcement_message_id bigint,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  finished_at timestamptz,
  closed_at timestamptz,
  closed_by bigint,
  is_editing_closed boolean NOT NULL DEFAULT false,
  rating_recalculated boolean NOT NULL DEFAULT false,
  rating_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.games
  ADD COLUMN IF NOT EXISTS entry_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (entry_fee >= 0),
  ADD COLUMN IF NOT EXISTS publish_at timestamptz,
  ADD COLUMN IF NOT EXISTS scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_by bigint,
  ADD COLUMN IF NOT EXISTS is_editing_closed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rating_recalculated boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rating_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

UPDATE public.games
SET entry_fee = price
WHERE entry_fee = 0 AND price IS NOT NULL AND price > 0;

CREATE INDEX IF NOT EXISTS idx_games_chat_status_date
  ON public.games (chat_id, status, date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_games_venue_id
  ON public.games (venue_id);

CREATE INDEX IF NOT EXISTS idx_games_chat_status_closed_at
  ON public.games (chat_id, status, closed_at);

CREATE TABLE IF NOT EXISTS public.announcements (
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

ALTER TABLE public.announcements
  ADD COLUMN IF NOT EXISTS target_chat_ids bigint[] NOT NULL DEFAULT '{}'::bigint[],
  ADD COLUMN IF NOT EXISTS status public.announcement_status NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS publish_mode public.announcement_publish_mode NOT NULL DEFAULT 'immediate',
  ADD COLUMN IF NOT EXISTS publish_at timestamptz,
  ADD COLUMN IF NOT EXISTS published_messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS payment_reminders jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS created_by bigint;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_announcements_updated_at') THEN
        CREATE TRIGGER trg_announcements_updated_at
        BEFORE UPDATE ON public.announcements
        FOR EACH ROW
        EXECUTE FUNCTION public.set_updated_at();
    END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_announcements_game_id
  ON public.announcements (game_id);

CREATE INDEX IF NOT EXISTS idx_announcements_status_publish_at
  ON public.announcements (status, publish_at);

CREATE TABLE IF NOT EXISTS public.signups (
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

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_signups_updated_at') THEN
        CREATE TRIGGER trg_signups_updated_at
        BEFORE UPDATE ON public.signups
        FOR EACH ROW
        EXECUTE FUNCTION public.set_updated_at();
    END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_signups_game_status
  ON public.signups (game_id, signup_status);

CREATE INDEX IF NOT EXISTS idx_signups_game_payment_status
  ON public.signups (game_id, payment_status);

CREATE INDEX IF NOT EXISTS idx_signups_player_id
  ON public.signups (player_id);

-- =========================================================================
-- 6. TEAMS, LINEUPS, MATCHES, SUBSTITUTIONS & COMMUNITY ACTIONS
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.game_teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_game_teams_game_name UNIQUE (game_id, name),
  CONSTRAINT uq_game_teams_game_id UNIQUE (game_id, id)
);

CREATE INDEX IF NOT EXISTS idx_game_teams_game_created
  ON public.game_teams (game_id, created_at);

CREATE TABLE IF NOT EXISTS public.game_lineups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  team_id uuid NOT NULL,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_game_lineups_game_player UNIQUE (game_id, player_id),
  CONSTRAINT fk_game_lineups_game_team FOREIGN KEY (game_id, team_id)
    REFERENCES public.game_teams(game_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_game_lineups_game_team
  ON public.game_lineups (game_id, team_id);

CREATE INDEX IF NOT EXISTS idx_game_lineups_player
  ON public.game_lineups (player_id);

CREATE TABLE IF NOT EXISTS public.game_matches (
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
  rating_recalculated boolean NOT NULL DEFAULT false,
  rating_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  finished_at timestamptz,
  CONSTRAINT chk_match_different_teams CHECK (team_a_id <> team_b_id),
  CONSTRAINT fk_game_matches_team_a FOREIGN KEY (game_id, team_a_id)
    REFERENCES public.game_teams(game_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_game_matches_team_b FOREIGN KEY (game_id, team_b_id)
    REFERENCES public.game_teams(game_id, id) ON DELETE RESTRICT
);

ALTER TABLE public.game_matches
  ADD COLUMN IF NOT EXISTS match_status public.match_status NOT NULL DEFAULT 'scheduled',
  ADD COLUMN IF NOT EXISTS finished_at timestamptz,
  ADD COLUMN IF NOT EXISTS rating_recalculated boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rating_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_game_matches_game_order
  ON public.game_matches (game_id, match_order, created_at);

CREATE INDEX IF NOT EXISTS idx_game_matches_game_status
  ON public.game_matches (game_id, match_status);

CREATE TABLE IF NOT EXISTS public.match_substitutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.game_matches(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.game_teams(id) ON DELETE CASCADE,
  set_number integer NOT NULL DEFAULT 1 CHECK (set_number > 0),
  outgoing_player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  incoming_player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT chk_sub_different_players CHECK (outgoing_player_id <> incoming_player_id)
);

CREATE INDEX IF NOT EXISTS idx_match_substitutions_match
  ON public.match_substitutions (match_id, created_at);

CREATE TABLE IF NOT EXISTS public.community_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  title text NOT NULL,
  points double precision NOT NULL DEFAULT 1.0,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.game_action_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  game_id uuid REFERENCES public.games(id) ON DELETE CASCADE,
  match_id uuid REFERENCES public.game_matches(id) ON DELETE SET NULL,
  action_id uuid NOT NULL REFERENCES public.community_actions(id) ON DELETE RESTRICT,
  player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_action_logs_game_created
  ON public.game_action_logs (game_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_action_logs_player_created
  ON public.game_action_logs (player_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_action_logs_action_id
  ON public.game_action_logs (action_id);

-- =========================================================================
-- 7. SCOREBOARDS (GROUP-AGNOSTIC, BOUND TO GAME OR FREE)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.scoreboards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  device_key text,
  device_key_hash text,
  is_enabled boolean NOT NULL DEFAULT true,
  active_game_id uuid REFERENCES public.games(id) ON DELETE SET NULL,
  game_id uuid REFERENCES public.games(id) ON DELETE SET NULL,
  connect_password_hash text,
  password_enabled boolean NOT NULL DEFAULT false,
  last_seen_at timestamptz,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.scoreboards
  ADD COLUMN IF NOT EXISTS device_key text,
  ADD COLUMN IF NOT EXISTS device_key_hash text,
  ADD COLUMN IF NOT EXISTS is_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS active_game_id uuid REFERENCES public.games(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS game_id uuid REFERENCES public.games(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS connect_password_hash text,
  ADD COLUMN IF NOT EXISTS password_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz,
  ADD COLUMN IF NOT EXISTS version bigint NOT NULL DEFAULT 0;

UPDATE public.scoreboards
SET active_game_id = game_id
WHERE active_game_id IS NULL AND game_id IS NOT NULL;

UPDATE public.scoreboards
SET game_id = active_game_id
WHERE game_id IS NULL AND active_game_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_scoreboards_device_key
  ON public.scoreboards (device_key)
  WHERE device_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_scoreboards_device_key_hash
  ON public.scoreboards (device_key_hash)
  WHERE device_key_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_scoreboards_active_game_id
  ON public.scoreboards (active_game_id);

CREATE INDEX IF NOT EXISTS idx_scoreboards_game_id
  ON public.scoreboards (game_id);

CREATE INDEX IF NOT EXISTS idx_scoreboards_last_seen_at
  ON public.scoreboards (last_seen_at DESC);

CREATE OR REPLACE FUNCTION public.sync_scoreboard_game_refs()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.active_game_id IS DISTINCT FROM OLD.active_game_id THEN
    NEW.game_id := NEW.active_game_id;
  ELSIF NEW.game_id IS DISTINCT FROM OLD.game_id THEN
    NEW.active_game_id := NEW.game_id;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_scoreboards_sync_game_refs') THEN
        CREATE TRIGGER trg_scoreboards_sync_game_refs
        BEFORE UPDATE ON public.scoreboards
        FOR EACH ROW
        EXECUTE FUNCTION public.sync_scoreboard_game_refs();
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_scoreboards_updated_at') THEN
        CREATE TRIGGER trg_scoreboards_updated_at
        BEFORE UPDATE ON public.scoreboards
        FOR EACH ROW
        EXECUTE FUNCTION public.set_updated_at();
    END IF;
END
$$;

-- =========================================================================
-- 8. RATING SNAPSHOTS, GROUP DEPOSITS, RECEIPTS & LEDGER
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.game_day_rating_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  chat_id bigint REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  mu double precision NOT NULL DEFAULT 25.0,
  sigma double precision NOT NULL DEFAULT 8.333333333333334,
  games_played integer NOT NULL DEFAULT 0,
  wins integer NOT NULL DEFAULT 0,
  player_rating_row jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_game_day_rating_snapshots_game_player UNIQUE (game_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_game_day_rating_snapshots_game
  ON public.game_day_rating_snapshots (game_id);

CREATE INDEX IF NOT EXISTS idx_game_day_rating_snapshots_chat_player
  ON public.game_day_rating_snapshots (chat_id, player_id);

CREATE TABLE IF NOT EXISTS public.player_group_deposits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  balance numeric(12, 2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_player_group_deposits UNIQUE (chat_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_player_group_deposits_chat_player
  ON public.player_group_deposits (chat_id, player_id);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_player_group_deposits_updated_at') THEN
        CREATE TRIGGER trg_player_group_deposits_updated_at
        BEFORE UPDATE ON public.player_group_deposits
        FOR EACH ROW
        EXECUTE FUNCTION public.set_updated_at();
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.receipt_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
  game_id uuid REFERENCES public.games(id) ON DELETE SET NULL,
  receipt_number text NOT NULL,
  recipient text NOT NULL DEFAULT '',
  amount numeric(12, 2) NOT NULL DEFAULT 0,
  paid_at timestamptz,
  status public.receipt_verify_status NOT NULL DEFAULT 'accepted',
  raw_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_receipt_verifications_chat_number UNIQUE (chat_id, receipt_number)
);

CREATE INDEX IF NOT EXISTS idx_receipt_verifications_chat_player
  ON public.receipt_verifications (chat_id, player_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.deposit_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  amount numeric(12, 2) NOT NULL,
  balance_after numeric(12, 2) NOT NULL,
  type text NOT NULL DEFAULT 'deposit',
  txn_type public.deposit_txn_type NOT NULL DEFAULT 'deposit',
  game_id uuid REFERENCES public.games(id) ON DELETE SET NULL,
  signup_id uuid REFERENCES public.signups(id) ON DELETE SET NULL,
  receipt_id uuid REFERENCES public.receipt_verifications(id) ON DELETE SET NULL,
  receipt_verification_id uuid REFERENCES public.receipt_verifications(id) ON DELETE SET NULL,
  comment text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.deposit_transactions
  ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'deposit',
  ADD COLUMN IF NOT EXISTS txn_type public.deposit_txn_type NOT NULL DEFAULT 'deposit',
  ADD COLUMN IF NOT EXISTS signup_id uuid REFERENCES public.signups(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS receipt_id uuid REFERENCES public.receipt_verifications(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS receipt_verification_id uuid REFERENCES public.receipt_verifications(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS comment text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.sync_deposit_tx_compat_cols()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.type IS NULL OR NEW.type = '' THEN
    NEW.type := COALESCE(NEW.txn_type::text, 'deposit');
  END IF;

  IF NEW.txn_type IS NULL THEN
    BEGIN
      NEW.txn_type := NEW.type::public.deposit_txn_type;
    EXCEPTION WHEN invalid_text_representation THEN
      NEW.txn_type := 'adjustment'::public.deposit_txn_type;
    END;
  END IF;

  IF NEW.receipt_verification_id IS NULL AND NEW.receipt_id IS NOT NULL THEN
    NEW.receipt_verification_id := NEW.receipt_id;
  ELSIF NEW.receipt_id IS NULL AND NEW.receipt_verification_id IS NOT NULL THEN
    NEW.receipt_id := NEW.receipt_verification_id;
  END IF;

  IF (NEW.notes IS NULL OR NEW.notes = '') AND NEW.comment IS NOT NULL THEN
    NEW.notes := NEW.comment;
  ELSIF (NEW.comment IS NULL OR NEW.comment = '') AND NEW.notes IS NOT NULL THEN
    NEW.comment := NEW.notes;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_deposit_tx_compat_cols') THEN
        CREATE TRIGGER trg_deposit_tx_compat_cols
        BEFORE INSERT OR UPDATE ON public.deposit_transactions
        FOR EACH ROW
        EXECUTE FUNCTION public.sync_deposit_tx_compat_cols();
    END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_deposit_transactions_chat_player
  ON public.deposit_transactions (chat_id, player_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_deposit_transactions_signup
  ON public.deposit_transactions (signup_id)
  WHERE signup_id IS NOT NULL;

-- =========================================================================
-- 9. GRANTS & RLS FOR SUPABASE / POSTGREST
-- =========================================================================
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT USAGE ON SCHEMA public TO service_role;
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public
            GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public
            GRANT USAGE, SELECT ON SEQUENCES TO service_role;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT USAGE ON SCHEMA public TO authenticated;
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        GRANT USAGE ON SCHEMA public TO anon;
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon;
        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon;
    END IF;
END
$$;

-- На случай если на какой-то таблице включён RLS без политик:
-- бэкенд работает через серверный ключ (service_role), но если используется anon/authenticated
-- или RLS включён по умолчанию в Supabase, приводим политики в предсказуемое состояние.
DO $$
DECLARE
    tbl text;
    tables_arr text[] := ARRAY[
        'groups',
        'chat_user_roles',
        'venues',
        'players',
        'player_ratings',
        'games',
        'announcements',
        'signups',
        'game_teams',
        'game_lineups',
        'game_matches',
        'match_substitutions',
        'community_actions',
        'game_action_logs',
        'scoreboards',
        'game_day_rating_snapshots',
        'player_group_deposits',
        'receipt_verifications',
        'deposit_transactions'
    ];
BEGIN
    FOREACH tbl IN ARRAY tables_arr
    LOOP
        IF to_regclass('public.' || tbl) IS NOT NULL THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
            EXECUTE format('DROP POLICY IF EXISTS allow_all_backend ON public.%I', tbl);
            EXECUTE format(
                'CREATE POLICY allow_all_backend ON public.%I FOR ALL TO public USING (true) WITH CHECK (true)',
                tbl
            );
        END IF;
    END LOOP;
END
$$;

COMMIT;

NOTIFY pgrst, 'reload schema';