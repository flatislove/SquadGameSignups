BEGIN;

-- ============================================================================
-- 1. EXTENSIONS & ENUM TYPES
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'community_role'
    ) THEN
        CREATE TYPE public.community_role AS ENUM ('creator', 'administrator', 'member');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'game_status'
    ) THEN
        CREATE TYPE public.game_status AS ENUM ('draft', 'scheduled', 'open', 'live', 'closed', 'cancelled');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'signup_status'
    ) THEN
        CREATE TYPE public.signup_status AS ENUM (
            'confirmed',
            'reserve',
            'suggested',
            'cancelled',
            'pending_approval',
            'pending_payment',
            'wildcard'
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'payment_status'
    ) THEN
        CREATE TYPE public.payment_status AS ENUM (
            'unpaid',
            'pending',
            'approved',
            'rejected',
            'refund_pending',
            'refunded',
            'deposit',
            'waived'
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'receipt_status'
    ) THEN
        CREATE TYPE public.receipt_status AS ENUM ('pending', 'verified', 'rejected');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'match_status'
    ) THEN
        CREATE TYPE public.match_status AS ENUM ('pending', 'scheduled', 'live', 'finished');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'announcement_status'
    ) THEN
        CREATE TYPE public.announcement_status AS ENUM ('draft', 'scheduled', 'published', 'cancelled');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'announcement_publish_mode'
    ) THEN
        CREATE TYPE public.announcement_publish_mode AS ENUM ('immediate', 'scheduled');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'deposit_txn_status'
    ) THEN
        CREATE TYPE public.deposit_txn_status AS ENUM ('pending', 'approved', 'rejected');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'deposit_txn_type'
    ) THEN
        CREATE TYPE public.deposit_txn_type AS ENUM ('deposit', 'game_charge', 'refund_deposit', 'refund_cash', 'adjustment');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'refund_resolution_type'
    ) THEN
        CREATE TYPE public.refund_resolution_type AS ENUM ('pending', 'deposit', 'cash');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'outbox_status'
    ) THEN
        CREATE TYPE public.outbox_status AS ENUM ('pending', 'processing', 'sent', 'failed');
    END IF;
END
$$;

ALTER TYPE public.signup_status ADD VALUE IF NOT EXISTS 'pending_approval';
ALTER TYPE public.signup_status ADD VALUE IF NOT EXISTS 'pending_payment';
ALTER TYPE public.signup_status ADD VALUE IF NOT EXISTS 'wildcard';

ALTER TYPE public.payment_status ADD VALUE IF NOT EXISTS 'deposit';
ALTER TYPE public.payment_status ADD VALUE IF NOT EXISTS 'waived';

-- ============================================================================
-- 2. SHARED TRIGGER FUNCTIONS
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

CREATE OR REPLACE FUNCTION public.set_announcement_published_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.status = 'published' AND NEW.published_at IS NULL THEN
        NEW.published_at = timezone('utc'::text, now());
    END IF;
    RETURN NEW;
END;
$$;

-- ============================================================================
-- 3. USERS, COMMUNITIES, VENUES & GAME PRESETS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    telegram_id bigint NOT NULL UNIQUE,
    username text,
    first_name text,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.communities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    chat_id bigint NOT NULL UNIQUE,
    chat_type text NOT NULL DEFAULT 'group',
    title text NOT NULL,
    use_scoreboard boolean NOT NULL DEFAULT false,
    settings jsonb NOT NULL DEFAULT '{}'::jsonb,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.communities
    ADD COLUMN IF NOT EXISTS use_scoreboard boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{}'::jsonb,
    DROP COLUMN IF EXISTS default_player_limit,
    DROP COLUMN IF EXISTS default_start_time,
    DROP COLUMN IF EXISTS default_venue_id,
    DROP COLUMN IF EXISTS game_day_weekday;

CREATE TABLE IF NOT EXISTS public.venues (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    name text NOT NULL,
    map_link text NOT NULL DEFAULT '',
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS ix_venues_community_id
    ON public.venues (community_id);

CREATE TABLE IF NOT EXISTS public.community_game_presets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    name text NOT NULL DEFAULT 'Основной пресет',
    default_player_limit integer NOT NULL DEFAULT 18 CHECK (default_player_limit > 0),
    default_entry_fee numeric(12, 2) NOT NULL DEFAULT 0.00 CHECK (default_entry_fee >= 0),
    default_start_time time without time zone,
    default_end_time time without time zone,
    default_venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
    game_day_weekday smallint CHECK (game_day_weekday BETWEEN 0 AND 6),
    organizer_name text NOT NULL DEFAULT '',
    payment_details text NOT NULL DEFAULT '',
    settings jsonb NOT NULL DEFAULT '{}'::jsonb,
    is_default boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT chk_community_presets_time_range CHECK (
        default_end_time IS NULL OR default_start_time IS NULL OR default_end_time > default_start_time
    )
);

ALTER TABLE public.community_game_presets
    ADD COLUMN IF NOT EXISTS default_entry_fee numeric(12, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS organizer_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS payment_details text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;

ALTER TABLE public.community_game_presets
    ALTER COLUMN is_default SET DEFAULT false;

WITH ranked_defaults AS (
    SELECT
        id,
        row_number() OVER (
            PARTITION BY community_id
            ORDER BY updated_at DESC, created_at DESC, id DESC
        ) AS rn
    FROM public.community_game_presets
    WHERE is_default = true
)
UPDATE public.community_game_presets p
SET is_default = false
FROM ranked_defaults r
WHERE p.id = r.id
  AND r.rn > 1;

CREATE INDEX IF NOT EXISTS ix_community_game_presets_community_id
    ON public.community_game_presets (community_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_community_game_presets_one_default
    ON public.community_game_presets (community_id)
    WHERE is_default = true;

CREATE UNIQUE INDEX IF NOT EXISTS uq_community_game_presets_community_name
    ON public.community_game_presets (community_id, lower(btrim(name)))
    WHERE btrim(name) <> '';

-- ============================================================================
-- 4. PLAYERS, GROUP DEPOSITS, SIGNUP BANS & TRUESKILL RATINGS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.players (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
    telegram_id bigint,
    telegram_username text,
    name text NOT NULL,
    role public.community_role NOT NULL DEFAULT 'member',
    gender text NOT NULL DEFAULT 'unknown' CHECK (gender IN ('male', 'female', 'unknown')),
    late_cancels_count integer NOT NULL DEFAULT 0 CHECK (late_cancels_count >= 0),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.players
    ADD COLUMN IF NOT EXISTS telegram_id bigint,
    ADD COLUMN IF NOT EXISTS gender text NOT NULL DEFAULT 'unknown',
    ADD COLUMN IF NOT EXISTS late_cancels_count integer NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS uq_players_community_user
    ON public.players (community_id, user_id)
    WHERE user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_players_community_telegram
    ON public.players (community_id, telegram_id)
    WHERE telegram_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_players_community_id
    ON public.players (community_id);

CREATE TABLE IF NOT EXISTS public.player_group_deposits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
    balance numeric(12, 2) NOT NULL DEFAULT 0.00 CHECK (balance >= 0),
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_player_group_deposits_community_player UNIQUE (community_id, player_id)
);

CREATE TABLE IF NOT EXISTS public.player_signup_bans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
    reason text NOT NULL DEFAULT '',
    games_total integer CHECK (games_total IS NULL OR games_total > 0),
    games_remaining integer CHECK (games_remaining IS NULL OR games_remaining >= 0),
    until_at timestamptz,
    is_active boolean NOT NULL DEFAULT true,
    created_by_player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT chk_player_signup_bans_has_condition CHECK (
        games_remaining IS NOT NULL OR until_at IS NOT NULL
    ),
    CONSTRAINT chk_player_signup_bans_remaining_lte_total CHECK (
        games_total IS NULL OR games_remaining IS NULL OR games_remaining <= games_total
    )
);

CREATE INDEX IF NOT EXISTS ix_player_signup_bans_player_active
    ON public.player_signup_bans (player_id)
    WHERE is_active = true;

CREATE TABLE IF NOT EXISTS public.player_ratings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
    mu double precision NOT NULL DEFAULT 25.0,
    sigma double precision NOT NULL DEFAULT 8.333 CHECK (sigma > 0),
    games_played integer NOT NULL DEFAULT 0 CHECK (games_played >= 0),
    last_match_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_player_ratings_community_player UNIQUE (community_id, player_id)
);

CREATE INDEX IF NOT EXISTS ix_player_ratings_community_id
    ON public.player_ratings (community_id);

-- ============================================================================
-- 5. GAMES, ANNOUNCEMENTS & SIGNUPS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.games (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    preset_id uuid REFERENCES public.community_game_presets(id) ON DELETE SET NULL,
    venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
    title text NOT NULL DEFAULT '',
    game_date date NOT NULL,
    start_time time without time zone NOT NULL,
    end_time time without time zone NOT NULL,
    status public.game_status NOT NULL DEFAULT 'open',
    publish_at timestamptz,
    payment_reminders jsonb NOT NULL DEFAULT '[]'::jsonb,
    settings_override jsonb NOT NULL DEFAULT '{}'::jsonb,
    is_editing_closed boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    finished_at timestamptz,
    closed_at timestamptz,
    closed_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT chk_games_time_range CHECK (end_time > start_time)
);

ALTER TABLE public.games
    ADD COLUMN IF NOT EXISTS preset_id uuid REFERENCES public.community_game_presets(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS settings_override jsonb NOT NULL DEFAULT '{}'::jsonb,
    DROP COLUMN IF EXISTS entry_fee,
    DROP COLUMN IF EXISTS player_limit,
    DROP COLUMN IF EXISTS organizer_name,
    DROP COLUMN IF EXISTS payment_details;

CREATE INDEX IF NOT EXISTS ix_games_community_date
    ON public.games (community_id, game_date DESC);

CREATE TABLE IF NOT EXISTS public.announcements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL UNIQUE REFERENCES public.games(id) ON DELETE CASCADE,
    target_chat_id bigint NOT NULL,
    status public.announcement_status NOT NULL DEFAULT 'draft',
    publish_mode public.announcement_publish_mode NOT NULL DEFAULT 'immediate',
    publish_at timestamptz,
    published_messages jsonb NOT NULL DEFAULT '[]'::jsonb,
    published_at timestamptz,
    created_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.announcements
    ADD COLUMN IF NOT EXISTS target_chat_id bigint,
    ADD COLUMN IF NOT EXISTS publish_at timestamptz,
    ADD COLUMN IF NOT EXISTS published_at timestamptz,
    DROP COLUMN IF EXISTS target_chat_ids;

UPDATE public.announcements a
SET publish_at = g.publish_at
FROM public.games g
WHERE a.game_id = g.id
  AND a.publish_at IS NULL
  AND g.publish_at IS NOT NULL;

UPDATE public.announcements
SET published_at = COALESCE(published_at, updated_at, created_at)
WHERE status = 'published' AND published_at IS NULL;

CREATE TABLE IF NOT EXISTS public.game_signups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
    player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
    suggested_by_player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
    signup_kind text NOT NULL DEFAULT 'member' CHECK (signup_kind IN ('member', 'guest_plus_one', 'invited')),
    signup_status public.signup_status NOT NULL DEFAULT 'confirmed',
    payment_status public.payment_status NOT NULL DEFAULT 'unpaid',
    paid_via_deposit boolean NOT NULL DEFAULT false,
    is_voluntary_reserve boolean NOT NULL DEFAULT false,
    skip_next_promotion boolean NOT NULL DEFAULT false,
    payment_due_at timestamptz,
    promo_response_due_at timestamptz,
    queued_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    promoted_at timestamptz,
    cancelled_at timestamptz,
    late_cancel boolean NOT NULL DEFAULT false,
    refund_resolution public.refund_resolution_type NOT NULL DEFAULT 'pending',
    refund_resolved_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
    refund_resolved_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.game_signups
    DROP COLUMN IF EXISTS community_id,
    ADD COLUMN IF NOT EXISTS suggested_by_player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS signup_kind text NOT NULL DEFAULT 'member',
    ADD COLUMN IF NOT EXISTS paid_via_deposit boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS is_voluntary_reserve boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS skip_next_promotion boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS payment_due_at timestamptz,
    ADD COLUMN IF NOT EXISTS promo_response_due_at timestamptz,
    ADD COLUMN IF NOT EXISTS queued_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    ADD COLUMN IF NOT EXISTS promoted_at timestamptz,
    ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
    ADD COLUMN IF NOT EXISTS late_cancel boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS refund_resolution public.refund_resolution_type NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS refund_resolved_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS refund_resolved_at timestamptz;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_game_signups_signup_kind'
    ) THEN
        ALTER TABLE public.game_signups
            ADD CONSTRAINT chk_game_signups_signup_kind
            CHECK (signup_kind IN ('member', 'guest_plus_one', 'invited'));
    END IF;
END
$$;

ALTER TABLE public.game_signups
    DROP CONSTRAINT IF EXISTS game_signups_suggested_by_player_id_fkey,
    ADD CONSTRAINT game_signups_suggested_by_player_id_fkey
        FOREIGN KEY (suggested_by_player_id)
        REFERENCES public.players(id)
        ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_game_signups_active_game_player
    ON public.game_signups (game_id, player_id)
    WHERE signup_status <> 'cancelled';

CREATE INDEX IF NOT EXISTS ix_game_signups_game_status
    ON public.game_signups (game_id, signup_status);

CREATE INDEX IF NOT EXISTS ix_game_signups_player_id
    ON public.game_signups (player_id);

CREATE INDEX IF NOT EXISTS ix_game_signups_payment_due_at
    ON public.game_signups (payment_due_at)
    WHERE payment_due_at IS NOT NULL AND signup_status <> 'cancelled';

CREATE INDEX IF NOT EXISTS ix_game_signups_promo_response_due_at
    ON public.game_signups (promo_response_due_at)
    WHERE promo_response_due_at IS NOT NULL AND signup_status = 'reserve';

-- ============================================================================
-- 6. TEAMS, LINEUPS, MATCHES, SUBSTITUTIONS & ACTION LOGS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.game_teams (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS ix_game_teams_game_id
    ON public.game_teams (game_id);

CREATE TABLE IF NOT EXISTS public.game_lineups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
    team_id uuid NOT NULL REFERENCES public.game_teams(id) ON DELETE CASCADE,
    player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_game_lineups_game_player UNIQUE (game_id, player_id)
);

CREATE INDEX IF NOT EXISTS ix_game_lineups_team_id
    ON public.game_lineups (team_id);

CREATE TABLE IF NOT EXISTS public.game_matches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
    team_a_id uuid NOT NULL REFERENCES public.game_teams(id) ON DELETE RESTRICT,
    team_b_id uuid NOT NULL REFERENCES public.game_teams(id) ON DELETE RESTRICT,
    match_order integer NOT NULL DEFAULT 1 CHECK (match_order > 0),
    team_a_score integer NOT NULL DEFAULT 0 CHECK (team_a_score >= 0),
    team_b_score integer NOT NULL DEFAULT 0 CHECK (team_b_score >= 0),
    match_status public.match_status NOT NULL DEFAULT 'scheduled',
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    finished_at timestamptz,
    CONSTRAINT chk_game_matches_different_teams CHECK (team_a_id <> team_b_id)
);

ALTER TABLE public.game_matches
    DROP COLUMN IF EXISTS set_number;

CREATE INDEX IF NOT EXISTS ix_game_matches_game_order
    ON public.game_matches (game_id, match_order);

DROP VIEW IF EXISTS public.v_match_credit_players;

CREATE TABLE IF NOT EXISTS public.match_substitutions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id uuid NOT NULL REFERENCES public.game_matches(id) ON DELETE CASCADE,
    team_id uuid NOT NULL REFERENCES public.game_teams(id) ON DELETE CASCADE,
    outgoing_player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
    incoming_player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
    notes text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT chk_match_subs_different_players CHECK (outgoing_player_id <> incoming_player_id)
);

ALTER TABLE public.match_substitutions
    DROP COLUMN IF EXISTS game_id,
    DROP COLUMN IF EXISTS set_number,
    DROP COLUMN IF EXISTS credit_player_id,
    DROP COLUMN IF EXISTS played_full_set,
    ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS ix_match_substitutions_match_id
    ON public.match_substitutions (match_id);

CREATE TABLE IF NOT EXISTS public.community_actions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    title text NOT NULL,
    points double precision NOT NULL DEFAULT 1.0,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS ix_community_actions_community_id
    ON public.community_actions (community_id);

CREATE TABLE IF NOT EXISTS public.game_action_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
    match_id uuid REFERENCES public.game_matches(id) ON DELETE SET NULL,
    action_id uuid NOT NULL REFERENCES public.community_actions(id) ON DELETE RESTRICT,
    player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS ix_game_action_logs_game_id
    ON public.game_action_logs (game_id);

CREATE INDEX IF NOT EXISTS ix_game_action_logs_match_id
    ON public.game_action_logs (match_id)
    WHERE match_id IS NOT NULL;

-- ============================================================================
-- 7. SCOREBOARDS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.scoreboards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id uuid REFERENCES public.communities(id) ON DELETE CASCADE,
    name text NOT NULL,
    device_key_hash text UNIQUE,
    active_game_id uuid REFERENCES public.games(id) ON DELETE SET NULL,
    last_seen_at timestamptz,
    version bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS ix_scoreboards_community_id
    ON public.scoreboards (community_id)
    WHERE community_id IS NOT NULL;

-- ============================================================================
-- 8. GROUP DEPOSIT TRANSACTIONS & PAYMENT RECEIPTS
-- ============================================================================

DROP TABLE IF EXISTS public.receipt_verifications CASCADE;

CREATE TABLE IF NOT EXISTS public.payment_receipts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    game_id uuid REFERENCES public.games(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    receipt_number varchar(64),
    file_name varchar(255) NOT NULL,
    content_type varchar(128) NOT NULL,
    file_size_bytes integer NOT NULL CHECK (file_size_bytes > 0),
    file_sha256 varchar(64) NOT NULL,
    expected_recipient varchar(256),
    detected_recipient varchar(256),
    amount numeric(12, 2),
    extracted_text text,
    status public.receipt_status NOT NULL DEFAULT 'pending',
    rejection_reason varchar(256),
    receipt_local_time timestamptz,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT chk_receipt_scope CHECK (game_id IS NOT NULL OR receipt_number IS NOT NULL)
);

ALTER TABLE public.payment_receipts
    ADD COLUMN IF NOT EXISTS community_id uuid REFERENCES public.communities(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS receipt_number varchar(64);

ALTER TABLE public.payment_receipts
    ALTER COLUMN game_id DROP NOT NULL;

DROP INDEX IF EXISTS public.uq_payment_receipts_game_sha256;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_receipts_number
    ON public.payment_receipts (receipt_number)
    WHERE receipt_number IS NOT NULL AND btrim(receipt_number) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_receipts_game_sha256
    ON public.payment_receipts (game_id, file_sha256)
    WHERE game_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_payment_receipts_community_status
    ON public.payment_receipts (community_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.deposit_transactions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
    player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
    amount numeric(12, 2) NOT NULL,
    txn_type public.deposit_txn_type NOT NULL DEFAULT 'deposit',
    status public.deposit_txn_status NOT NULL DEFAULT 'pending',
    game_id uuid REFERENCES public.games(id) ON DELETE SET NULL,
    game_signup_id uuid REFERENCES public.game_signups(id) ON DELETE SET NULL,
    receipt_id uuid REFERENCES public.payment_receipts(id) ON DELETE SET NULL,
    receipt_number varchar(64),
    reviewed_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
    reviewed_at timestamptz,
    paid_at timestamptz,
    notes text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.deposit_transactions
    DROP COLUMN IF EXISTS receipt_verification_id,
    ADD COLUMN IF NOT EXISTS status public.deposit_txn_status NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS receipt_id uuid REFERENCES public.payment_receipts(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS receipt_number varchar(64),
    ADD COLUMN IF NOT EXISTS reviewed_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
    ADD COLUMN IF NOT EXISTS paid_at timestamptz,
    ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '';

DROP INDEX IF EXISTS public.uq_deposit_transactions_community_receipt;
DROP INDEX IF EXISTS public.uq_deposit_transactions_receipt_number_global;

CREATE UNIQUE INDEX IF NOT EXISTS uq_deposit_transactions_receipt_number
    ON public.deposit_transactions (receipt_number)
    WHERE receipt_number IS NOT NULL AND btrim(receipt_number) <> '';

CREATE INDEX IF NOT EXISTS ix_deposit_transactions_community_status
    ON public.deposit_transactions (community_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_deposit_transactions_player_id
    ON public.deposit_transactions (player_id);

-- ============================================================================
-- 9. IDEMPOTENCY KEYS & TRANSACTIONAL OUTBOX
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.idempotency_keys (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
    ON public.outbox_events (status, next_retry_at)
    WHERE status IN ('pending', 'failed');

-- ============================================================================
-- 10. TRIGGERS
-- ============================================================================

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_communities_updated_at ON public.communities;
CREATE TRIGGER trg_communities_updated_at BEFORE UPDATE ON public.communities FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_community_game_presets_updated_at ON public.community_game_presets;
CREATE TRIGGER trg_community_game_presets_updated_at BEFORE UPDATE ON public.community_game_presets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_players_updated_at ON public.players;
CREATE TRIGGER trg_players_updated_at BEFORE UPDATE ON public.players FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_player_group_deposits_updated_at ON public.player_group_deposits;
CREATE TRIGGER trg_player_group_deposits_updated_at BEFORE UPDATE ON public.player_group_deposits FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_player_signup_bans_updated_at ON public.player_signup_bans;
CREATE TRIGGER trg_player_signup_bans_updated_at BEFORE UPDATE ON public.player_signup_bans FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_player_ratings_updated_at ON public.player_ratings;
CREATE TRIGGER trg_player_ratings_updated_at BEFORE UPDATE ON public.player_ratings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_announcements_updated_at ON public.announcements;
CREATE TRIGGER trg_announcements_updated_at BEFORE UPDATE ON public.announcements FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_announcements_published_at ON public.announcements;
CREATE TRIGGER trg_announcements_published_at BEFORE INSERT OR UPDATE ON public.announcements FOR EACH ROW EXECUTE FUNCTION public.set_announcement_published_at();

DROP TRIGGER IF EXISTS trg_game_signups_updated_at ON public.game_signups;
CREATE TRIGGER trg_game_signups_updated_at BEFORE UPDATE ON public.game_signups FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_scoreboards_updated_at ON public.scoreboards;
CREATE TRIGGER trg_scoreboards_updated_at BEFORE UPDATE ON public.scoreboards FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 11. PRIVILEGES & ROW LEVEL SECURITY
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
        'venues',
        'community_game_presets',
        'players',
        'player_group_deposits',
        'player_signup_bans',
        'player_ratings',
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
        'payment_receipts',
        'deposit_transactions',
        'idempotency_keys',
        'outbox_events'
    ];
BEGIN
    FOREACH tbl IN ARRAY tables_arr
    LOOP
        IF to_regclass('public.' || tbl) IS NOT NULL THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
                EXECUTE format('DROP POLICY IF EXISTS allow_service_role_all ON public.%I', tbl);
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
