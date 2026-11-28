-- Comunicazione v0.99.16 (CEO, 28/11/2026: "Le statistiche sono essenziali per questo widget"): esito di ogni messaggio dopo la
-- partenza. Email: eventi ricevuti dal fornitore (consegna, apertura, clic, rimbalzo, reclamo, disiscrizione). SMS: stato di consegna
-- letto dal fornitore. Idempotente.
ALTER TABLE invii ADD COLUMN IF NOT EXISTS consegnato_il TIMESTAMPTZ;
ALTER TABLE invii ADD COLUMN IF NOT EXISTS aperto_il TIMESTAMPTZ;
ALTER TABLE invii ADD COLUMN IF NOT EXISTS aperture INT NOT NULL DEFAULT 0;
ALTER TABLE invii ADD COLUMN IF NOT EXISTS clic_il TIMESTAMPTZ;
ALTER TABLE invii ADD COLUMN IF NOT EXISTS clic INT NOT NULL DEFAULT 0;
ALTER TABLE invii ADD COLUMN IF NOT EXISTS rimbalzo TEXT;          -- DEFINITIVO, TEMPORANEO
ALTER TABLE invii ADD COLUMN IF NOT EXISTS reclamo_il TIMESTAMPTZ;
ALTER TABLE invii ADD COLUMN IF NOT EXISTS esito TEXT;             -- ultimo stato dichiarato dal fornitore
ALTER TABLE invii ADD COLUMN IF NOT EXISTS verificato_il TIMESTAMPTZ;
ALTER TABLE invii ADD COLUMN IF NOT EXISTS lista TEXT;             -- lista da cui arriva il destinatario
ALTER TABLE invii DROP CONSTRAINT IF EXISTS invii_rimbalzo_check;
ALTER TABLE invii ADD CONSTRAINT invii_rimbalzo_check CHECK (rimbalzo IS NULL OR rimbalzo IN ('DEFINITIVO','TEMPORANEO'));
CREATE INDEX IF NOT EXISTS invii_fornitore_idx ON invii (fornitore_id) WHERE fornitore_id IS NOT NULL;
-- Clic per collegamento (quale collegamento della campagna è stato seguito, da quante persone)
CREATE TABLE IF NOT EXISTS clic (
  id          BIGSERIAL PRIMARY KEY,
  campagna_id INT NOT NULL REFERENCES campagne(id) ON DELETE CASCADE,
  invio_id    BIGINT NOT NULL REFERENCES invii(id) ON DELETE CASCADE,
  link        TEXT NOT NULL,
  n           INT NOT NULL DEFAULT 1,
  primo_il    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (invio_id, link)
);
CREATE INDEX IF NOT EXISTS clic_campagna_idx ON clic (campagna_id);
