-- ============================================================================
-- СОЗДАНИЕ ОПТИМИЗИРОВАННОЙ СХЕМЫ БД (Supabase / PostgreSQL)
-- ============================================================================

BEGIN;

-- 1. ENUM-типы для фиксированных статусов и значений
CREATE TYPE public.player_gender AS ENUM ('male', 'female', 'unknown');
CREATE TYPE public.game_status AS ENUM ('draft', 'active', 'finished', 'cancelled');
CREATE TYPE public.signup_status AS ENUM ('confirmed', 'reserve', 'cancelled');
CREATE TYPE public.payment_status AS ENUM ('unpaid', 'pending', 'approved', 'rejected');
CREATE TYPE public.match_status AS ENUM ('pending', 'live', 'finished');

-- 2. Функция автообновления updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

-- 3. Группы Telegram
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

-- 4. Площадки / залы (единый источник названия и ссылки на карту)
CREATE TABLE public.venues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint REFERENCES public.groups(chat_id) ON DELETE SET NULL,
  name text NOT NULL,
  map_link text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 5. Игроки
CREATE TABLE public.players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint REFERENCES public.groups(chat_id) ON DELETE SET NULL,
  telegram_id bigint,
  telegram_username text,
  name text NOT NULL,
  gender public.player_gender NOT NULL DEFAULT 'unknown',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_players_chat_telegram UNIQUE NULLS NOT DISTINCT (chat_id, telegram_id)
);

-- 6. Игровой день / анонс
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
  status public.game_status NOT NULL DEFAULT 'active',
  announcement_message_id bigint,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  finished_at timestamptz
);

-- 7. Записи игроков на игровой день и статус оплаты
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

-- 8. Команды внутри игрового дня
CREATE TABLE public.game_teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_game_teams_game_name UNIQUE (game_id, name),
  CONSTRAINT uq_game_teams_game_id UNIQUE (game_id, id)
);

-- 9. Постоянные составы команд на игровой день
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

-- 10. Матчи между командами в рамках игрового дня
CREATE TABLE public.game_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  team_a_id uuid NOT NULL,
  team_b_id uuid NOT NULL,
  match_order integer NOT NULL DEFAULT 1 CHECK (match_order > 0),
  set_number integer NOT NULL DEFAULT 1 CHECK (set_number > 0),
  team_a_score integer NOT NULL DEFAULT 0 CHECK (team_a_score >= 0),
  team_b_score integer NOT NULL DEFAULT 0 CHECK (team_b_score >= 0),
  match_status public.match_status NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  finished_at timestamptz,
  CONSTRAINT chk_match_different_teams CHECK (team_a_id <> team_b_id),
  CONSTRAINT fk_game_matches_team_a FOREIGN KEY (game_id, team_a_id)
    REFERENCES public.game_teams(game_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_game_matches_team_b FOREIGN KEY (game_id, team_b_id)
    REFERENCES public.game_teams(game_id, id) ON DELETE RESTRICT
);

-- 11. Замены в конкретном матче
CREATE TABLE public.match_substitutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.game_matches(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.game_teams(id) ON DELETE CASCADE,
  outgoing_player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  incoming_player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT chk_sub_different_players CHECK (outgoing_player_id <> incoming_player_id)
);

-- 12. Справочник активностей сообщества
CREATE TABLE public.community_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  title text NOT NULL,
  points double precision NOT NULL DEFAULT 1.0,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 13. Лог выполненных активностей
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

-- 14. Электронные табло ESP32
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

-- ============================================================================
-- ИНДЕКСЫ ПОД ОСНОВНЫЕ ЗАПРОСЫ
-- ============================================================================

CREATE INDEX idx_games_chat_status_date
  ON public.games (chat_id, status, date DESC, created_at DESC);

CREATE INDEX idx_games_venue_id
  ON public.games (venue_id);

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