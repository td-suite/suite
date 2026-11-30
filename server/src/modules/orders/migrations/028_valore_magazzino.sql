-- Ordini v0.99.40 (CEO, 30/11/2026): "Valore di magazzino", la sezione che raccoglie i tre magazzini (Esterno, TD, Laboratorio) con il
-- loro valore. È il dato che va a bilancio: il valore vivo è provvisorio, quello che conta è la CHIUSURA, una fotografia riga per riga
-- (articolo, quantità, prezzo, valore) con impronta SHA-256, che nessuno può modificare né cancellare (lo impedisce il database).
-- Idempotente.

-- Prezzo unitario a quattro decimali: nel Magazzino Esterno la giacenza può essere a pezzi (una provetta costa centesimi)
ALTER TABLE articles ALTER COLUMN unit_price TYPE NUMERIC(14,4);

-- Storico dei prezzi: ogni cambio di prezzo resta scritto (chi, quando, da quanto a quanto, con quale documento)
CREATE TABLE IF NOT EXISTS article_price_history (
  id          SERIAL PRIMARY KEY,
  article_id  INT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  old_price   NUMERIC(14,4),
  new_price   NUMERIC(14,4),
  verified    BOOLEAN,
  source      TEXT,
  origin      TEXT NOT NULL DEFAULT 'MANUALE' CHECK (origin IN ('MANUALE','LISTINO')),
  user_id     INT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS article_price_history_article_idx ON article_price_history (article_id, created_at DESC);

-- Chiusure di magazzino. Una data può avere più versioni: vale l'ultima, le precedenti restano consultabili.
CREATE TABLE IF NOT EXISTS inventory_closings (
  id               SERIAL PRIMARY KEY,
  closing_date     DATE NOT NULL,
  version          INT NOT NULL DEFAULT 1,
  label            TEXT NOT NULL,
  note             TEXT,
  totals           JSONB NOT NULL,                 -- totali per magazzino e complessivo, come calcolati alla chiusura
  reserves         JSONB NOT NULL DEFAULT '[]',    -- riserve dichiarate alla chiusura (prezzi mancanti o non verificati, dati non aggiornati)
  external_feed_at TIMESTAMPTZ,                    -- ultima lettura del Magazzino Esterno su cui si basa la chiusura
  lines_count      INT NOT NULL,
  hash             TEXT NOT NULL,                  -- SHA-256 di data, versione e righe
  user_id          INT,
  user_name        TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (closing_date, version)
);
CREATE TABLE IF NOT EXISTS inventory_closing_lines (
  id             SERIAL PRIMARY KEY,
  closing_id     INT NOT NULL REFERENCES inventory_closings(id),
  n              INT NOT NULL,                     -- posizione della riga nella chiusura
  warehouse      TEXT NOT NULL CHECK (warehouse IN ('ESTERNO','TD','LAB')),
  section        TEXT,                             -- Magazzino Laboratorio: COLD o WARM
  article_id     INT,                              -- senza vincolo: la riga resta anche se l'articolo cambia o sparisce
  code           TEXT NOT NULL,
  name           TEXT NOT NULL,
  supplier       TEXT,
  unit           TEXT,
  qty            NUMERIC(14,2) NOT NULL,
  unit_price     NUMERIC(14,4),                    -- NULL = prezzo non noto: riga non valorizzata
  price_verified BOOLEAN,
  price_source   TEXT,
  value          NUMERIC(14,2),
  UNIQUE (closing_id, n)
);
-- Nessuna modifica e nessuna cancellazione, da nessuna strada
CREATE OR REPLACE FUNCTION inventory_closing_immutabile() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Le chiusure di magazzino non si modificano e non si cancellano: registra una nuova versione';
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS inventory_closings_immutabile ON inventory_closings;
CREATE TRIGGER inventory_closings_immutabile BEFORE UPDATE OR DELETE ON inventory_closings FOR EACH ROW EXECUTE FUNCTION inventory_closing_immutabile();
DROP TRIGGER IF EXISTS inventory_closing_lines_immutabile ON inventory_closing_lines;
CREATE TRIGGER inventory_closing_lines_immutabile BEFORE UPDATE OR DELETE ON inventory_closing_lines FOR EACH ROW EXECUTE FUNCTION inventory_closing_immutabile();
