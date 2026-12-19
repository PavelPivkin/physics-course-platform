-- Личная доска пункта домашней работы: отдельна от общей guided-доски задачи
-- и доступна только владельцу.
ALTER TABLE boards ADD COLUMN assignment_id uuid REFERENCES assignments(id) ON DELETE CASCADE;
ALTER TABLE boards ADD COLUMN assignment_item_id uuid REFERENCES assignment_items(id) ON DELETE CASCADE;
ALTER TABLE boards ADD CONSTRAINT boards_homework_pair
  CHECK ((assignment_id IS NULL) = (assignment_item_id IS NULL));

DROP INDEX boards_active_owner_task_group_idx;
CREATE UNIQUE INDEX boards_active_owner_task_group_idx
  ON boards (owner_id, task_id, (COALESCE(group_id, '00000000-0000-0000-0000-000000000000'::uuid)))
  WHERE deleted_at IS NULL AND assignment_item_id IS NULL;

CREATE UNIQUE INDEX boards_active_owner_assignment_item_idx
  ON boards (owner_id, assignment_item_id)
  WHERE deleted_at IS NULL AND assignment_item_id IS NOT NULL;
