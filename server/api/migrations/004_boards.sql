CREATE TABLE boards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  task_id text,
  task_revision integer,
  document jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, task_id)
);
CREATE INDEX boards_owner_updated_idx ON boards(owner_id, updated_at DESC);

-- Владелец хранится только в boards. Здесь — предоставленные им права других людей.
CREATE TABLE board_access (
  board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('viewer', 'editor')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, user_id)
);
CREATE INDEX board_access_user_idx ON board_access(user_id);

CREATE FUNCTION board_access_non_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM boards WHERE id = NEW.board_id AND owner_id = NEW.user_id) THEN
    RAISE EXCEPTION 'Owner is not a board access member';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER board_access_non_owner BEFORE INSERT OR UPDATE ON board_access
FOR EACH ROW EXECUTE FUNCTION board_access_non_owner();
