-- Ordini v0.99.83 (CEO, 16/12/2026).
-- 1) DDT del Magazzino TD: ogni uscita verso il destinatario emette un documento di trasporto numerato (progressivo per anno), in PDF
--    su carta intestata, trasmesso al vettore (Silva) con luogo di ritiro e luogo di consegna.
-- 2) Clienti Service: non tengono giacenza. Il materiale consegnato è considerato consumato alla consegna: le confezioni ancora
--    "in giacenza" presso i clienti passano a IN_USO (il registro unico scrive il consumo). Idempotente.
CREATE TABLE IF NOT EXISTS ddt (
  id            SERIAL PRIMARY KEY,
  year          INT NOT NULL,
  seq           INT NOT NULL,
  number        TEXT NOT NULL UNIQUE,
  order_id      INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  issued_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  pickup        JSONB NOT NULL,          -- luogo di ritiro { name, address, zip, city, province, phone }
  recipient     JSONB NOT NULL,          -- destinatario { name, vat_number, address, zip, city, province }
  destination   JSONB NOT NULL,          -- luogo di destinazione { name, address, zip, city, province, phone, referente }
  causale       TEXT NOT NULL,
  aspetto       TEXT,
  colli         INT NOT NULL DEFAULT 1 CHECK (colli > 0),
  carrier       TEXT NOT NULL,
  note          TEXT,
  lines         JSONB NOT NULL,          -- [{ code, name, pack_label, qty, lots: [{ lot, expiry, qty }] }]
  pdf           BYTEA,
  carrier_email TEXT,
  carrier_email_at TIMESTAMPTZ,
  carrier_email_status TEXT,
  user_id       INT,
  user_name     TEXT,
  UNIQUE (year, seq)
);
CREATE INDEX IF NOT EXISTS ddt_order_idx ON ddt (order_id);
INSERT INTO app_settings (key, value) VALUES ('ddt_carrier_name', 'Silva') ON CONFLICT (key) DO NOTHING;

UPDATE packages p SET status = 'IN_USO', used_at = coalesce(p.used_at, p.received_at, now())
 WHERE p.status = 'RICEVUTO' AND p.struttura_id IN (SELECT id FROM strutture_v WHERE kind = 'CLIENTE');
