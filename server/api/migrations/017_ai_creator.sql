-- Служебная роль нейросети: вечный API-токен, без входа через мессенджер.

ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('student', 'teacher', 'admin', 'creator', 'ai-creator'));

ALTER TABLE users DROP CONSTRAINT users_check;
ALTER TABLE users ADD CONSTRAINT users_check
  CHECK (
    role = 'ai-creator'
    OR max_user_id IS NOT NULL
    OR telegram_user_id IS NOT NULL
  );

CREATE TABLE api_tokens (
  token_hash   text PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name         text NOT NULL DEFAULT 'ai-creator' CHECK (char_length(name) BETWEEN 1 AND 80),
  created_at   timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz,
  last_used_at timestamptz
);

CREATE INDEX api_tokens_user_idx ON api_tokens (user_id) WHERE revoked_at IS NULL;

INSERT INTO users (id, display_name, role, friend_code, notify_enabled)
VALUES (
  '00000000-0000-4000-8000-00000000a1c0',
  'AI Creator',
  'ai-creator',
  'PHYSAI01',
  false
)
ON CONFLICT (id) DO NOTHING;
