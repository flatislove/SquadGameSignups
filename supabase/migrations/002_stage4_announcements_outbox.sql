-- Stage 4: persisted announcement content, scheduled publication and idempotent outbox events.

ALTER TABLE public.announcements
    ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS body text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS publish_at timestamptz;

ALTER TABLE public.outbox_events
    ADD COLUMN IF NOT EXISTS idempotency_key text;

UPDATE public.outbox_events
SET idempotency_key = event_type || ':' || aggregate_type || ':' || aggregate_id
WHERE idempotency_key IS NULL;

ALTER TABLE public.outbox_events
    ALTER COLUMN idempotency_key SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_outbox_events_idempotency_key
    ON public.outbox_events (idempotency_key);