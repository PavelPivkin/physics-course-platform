-- Учебные группы и когорты интенсива. Не связаны с группами недельной лиги (weekly_leagues.group_no).
CREATE TABLE groups (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind           text NOT NULL DEFAULT 'class' CHECK (kind IN ('class', 'cohort')),
  title          text NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  created_by     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  -- Ссылка-приглашение: токен остаётся в базе, пока группа жива; выключение закрывает вступление.
  invite_token   text NOT NULL UNIQUE,
  invite_enabled boolean NOT NULL DEFAULT true,
  archived_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Членство. Строка с left_at остаётся как история; повторное вступление очищает left_at.
-- label — личная подпись преподавателя («Маша К.»): её видят только преподаватели группы.
CREATE TABLE group_members (
  group_id  uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role      text NOT NULL CHECK (role IN ('teacher', 'student')),
  label     text CHECK (label IS NULL OR length(label) BETWEEN 1 AND 40),
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at   timestamptz,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX group_members_user_idx ON group_members (user_id) WHERE left_at IS NULL;

-- Доска может принадлежать группе: доступ участников выводится из членства, а не копируется в board_access.
ALTER TABLE boards ADD COLUMN group_id uuid REFERENCES groups(id) ON DELETE SET NULL;
CREATE INDEX boards_group_idx ON boards (group_id) WHERE group_id IS NOT NULL AND deleted_at IS NULL;

-- Одна доска задачи на владельца отдельно для личного пространства и для каждой группы.
DROP INDEX boards_active_owner_task_idx;
CREATE UNIQUE INDEX boards_active_owner_task_group_idx
  ON boards (owner_id, task_id, (COALESCE(group_id, '00000000-0000-0000-0000-000000000000'::uuid)))
  WHERE deleted_at IS NULL;
