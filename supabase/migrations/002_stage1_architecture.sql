-- =========================================================================
-- MIGRATION STAGE 1 + STAGE 4: Data Architecture, Security, Group Deposits,
-- Validation Shield, Day Closing & Batch TrueSkill Snapshots
-- =========================================================================

BEGIN;

-- 1. Ensure Game fields and statuses
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'game_status') THEN
        CREATE TYPE public.game_status AS ENUM ('draft', 'open', 'live', 'closed', 'cancelled');
    END IF;
END
$$;

ALTER TABLE public.games
  ADD COLUMN IF NOT EXISTS entry_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (entry_fee >= 0),
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_by bigint,
  ADD COLUMN IF NOT EXISTS is_editing_closed boolean NOT NULL DEFAULT false;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'games'
          AND column_name = 'price'
    ) THEN
        UPDATE public.games
        SET entry_fee = price
        WHERE entry_fee = 0 AND price IS NOT NULL AND price > 0;
    END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_games_chat_status_closed_at
  ON public.games (chat_id, status, closed_at);

-- 2. Ensure Match statuses & batch rating fields
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'match_status') THEN
        CREATE TYPE public.match_status AS ENUM ('scheduled', 'live', 'finished');
    END IF;
END
$$;

ALTER TABLE public.game_matches
  ADD COLUMN IF NOT EXISTS match_status public.match_status NOT NULL DEFAULT 'scheduled',
  ADD COLUMN IF NOT EXISTS finished_at timestamptz,
  ADD COLUMN IF NOT EXISTS rating_recalculated boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rating_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 3. Pre-close rating snapshots for safe rollback & cascading recalculation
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

-- 4. Ensure Announcement fields & publish modes
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'announcement_status') THEN
        CREATE TYPE public.announcement_status AS ENUM ('draft', 'scheduled', 'published', 'cancelled');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'announcement_publish_mode') THEN
        CREATE TYPE public.announcement_publish_mode AS ENUM ('immediate', 'scheduled');
    END IF;
END
$$;

ALTER TABLE public.announcements
  ADD COLUMN IF NOT EXISTS target_chat_ids bigint[] NOT NULL DEFAULT '{}'::bigint[],
  ADD COLUMN IF NOT EXISTS status public.announcement_status NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS publish_mode public.announcement_publish_mode NOT NULL DEFAULT 'immediate',
  ADD COLUMN IF NOT EXISTS publish_at timestamptz,
  ADD COLUMN IF NOT EXISTS published_messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS payment_reminders jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS created_by bigint;

-- 5. Group Deposits (Player Balance per Group)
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
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgname = 'trg_player_group_deposits_updated_at'
    ) THEN
        CREATE TRIGGER trg_player_group_deposits_updated_at
        BEFORE UPDATE ON public.player_group_deposits
        FOR EACH ROW
        EXECUTE FUNCTION public.set_updated_at();
    END IF;
END
$$;

-- 6. Receipt Verifications & Anti-fraud (must exist before deposit_transactions FK)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'receipt_verify_status') THEN
        CREATE TYPE public.receipt_verify_status AS ENUM ('accepted', 'rejected', 'pending_review');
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

-- 7. Deposit Transactions Ledger
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'deposit_txn_type') THEN
        CREATE TYPE public.deposit_txn_type AS ENUM ('deposit', 'game_charge', 'refund', 'adjustment');
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.deposit_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id bigint NOT NULL REFERENCES public.groups(chat_id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  amount numeric(12, 2) NOT NULL,
  balance_after numeric(12, 2) NOT NULL,
  txn_type public.deposit_txn_type NOT NULL,
  game_id uuid REFERENCES public.games(id) ON DELETE SET NULL,
  receipt_id uuid REFERENCES public.receipt_verifications(id) ON DELETE SET NULL,
  comment text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_deposit_transactions_chat_player
  ON public.deposit_transactions (chat_id, player_id, created_at DESC);

COMMIT;

NOTIFY pgrst, 'reload schema';