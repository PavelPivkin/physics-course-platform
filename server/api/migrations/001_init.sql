-- Этап 2: схема PostgreSQL для аккаунтов, экономики, друзей, дуэлей и лиг.
-- Миграции применяются по порядку именами файлов; применённые записаны в schema_migrations.

CREATE TABLE users (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name      text NOT NULL DEFAULT 'Гость',
  role              text NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'teacher', 'admin')),
  max_user_id       text UNIQUE,
  telegram_user_id  text UNIQUE,
  -- Канал уведомлений: бот, в чате с которым пользователь нажал «Запустить».
  notify_channel    text CHECK (notify_channel IN ('max', 'telegram')),
  notify_enabled    boolean NOT NULL DEFAULT true,
  friend_code       text NOT NULL UNIQUE,
  league_tier       smallint NOT NULL DEFAULT 1 CHECK (league_tier BETWEEN 1 AND 5),
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (max_user_id IS NOT NULL OR telegram_user_id IS NOT NULL)
);

-- Одноразовая сессия входа через бота: сайт ждёт, пока пользователь нажмёт «Запустить».
CREATE TABLE bot_login_sessions (
  token_hash   text PRIMARY KEY,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'consumed')),
  user_id      uuid REFERENCES users (id) ON DELETE CASCADE,
  channel      text CHECK (channel IN ('max', 'telegram')),
  is_new_user  boolean NOT NULL DEFAULT false,
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bot_login_sessions_expires_idx ON bot_login_sessions (expires_at);

CREATE TABLE sessions (
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE subscriptions (
  user_id      uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  tier         text NOT NULL DEFAULT 'intensive_paid',
  valid_until  date NOT NULL,
  source       text NOT NULL DEFAULT 'manual',
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Каноничное состояние игрока (то же PlayerState, что и в браузере).
CREATE TABLE player_state (
  user_id         uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  state           jsonb NOT NULL,
  guest_imported  boolean NOT NULL DEFAULT false,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- Идемпотентность: событие с тем же id повторно не применяется.
CREATE TABLE processed_events (
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  event_id    text NOT NULL,
  type        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, event_id)
);
CREATE INDEX processed_events_day_idx ON processed_events (user_id, created_at);

CREATE TABLE economy_ledger (
  id          bigserial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  event_id    text NOT NULL,
  currency    text NOT NULL CHECK (currency IN ('impulse', 'lumens')),
  amount      integer NOT NULL,
  reason      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX economy_ledger_user_idx ON economy_ledger (user_id, created_at DESC);

CREATE TABLE skill_attempts (
  id           bigserial PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  question_id  text NOT NULL,
  skill        text NOT NULL,
  source       text NOT NULL,
  correct      boolean NOT NULL,
  verified     boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX skill_attempts_user_idx ON skill_attempts (user_id, created_at DESC);

CREATE TABLE graph_progress (
  user_id            uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  node_id            text NOT NULL,
  completed_on       date NOT NULL,
  best_ratio         real NOT NULL,
  attempts           integer NOT NULL DEFAULT 1,
  last_refreshed_on  date,
  PRIMARY KEY (user_id, node_id)
);

-- Дружба хранится одной строкой на пару; user_a < user_b.
CREATE TABLE friendships (
  user_a         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  user_b         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at     timestamptz NOT NULL DEFAULT now(),
  pair_streak    integer NOT NULL DEFAULT 0,
  pair_last_on   date,
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b)
);
CREATE INDEX friendships_b_idx ON friendships (user_b);

CREATE TABLE duels (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenger_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  opponent_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  question_ids        text[] NOT NULL,
  status              text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'finished', 'expired')),
  challenger_correct  smallint,
  challenger_ms       integer,
  opponent_correct    smallint,
  opponent_ms         integer,
  winner_id           uuid REFERENCES users (id),
  expires_at          timestamptz NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (challenger_id <> opponent_id)
);
CREATE INDEX duels_challenger_idx ON duels (challenger_id, created_at DESC);
CREATE INDEX duels_opponent_idx ON duels (opponent_id, created_at DESC);

-- Лига недели: группа до 30 участников одного уровня; итоги подводит планировщик.
CREATE TABLE weekly_leagues (
  week_key   text NOT NULL,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  tier       smallint NOT NULL,
  group_no   integer NOT NULL,
  impulse    integer NOT NULL DEFAULT 0,
  settled    boolean NOT NULL DEFAULT false,
  PRIMARY KEY (week_key, user_id)
);
CREATE INDEX weekly_leagues_group_idx ON weekly_leagues (week_key, tier, group_no, impulse DESC);

CREATE TABLE push_subscriptions (
  id          bigserial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  endpoint    text NOT NULL UNIQUE,
  keys        jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Не отправляем одно и то же напоминание дважды за день.
CREATE TABLE notification_log (
  user_id  uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind     text NOT NULL,
  day      date NOT NULL,
  PRIMARY KEY (user_id, kind, day)
);
