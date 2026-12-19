-- Тематические тесты: правила выборки из банка, не копии вопросов.

CREATE TABLE tests (
  id                  text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9._-]{0,79}$'),
  revision            integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  status              text NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
  title               text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 240),
  eyebrow             text NOT NULL DEFAULT '' CHECK (char_length(eyebrow) <= 240),
  description         text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  topic_ids           text[] NOT NULL DEFAULT '{}',
  tags                text[] NOT NULL DEFAULT '{}',
  section             text NOT NULL CHECK (char_length(section) BETWEEN 1 AND 80),
  show_on_topic_page  boolean NOT NULL DEFAULT true,
  theory_ref          jsonb NOT NULL,
  core_question_ids   text[] NOT NULL DEFAULT '{}',
  variable_pools      jsonb NOT NULL DEFAULT '[]'::jsonb,
  pass_ratio          real NOT NULL CHECK (pass_ratio > 0 AND pass_ratio <= 1),
  legacy_path         text CHECK (legacy_path IS NULL OR char_length(legacy_path) <= 120),
  created_by          uuid REFERENCES users (id) ON DELETE SET NULL,
  updated_by          uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  archived_at         timestamptz
);

CREATE INDEX tests_status_idx ON tests (status);
CREATE INDEX tests_updated_idx ON tests (updated_at DESC, id DESC);
