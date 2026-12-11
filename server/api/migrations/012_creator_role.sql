-- Роль автора контента: ведёт группы как преподаватель и позже правит банк задач.

ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('student', 'teacher', 'admin', 'creator'));
