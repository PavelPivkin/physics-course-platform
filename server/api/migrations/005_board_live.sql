-- Только координатор активной P2P-сессии может сохранять доску.
-- Срок действия освобождает доску после падения процесса API.
ALTER TABLE boards ADD COLUMN live_epoch uuid,
                   ADD COLUMN live_until timestamptz;
