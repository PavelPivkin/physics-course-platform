ALTER TABLE boards ADD COLUMN link_token text;
ALTER TABLE boards ADD COLUMN link_role text CHECK (link_role IN ('viewer', 'editor'));
ALTER TABLE boards ADD CONSTRAINT boards_link_settings CHECK ((link_token IS NULL) = (link_role IS NULL));

-- Доступ появляется после перехода по ссылке авторизованным пользователем.
-- Замена или отключение токена аннулирует только выданные по нему права.
CREATE TABLE board_link_access (
  board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token text NOT NULL,
  PRIMARY KEY (board_id, user_id)
);
