-- Мягкое удаление: содержимое остаётся для восстановления из БД,
-- но не доступно через API, прежние ссылки или совместную сессию.
ALTER TABLE boards ADD COLUMN deleted_at timestamptz;
ALTER TABLE boards DROP CONSTRAINT boards_owner_id_task_id_key;
CREATE UNIQUE INDEX boards_active_owner_task_idx ON boards(owner_id, task_id) WHERE deleted_at IS NULL;
