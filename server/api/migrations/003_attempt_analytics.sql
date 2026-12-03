-- Журнал попыток для аналитики: какой вариант вопроса, с какого раза, сколько думал, что ответил.
-- Старые строки остаются валидными: новые поля имеют значения по умолчанию.
ALTER TABLE skill_attempts
  ADD COLUMN question_revision integer NOT NULL DEFAULT 1,
  ADD COLUMN instance_id       text    NOT NULL DEFAULT 'base',
  ADD COLUMN seed              bigint,
  ADD COLUMN session_id        text,
  ADD COLUMN context           text,
  ADD COLUMN response          jsonb,
  ADD COLUMN score             real    NOT NULL DEFAULT 0,
  ADD COLUMN max_score         real    NOT NULL DEFAULT 1,
  ADD COLUMN first_try         boolean NOT NULL DEFAULT false,
  ADD COLUMN hints_used        integer NOT NULL DEFAULT 0,
  ADD COLUMN timed_out         boolean NOT NULL DEFAULT false,
  ADD COLUMN skipped           boolean NOT NULL DEFAULT false,
  ADD COLUMN duration_ms       integer,
  ADD COLUMN time_limit_sec    integer,
  ADD COLUMN grader_version    text;

CREATE INDEX skill_attempts_question_idx ON skill_attempts (question_id, created_at DESC);
CREATE INDEX skill_attempts_skill_idx ON skill_attempts (skill, created_at DESC);
