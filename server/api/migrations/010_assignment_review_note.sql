-- Пояснение преподавателя, почему пункт вернули. Стирается при повторной сдаче и при принятии.
ALTER TABLE assignment_progress
  ADD COLUMN review_note text CHECK (review_note IS NULL OR length(review_note) BETWEEN 1 AND 400);
