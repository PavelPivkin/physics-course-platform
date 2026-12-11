-- Банк задач: вопросы с автопроверкой и задачи для доски.
-- Сцены хранятся отдельно, чтобы списки не тянули тяжёлые документы.

CREATE TABLE bank_items (
  id                 text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9._-]{0,79}$'),
  kind               text NOT NULL CHECK (kind IN ('single', 'multi', 'number', 'cloze', 'match', 'custom', 'board')),
  revision           integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  status             text NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
  title              text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 240),
  statement          text NOT NULL CHECK (char_length(statement) BETWEEN 1 AND 8000),
  explanation        text NOT NULL DEFAULT '' CHECK (char_length(explanation) <= 8000),
  node               text NOT NULL DEFAULT '' CHECK (char_length(node) <= 80),
  section_id         text NOT NULL CHECK (char_length(section_id) BETWEEN 1 AND 40),
  topic_ids          text[] NOT NULL DEFAULT '{}',
  skill_ids          text[] NOT NULL DEFAULT '{}',
  tags               text[] NOT NULL DEFAULT '{}',
  level              smallint CHECK (level IS NULL OR level IN (1, 2, 3)),
  oge_task           smallint CHECK (oge_task IS NULL OR oge_task BETWEEN 1 AND 22),
  time_limit_sec     integer CHECK (time_limit_sec IS NULL OR time_limit_sec BETWEEN 1 AND 3600),
  needs_visual       text CHECK (needs_visual IS NULL OR needs_visual IN ('graph', 'illustration')),
  source             jsonb NOT NULL DEFAULT '{"type":"author","title":""}'::jsonb,
  theory_ref         jsonb,
  typical_errors     text[] NOT NULL DEFAULT '{}',
  in_variable_pools  boolean NOT NULL DEFAULT true,
  payload            jsonb NOT NULL DEFAULT '{}'::jsonb,
  variants           jsonb,
  scene_kind         text,
  created_by         uuid REFERENCES users (id) ON DELETE SET NULL,
  updated_by         uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  archived_at        timestamptz
);

CREATE INDEX bank_items_kind_idx ON bank_items (kind);
CREATE INDEX bank_items_status_idx ON bank_items (status);
CREATE INDEX bank_items_section_idx ON bank_items (section_id);
CREATE INDEX bank_items_level_idx ON bank_items (level);
CREATE INDEX bank_items_oge_idx ON bank_items (oge_task);
CREATE INDEX bank_items_updated_idx ON bank_items (updated_at DESC, id DESC);
CREATE INDEX bank_items_topic_idx ON bank_items USING gin (topic_ids);
CREATE INDEX bank_items_skill_idx ON bank_items USING gin (skill_ids);
CREATE INDEX bank_items_tags_idx ON bank_items USING gin (tags);
CREATE INDEX bank_items_search_idx ON bank_items USING gin (
  to_tsvector('russian', coalesce(title, '') || ' ' || coalesce(statement, ''))
);

CREATE TABLE bank_item_scenes (
  item_id    text PRIMARY KEY REFERENCES bank_items (id) ON DELETE CASCADE,
  document   jsonb NOT NULL,
  revision   integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_by uuid REFERENCES users (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bank_item_revisions (
  item_id    text NOT NULL REFERENCES bank_items (id) ON DELETE CASCADE,
  revision   integer NOT NULL CHECK (revision > 0),
  item       jsonb NOT NULL,
  scene      jsonb,
  comment    text CHECK (comment IS NULL OR char_length(comment) <= 400),
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, revision)
);
