BEGIN;

-- ============================================================================
-- 1. EXTENSIONS & ENUM TYPES
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'player_gender') THEN
        CREATE TYPE public.player_gender AS ENUM ('male', 'female', 'unknown');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'community_role') THEN
        CREATE TYPE public.community_role AS ENUM ('owner', 'admin', 'moderator', 'member', 'guest');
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
        CREATE TYPE public.match_status AS ENUM ('pending', 'scheduled', 'live', 'finished');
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

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'outbox_status') THEN
        CREATE TYPE public.outbox_status AS ENUM ('pending', 'processing', 'sent', 'failed');
    END IF;
END
$$;

-- ============================================================================
-- 2. SHARED TRIGGER FUNCTION
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = timezone('utc'::text, now());
    RETURN NEW;
END;
$$;

-- ============================================================================
-- 3. USERS, COMMUNITIES, MEMBERSHIPS & VENUES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.users (
    id bigserial PRIMARY KEY,
    telegram_id bigint NOT NULL,
    username text,
    first_name text,
    last_name text,
    full_name text,
    is_superuser boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_users_telegram_id UNIQUE (telegram_id)
);

CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.communities (
    id bigserial PRIMARY KEY,
    chat_id bigint NOT NULL,
    chat_type text NOT NULL DEFAULT 'group',
    title text NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    owner_user_id bigint REFERENCES public.users(id) ON DELETE SET NULL,
    default_player_limit integer NOT NULL DEFAULT 18 CHECK (default_player_limit > 0),
    default_start_time time without time zone,
    default_venue_id uuid,
    scoreboard_enabled boolean NOT NULL DEFAULT false,
    game_day_weekday smallint CHECK (game_day_weekday BETWEEN 0 AND 6),
    announcement_organizer text NOT NULL DEFAULT '',
    announcement_requisites text NOT NULL DEFAULT '',
    announcement_reminder_at timestamptz,
    settings jsonb NOT NULL DEFAULT '{"use_scoreboard": false}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_communities_chat_id UNIQUE (chat_id)
);

CREATE TRIGGER trg_communities_updated_at
    BEFORE UPDATE ON public.communities
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS ix_communities_owner_user_id
    ON public.communities (owner_user_id)
    WHERE owner_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_communities_active_chat
    ON public.communities (is_active, chat_id)
    WHERE is_active = true;

CREATE TABLE IF NOT EXISTS public.community_members (
    id bigserial PRIMARY KEY,
    community_id bigint NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    user_id bigint NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    role public.community_role NOT NULL DEFAULT 'member',
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_community_members_community_user UNIQUE (community_id, user_id)
);

CREATE TRIGGER trg_community_members_updated_at
    BEFORE UPDATE ON public.community_members
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS ix_community_members_user_id
    ON public.community_members (user_id, community_id);

CREATE INDEX IF NOT EXISTS ix_community_members_community_role
    ON public.community_members (community_id, role);

CREATE TABLE IF NOT EXISTS public.venues (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id bigint NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    name text NOT NULL,
    map_link text NOT NULL DEFAULT '',
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS ix_venues_community_id
    ON public.venues (community_id, is_active);

ALTER TABLE public.communities
    DROP CONSTRAINT IF EXISTS fk_communities_default_venue;

ALTER TABLE public.communities
    ADD CONSTRAINT fk_communities_default_venue
    FOREIGN KEY (default_venue_id) REFERENCES public.venues(id) ON DELETE SET NULL;

-- ============================================================================
-- 4. PLAYERS, TRUESKILL RATINGS, GROUP DEPOSITS & SIGNUP BANS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.players (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id bigint NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    user_id bigint REFERENCES public.users(id) ON DELETE SET NULL,
    telegram_id bigint,
    telegram_username text,
    name text NOT NULL,
    gender public.player_gender NOT NULL DEFAULT 'unknown',
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_players_id_community UNIQUE (id, community_id)
);

CREATE TRIGGER trg_players_updated_at
    BEFORE UPDATE ON public.players
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE UNIQUE INDEX IF NOT EXISTS uq_players_community_telegram
    ON public.players (community_id, telegram_id)
    WHERE telegram_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_players_community_active
    ON public.players (community_id, is_active, name);

CREATE INDEX IF NOT EXISTS ix_players_telegram_id
    ON public.players (telegram_id)
    WHERE telegram_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.player_ratings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id bigint NOT NULL,
    player_id uuid NOT NULL,
    mu double precision NOT NULL DEFAULT 25.0 CHECK (mu >= 0),
    sigma double precision NOT NULL DEFAULT 8.333333333333334 CHECK (sigma > 0),
    games_played integer NOT NULL DEFAULT 0 CHECK (games_played >= 0),
    wins integer NOT NULL DEFAULT 0 CHECK (wins >= 0),
    draws integer NOT NULL DEFAULT 0 CHECK (draws >= 0),
    losses integer NOT NULL DEFAULT 0 CHECK (losses >= 0),
    last_played_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_player_ratings_community_player UNIQUE (community_id, player_id),
    CONSTRAINT fk_player_ratings_player_community FOREIGN KEY (player_id, community_id)
        REFERENCES public.players(id, community_id) ON DELETE CASCADE
);

CREATE TRIGGER trg_player_ratings_updated_at
    BEFORE UPDATE ON public.player_ratings
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS ix_player_ratings_community_mu
    ON public.player_ratings (community_id, mu DESC);

-- Отдельный депозит игрока внутри каждой конкретной группы
CREATE TABLE IF NOT EXISTS public.player_group_deposits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id bigint NOT NULL,
    player_id uuid NOT NULL,
    balance numeric(12, 2) NOT NULL DEFAULT 0.00 CHECK (balance >= 0),
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_player_group_deposits_community_player UNIQUE (community_id, player_id),
    CONSTRAINT fk_player_group_deposits_player_community FOREIGN KEY (player_id, community_id)
        REFERENCES public.players(id, community_id) ON DELETE CASCADE
);

CREATE TRIGGER trg_player_group_deposits_updated_at
    BEFORE UPDATE ON public.player_group_deposits
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS ix_player_group_deposits_community_balance
    ON public.player_group_deposits (community_id, balance DESC);

-- Блокировка игрока от записи на игры: по количеству игр, по периоду или по обоим критериям
CREATE TABLE IF NOT EXISTS public.player_signup_bans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id bigint NOT NULL,
    player_id uuid NOT NULL,
    reason text NOT NULL DEFAULT '',
    games_total integer CHECK (games_total IS NULL OR games_total > 0),
    games_remaining integer CHECK (games_remaining IS NULL OR games_remaining >= 0),
    until_at timestamptz,
    is_active boolean NOT NULL DEFAULT true,
    created_by_user_id bigint REFERENCES public.users(id) ON DELETE SET NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT fk_player_signup_bans_player_community FOREIGN KEY (player_id, community_id)
        REFERENCES public.players(id, community_id) ON DELETE CASCADE,
    CONSTRAINT chk_player_signup_bans_has_condition CHECK (
        games_remaining IS NOT NULL OR until_at IS NOT NULL
    ),
    CONSTRAINT chk_player_signup_bans_remaining_lte_total CHECK (
        games_total IS NULL OR games_remaining IS NULL OR games_remaining <= games_total
    )
);

CREATE TRIGGER trg_player_signup_bans_updated_at
    BEFORE UPDATE ON public.player_signup_bans
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS ix_player_signup_bans_active_lookup
    ON public.player_signup_bans (community_id, player_id, is_active, until_at);

CREATE INDEX IF NOT EXISTS ix_player_signup_bans_games_remaining
    ON public.player_signup_bans (community_id, player_id)
    WHERE is_active = true AND games_remaining IS NOT NULL AND games_remaining > 0;

-- ============================================================================
-- 5. GAMES, ANNOUNCEMENTS & SIGNUPS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.games (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id bigint NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
    title text NOT NULL DEFAULT '',
    game_date date NOT NULL,
    start_time time without time zone NOT NULL,
    end_time time without time zone NOT NULL,
    entry_fee numeric(12, 2) NOT NULL DEFAULT 0.00 CHECK (entry_fee >= 0),
    player_limit integer NOT NULL DEFAULT 18 CHECK (player_limit > 0),
    organizer_name text NOT NULL DEFAULT '',
    payment_details text NOT NULL DEFAULT '',
    status public.game_status NOT NULL DEFAULT 'open',
    publish_at timestamptz,
    payment_reminders jsonb NOT NULL DEFAULT '[]'::jsonb,
    announcement_message_id bigint,
    is_editing_closed boolean NOT NULL DEFAULT false,
    rating_recalculated boolean NOT NULL DEFAULT false,
    rating_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    finished_at timestamptz,
    closed_at timestamptz,
    closed_by_user_id bigint REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT uq_games_id_community UNIQUE (id, community_id),
    CONSTRAINT chk_games_time_range CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS ix_games_community_status_date
    ON public.games (community_id, status, game_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_games_publish_queue
    ON public.games (publish_at)
    WHERE status = 'scheduled' AND publish_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_games_venue_id
    ON public.games (venue_id)
    WHERE venue_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.announcements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL,
    community_id bigint NOT NULL,
    target_chat_ids bigint[] NOT NULL DEFAULT '{}'::bigint[],
    status public.announcement_status NOT NULL DEFAULT 'draft',
    publish_mode public.announcement_publish_mode NOT NULL DEFAULT 'immediate',
    publish_at timestamptz,
    published_messages jsonb NOT NULL DEFAULT '[]'::jsonb,
    payment_reminders jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_by_user_id bigint REFERENCES public.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_announcements_game_id UNIQUE (game_id),
    CONSTRAINT fk_announcements_game_community FOREIGN KEY (game_id, community_id)
        REFERENCES public.games(id, community_id) ON DELETE CASCADE
);

CREATE TRIGGER trg_announcements_updated_at
    BEFORE UPDATE ON public.announcements
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS ix_announcements_status_publish_at
    ON public.announcements (status, publish_at)
    WHERE publish_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.game_signups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL,
    community_id bigint NOT NULL,
    player_id uuid NOT NULL,
    signup_status public.signup_status NOT NULL DEFAULT 'confirmed',
    payment_status public.payment_status NOT NULL DEFAULT 'unpaid',
    receipt_link text,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_game_signups_id_game UNIQUE (id, game_id),
    CONSTRAINT fk_game_signups_game_community FOREIGN KEY (game_id, community_id)
        REFERENCES public.games(id, community_id) ON DELETE CASCADE,
    CONSTRAINT fk_game_signups_player_community FOREIGN KEY (player_id, community_id)
        REFERENCES public.players(id, community_id) ON DELETE CASCADE
);

CREATE TRIGGER trg_game_signups_updated_at
    BEFORE UPDATE ON public.game_signups
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE UNIQUE INDEX IF NOT EXISTS uq_game_signups_active_game_player
    ON public.game_signups (game_id, player_id)
    WHERE signup_status <> 'cancelled';

CREATE INDEX IF NOT EXISTS ix_game_signups_game_status
    ON public.game_signups (game_id, signup_status, created_at);

CREATE INDEX IF NOT EXISTS ix_game_signups_player_id
    ON public.game_signups (player_id, created_at DESC);

-- ============================================================================
-- 6. TEAMS, LINEUPS, MATCHES, SUBSTITUTIONS & ACTION LOGS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.game_teams (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_game_teams_game_name UNIQUE (game_id, name),
    CONSTRAINT uq_game_teams_game_id UNIQUE (game_id, id)
);

CREATE INDEX IF NOT EXISTS ix_game_teams_game_created
    ON public.game_teams (game_id, created_at);

CREATE TABLE IF NOT EXISTS public.game_lineups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL,
    team_id uuid NOT NULL,
    player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_game_lineups_game_player UNIQUE (game_id, player_id),
    CONSTRAINT fk_game_lineups_game_team FOREIGN KEY (game_id, team_id)
        REFERENCES public.game_teams(game_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_game_lineups_game_team
    ON public.game_lineups (game_id, team_id);

CREATE INDEX IF NOT EXISTS ix_game_lineups_player_id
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
    CONSTRAINT uq_game_matches_id_game UNIQUE (id, game_id),
    CONSTRAINT chk_game_matches_different_teams CHECK (team_a_id <> team_b_id),
    CONSTRAINT fk_game_matches_team_a FOREIGN KEY (game_id, team_a_id)
        REFERENCES public.game_teams(game_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_game_matches_team_b FOREIGN KEY (game_id, team_b_id)
        REFERENCES public.game_teams(game_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_game_matches_game_order
    ON public.game_matches (game_id, match_order, created_at);

CREATE INDEX IF NOT EXISTS ix_game_matches_game_status
    ON public.game_matches (game_id, match_status);

CREATE TABLE IF NOT EXISTS public.match_substitutions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL,
    match_id uuid NOT NULL,
    team_id uuid NOT NULL,
    set_number integer NOT NULL DEFAULT 1 CHECK (set_number > 0),
    outgoing_player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
    incoming_player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
    played_full_set boolean NOT NULL DEFAULT false,
    credit_player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT chk_match_subs_different_players CHECK (outgoing_player_id <> incoming_player_id),
    CONSTRAINT chk_match_subs_valid_credit_player CHECK (
        credit_player_id = outgoing_player_id OR credit_player_id = incoming_player_id
    ),
    CONSTRAINT fk_match_subs_match_game FOREIGN KEY (match_id, game_id)
        REFERENCES public.game_matches(id, game_id) ON DELETE CASCADE,
    CONSTRAINT fk_match_subs_game_team FOREIGN KEY (game_id, team_id)
        REFERENCES public.game_teams(game_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_match_substitutions_match_created
    ON public.match_substitutions (match_id, created_at);

CREATE TABLE IF NOT EXISTS public.community_actions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id bigint NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    title text NOT NULL,
    points double precision NOT NULL DEFAULT 1.0,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS ix_community_actions_community_id
    ON public.community_actions (community_id);

CREATE TABLE IF NOT EXISTS public.game_action_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id bigint NOT NULL,
    game_id uuid NOT NULL,
    match_id uuid,
    action_id uuid NOT NULL REFERENCES public.community_actions(id) ON DELETE RESTRICT,
    player_id uuid,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT fk_game_action_logs_game_community FOREIGN KEY (game_id, community_id)
        REFERENCES public.games(id, community_id) ON DELETE CASCADE,
    CONSTRAINT fk_game_action_logs_match_game FOREIGN KEY (match_id, game_id)
        REFERENCES public.game_matches(id, game_id) ON DELETE SET NULL,
    CONSTRAINT fk_game_action_logs_player_community FOREIGN KEY (player_id, community_id)
        REFERENCES public.players(id, community_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ix_game_action_logs_game_created
    ON public.game_action_logs (game_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_game_action_logs_match_created
    ON public.game_action_logs (match_id, created_at DESC)
    WHERE match_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_game_action_logs_player_created
    ON public.game_action_logs (player_id, created_at DESC)
    WHERE player_id IS NOT NULL;

-- ============================================================================
-- 7. SCOREBOARDS & RATING SNAPSHOTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.scoreboards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id bigint REFERENCES public.communities(id) ON DELETE CASCADE,
    name text NOT NULL,
    device_key_hash text,
    is_enabled boolean NOT NULL DEFAULT true,
    active_game_id uuid REFERENCES public.games(id) ON DELETE SET NULL,
    connect_password_hash text,
    password_enabled boolean NOT NULL DEFAULT false,
    last_seen_at timestamptz,
    version bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TRIGGER trg_scoreboards_updated_at
    BEFORE UPDATE ON public.scoreboards
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE UNIQUE INDEX IF NOT EXISTS uq_scoreboards_device_key_hash
    ON public.scoreboards (device_key_hash)
    WHERE device_key_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_scoreboards_community_enabled
    ON public.scoreboards (community_id, is_enabled);

CREATE INDEX IF NOT EXISTS ix_scoreboards_active_game_id
    ON public.scoreboards (active_game_id)
    WHERE active_game_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.game_day_rating_snapshots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL,
    community_id bigint NOT NULL,
    player_id uuid NOT NULL,
    mu double precision NOT NULL DEFAULT 25.0 CHECK (mu >= 0),
    sigma double precision NOT NULL DEFAULT 8.333333333333334 CHECK (sigma > 0),
    games_played integer NOT NULL DEFAULT 0 CHECK (games_played >= 0),
    wins integer NOT NULL DEFAULT 0 CHECK (wins >= 0),
    player_rating_row jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_game_day_rating_snapshots_game_player UNIQUE (game_id, player_id),
    CONSTRAINT fk_rating_snapshots_game_community FOREIGN KEY (game_id, community_id)
        REFERENCES public.games(id, community_id) ON DELETE CASCADE,
    CONSTRAINT fk_rating_snapshots_player_community FOREIGN KEY (player_id, community_id)
        REFERENCES public.players(id, community_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_game_day_rating_snapshots_game
    ON public.game_day_rating_snapshots (game_id);

-- ============================================================================
-- 8. RECEIPTS, GROUP DEPOSITS & TRANSACTIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.receipt_verifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id bigint NOT NULL,
    player_id uuid,
    game_id uuid,
    receipt_number text NOT NULL,
    recipient text NOT NULL DEFAULT '',
    amount numeric(12, 2) NOT NULL DEFAULT 0.00 CHECK (amount >= 0),
    paid_at timestamptz,
    status public.receipt_verify_status NOT NULL DEFAULT 'accepted',
    raw_text text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_receipt_verifications_community_number UNIQUE (community_id, receipt_number),
    CONSTRAINT fk_receipt_verifications_player_community FOREIGN KEY (player_id, community_id)
        REFERENCES public.players(id, community_id) ON DELETE SET NULL,
    CONSTRAINT fk_receipt_verifications_game_community FOREIGN KEY (game_id, community_id)
        REFERENCES public.games(id, community_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ix_receipt_verifications_community_player
    ON public.receipt_verifications (community_id, player_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.deposit_transactions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id bigint NOT NULL,
    player_id uuid NOT NULL,
    amount numeric(12, 2) NOT NULL,
    balance_after numeric(12, 2) NOT NULL CHECK (balance_after >= 0),
    txn_type public.deposit_txn_type NOT NULL DEFAULT 'deposit',
    game_id uuid,
    game_signup_id uuid,
    receipt_verification_id uuid REFERENCES public.receipt_verifications(id) ON DELETE SET NULL,
    notes text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT fk_deposit_transactions_player_community FOREIGN KEY (player_id, community_id)
        REFERENCES public.players(id, community_id) ON DELETE CASCADE,
    CONSTRAINT fk_deposit_transactions_game_community FOREIGN KEY (game_id, community_id)
        REFERENCES public.games(id, community_id) ON DELETE SET NULL,
    CONSTRAINT fk_deposit_transactions_signup_game FOREIGN KEY (game_signup_id, game_id)
        REFERENCES public.game_signups(id, game_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ix_deposit_transactions_community_player
    ON public.deposit_transactions (community_id, player_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_deposit_transactions_game_signup_id
    ON public.deposit_transactions (game_signup_id)
    WHERE game_signup_id IS NOT NULL;

-- ============================================================================
-- 9. IDEMPOTENCY KEYS & TRANSACTIONAL OUTBOX
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.idempotency_keys (
    id bigserial PRIMARY KEY,
    idempotency_key text NOT NULL,
    scope text NOT NULL,
    request_hash text NOT NULL,
    response_status integer NOT NULL CHECK (response_status BETWEEN 100 AND 599),
    response_body jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    expires_at timestamptz NOT NULL,
    CONSTRAINT uq_idempotency_keys_key_scope UNIQUE (idempotency_key, scope)
);

CREATE INDEX IF NOT EXISTS ix_idempotency_keys_expires_at
    ON public.idempotency_keys (expires_at);

CREATE TABLE IF NOT EXISTS public.outbox_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type text NOT NULL,
    aggregate_type text NOT NULL,
    aggregate_id text NOT NULL,
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    status public.outbox_status NOT NULL DEFAULT 'pending',
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_retry_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    last_error text,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    processed_at timestamptz
);

CREATE INDEX IF NOT EXISTS ix_outbox_events_queue
    ON public.outbox_events (status, next_retry_at, created_at)
    WHERE status IN ('pending', 'failed');

-- ============================================================================
-- 10. PRIVILEGES & ROW LEVEL SECURITY
-- ============================================================================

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
END
$$;

DO $$
DECLARE
    tbl text;
    tables_arr text[] := ARRAY[
        'users',
        'communities',
        'community_members',
        'venues',
        'players',
        'player_ratings',
        'player_group_deposits',
        'player_signup_bans',
        'games',
        'announcements',
        'game_signups',
        'game_teams',
        'game_lineups',
        'game_matches',
        'match_substitutions',
        'community_actions',
        'game_action_logs',
        'scoreboards',
        'game_day_rating_snapshots',
        'receipt_verifications',
        'deposit_transactions',
        'idempotency_keys',
        'outbox_events'
    ];
BEGIN
    FOREACH tbl IN ARRAY tables_arr
    LOOP
        IF to_regclass('public.' || tbl) IS NOT NULL THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
            EXECUTE format('DROP POLICY IF EXISTS allow_all_backend ON public.%I', tbl);
            EXECUTE format('DROP POLICY IF EXISTS allow_service_role_all ON public.%I', tbl);
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
                EXECUTE format(
                    'CREATE POLICY allow_service_role_all ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
                    tbl
                );
            END IF;
        END IF;
    END LOOP;
END
$$;

COMMIT;

NOTIFY pgrst, 'reload schema';