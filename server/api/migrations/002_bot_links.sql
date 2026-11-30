-- Привязка второго мессенджера к существующему аккаунту.
-- Залогиненный пользователь открывает бота по ссылке `?start=link_<токен>`; бот подтверждает привязку.

CREATE TABLE bot_link_tokens (
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
  channel     text CHECK (channel IN ('max', 'telegram')),
  reason      text,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bot_link_tokens_user_idx ON bot_link_tokens (user_id);
CREATE INDEX bot_link_tokens_expires_idx ON bot_link_tokens (expires_at);
