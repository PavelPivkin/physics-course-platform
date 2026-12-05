-- «Борьба умов»: пошаговая асинхронная дуэль 1×1 (6 раундов, при равенстве — дополнительный раунд)
-- и достижения игроков.

CREATE TABLE battles (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenger_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  opponent_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status             text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'finished', 'expired')),
  -- NULL при ничьей и при `expired`.
  winner_id          uuid REFERENCES users (id) ON DELETE SET NULL,
  reason             text CHECK (reason IS NULL OR reason IN ('score', 'early', 'extra', 'draw', 'forfeit')),
  -- До этого времени нужно сыграть свою часть; срок переносится при каждом переходе хода.
  turn_deadline_at   timestamptz NOT NULL,
  challenger_seen    boolean NOT NULL DEFAULT false,
  opponent_seen      boolean NOT NULL DEFAULT false,
  -- Что получил игрок за матч: { lumens, impulse, achievements: [id] }. Показывается на экране наград.
  challenger_reward  jsonb,
  opponent_reward    jsonb,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  finished_at        timestamptz,
  CHECK (challenger_id <> opponent_id)
);
CREATE INDEX battles_challenger_idx ON battles (challenger_id, created_at DESC);
CREATE INDEX battles_opponent_idx ON battles (opponent_id, created_at DESC);
CREATE INDEX battles_open_deadline_idx ON battles (turn_deadline_at) WHERE status = 'open';

CREATE TABLE battle_rounds (
  battle_id           uuid NOT NULL REFERENCES battles (id) ON DELETE CASCADE,
  round_no            smallint NOT NULL CHECK (round_no BETWEEN 1 AND 7),
  kind                text NOT NULL DEFAULT 'normal' CHECK (kind IN ('normal', 'extra')),
  -- Тема и вопросы появляются после выбора (в дополнительном раунде сервер выбирает случайно).
  topic               text,
  -- Три темы на выбор: фиксируются при создании раунда, чтобы перезагрузка не меняла выбор.
  choices             text[] NOT NULL DEFAULT '{}',
  questions           jsonb,
  -- Число верных ответов; NULL, пока игрок не закончил раунд.
  challenger_correct  smallint CHECK (challenger_correct BETWEEN 0 AND 3),
  opponent_correct    smallint CHECK (opponent_correct BETWEEN 0 AND 3),
  created_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (battle_id, round_no)
);

CREATE TABLE battle_answers (
  battle_id    uuid NOT NULL,
  round_no     smallint NOT NULL,
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  q_index      smallint NOT NULL CHECK (q_index BETWEEN 0 AND 2),
  limit_sec    integer NOT NULL CHECK (limit_sec > 0),
  -- Время считает сервер: `opened_at` фиксируется один раз, перезагрузка страницы не даёт новых секунд.
  opened_at    timestamptz NOT NULL,
  answered_at  timestamptz,
  response     jsonb,
  correct      boolean,
  timed_out    boolean NOT NULL DEFAULT false,
  PRIMARY KEY (battle_id, round_no, user_id, q_index),
  FOREIGN KEY (battle_id, round_no) REFERENCES battle_rounds (battle_id, round_no) ON DELETE CASCADE
);
CREATE INDEX battle_answers_user_idx ON battle_answers (user_id);

-- Достижения: реестр лежит в коде (`src/data/achievements.ts`), здесь только факт получения.
CREATE TABLE user_achievements (
  user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  achievement_id  text NOT NULL CHECK (length(achievement_id) BETWEEN 1 AND 80),
  earned_at       timestamptz NOT NULL DEFAULT now(),
  battle_id       uuid REFERENCES battles (id) ON DELETE SET NULL,
  -- Когда игрок увидел достижение на экране наград.
  shown_at        timestamptz,
  PRIMARY KEY (user_id, achievement_id)
);
