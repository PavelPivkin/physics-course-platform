-- Исходящие сообщения Telegram: VPS не достаёт до api.telegram.org, их отправляет внешний ретранслятор.

CREATE TABLE telegram_outbox (
  id bigserial PRIMARY KEY,
  chat_id text NOT NULL,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  error text
);

CREATE INDEX telegram_outbox_pending ON telegram_outbox (id) WHERE sent_at IS NULL;
