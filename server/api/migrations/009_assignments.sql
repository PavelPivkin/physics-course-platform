-- Домашние работы группы: черновик, публикация, пункты из банка и прогресс ученика.
CREATE TABLE assignments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id      uuid NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  created_by    uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  title         text NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed')),
  published_at  timestamptz,
  due_at        timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assignments_group_idx ON assignments (group_id, created_at DESC);

CREATE TABLE assignment_items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id    uuid NOT NULL REFERENCES assignments (id) ON DELETE CASCADE,
  position         integer NOT NULL CHECK (position >= 0),
  source_kind      text NOT NULL CHECK (source_kind IN ('question', 'board_task', 'offline')),
  source_id        text NOT NULL CHECK (length(source_id) BETWEEN 1 AND 300),
  source_revision  integer NOT NULL DEFAULT 1 CHECK (source_revision >= 1),
  mode             text NOT NULL CHECK (mode IN ('auto', 'board_guided', 'offline')),
  required         boolean NOT NULL DEFAULT true,
  points           integer NOT NULL DEFAULT 1 CHECK (points BETWEEN 0 AND 100),
  UNIQUE (assignment_id, position)
);
CREATE INDEX assignment_items_assignment_idx ON assignment_items (assignment_id, position);

CREATE TABLE assignment_progress (
  assignment_id  uuid NOT NULL REFERENCES assignments (id) ON DELETE CASCADE,
  user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  item_id        uuid NOT NULL REFERENCES assignment_items (id) ON DELETE CASCADE,
  status         text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'submitted', 'confirmed', 'returned')),
  submitted_at   timestamptz,
  reviewed_at    timestamptz,
  reviewed_by    uuid REFERENCES users (id) ON DELETE SET NULL,
  PRIMARY KEY (assignment_id, user_id, item_id)
);
CREATE INDEX assignment_progress_user_idx ON assignment_progress (user_id, assignment_id);

-- Публикация и дедлайн разных работ не должны схлопываться в одну запись за день.
ALTER TABLE notification_log ADD COLUMN subject_id text NOT NULL DEFAULT '';
ALTER TABLE notification_log DROP CONSTRAINT notification_log_pkey;
ALTER TABLE notification_log ADD PRIMARY KEY (user_id, kind, day, subject_id);
