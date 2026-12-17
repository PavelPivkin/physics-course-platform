-- Личные подписи преподавателя и домашние работы для ученика без группы.
CREATE TABLE student_labels (
  teacher_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 40),
  PRIMARY KEY (teacher_id, student_id),
  CHECK (teacher_id <> student_id)
);

ALTER TABLE assignments ALTER COLUMN group_id DROP NOT NULL;
ALTER TABLE assignments ADD COLUMN student_id uuid REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE assignments ADD CONSTRAINT assignments_one_recipient
  CHECK ((group_id IS NOT NULL) <> (student_id IS NOT NULL));
CREATE INDEX assignments_student_idx ON assignments (student_id, created_by, created_at DESC)
  WHERE student_id IS NOT NULL;
