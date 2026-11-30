-- Ordini e Magazzino v0.99.38 (CEO, 30/11/2026). Questa sezione ha effetti sul bilancio: ogni movimento è una riga datata e con il prezzo.
--  1. Magazzino Laboratorio: terzo magazzino, in due sezioni (Cold Room e Warm Room). Gli articoli (reagenti, calibratori, controlli,
--     consumabili) sono SOLO suoi (articles.source = 'LAB'): non sono ordinabili dalle strutture e non entrano nel catalogo.
--     La giacenza è la somma dei movimenti (lab_stock_movements, confezioni con segno). La situazione di partenza è il movimento
--     INIZIALE, con il prezzo a confezione del momento: il suo valore non cambia se poi cambia il prezzo dell'articolo.
--  2. Magazzino TD ospitato da una sede (Direzione Generale): la giacenza mensile di quella sede conta anche gli articoli interni e
--     alla conferma aggiorna la giacenza del Magazzino TD con una rettifica legata alla giacenza (stock_count_id).
-- Idempotente.
ALTER TABLE articles DROP CONSTRAINT IF EXISTS articles_source_check;
ALTER TABLE articles ADD CONSTRAINT articles_source_check CHECK (source IN ('MOD252','SILVA','MANUALE','TD','LAB'));
ALTER TABLE articles ADD COLUMN IF NOT EXISTS lab_section TEXT;
ALTER TABLE articles DROP CONSTRAINT IF EXISTS articles_lab_section_check;
ALTER TABLE articles ADD CONSTRAINT articles_lab_section_check CHECK (lab_section IS NULL OR lab_section IN ('COLD','WARM'));
ALTER TABLE articles DROP CONSTRAINT IF EXISTS articles_lab_ha_sezione;
ALTER TABLE articles ADD CONSTRAINT articles_lab_ha_sezione CHECK (source <> 'LAB' OR lab_section IS NOT NULL);
ALTER TABLE articles ADD COLUMN IF NOT EXISTS supplier TEXT;
ALTER TABLE articles ADD COLUMN IF NOT EXISTS supplier_code TEXT;
ALTER TABLE articles ADD COLUMN IF NOT EXISTS unit_price NUMERIC(12,2);           -- prezzo a confezione, IVA esclusa
ALTER TABLE articles ADD COLUMN IF NOT EXISTS price_verified BOOLEAN;             -- TRUE = verificato su contratto o offerta
ALTER TABLE articles ADD COLUMN IF NOT EXISTS price_source TEXT;
ALTER TABLE articles ADD COLUMN IF NOT EXISTS article_type TEXT;
ALTER TABLE articles ADD COLUMN IF NOT EXISTS platform TEXT;
ALTER TABLE articles ADD COLUMN IF NOT EXISTS sector TEXT;
ALTER TABLE articles ADD COLUMN IF NOT EXISTS long_description TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS articles_lab_supplier_code_uq ON articles (upper(supplier_code)) WHERE source = 'LAB';
INSERT INTO categories (code, name, icon, sort) VALUES ('LABORATORIO', 'Reagenti e consumabili di laboratorio', 'flask', 900) ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS lab_stock_movements (
  id             SERIAL PRIMARY KEY,
  article_id     INT NOT NULL REFERENCES articles(id),
  kind           TEXT NOT NULL CHECK (kind IN ('INIZIALE','CARICO','SCARICO','RETTIFICA')),
  qty            INT NOT NULL CHECK (qty <> 0),            -- confezioni con segno: INIZIALE e CARICO > 0, SCARICO < 0, RETTIFICA con il segno della correzione
  unit_price     NUMERIC(12,2),                            -- prezzo a confezione applicato al movimento (IVA esclusa); NULL = prezzo non noto
  movement_date  DATE NOT NULL,                            -- data di competenza del movimento
  lot            TEXT,
  expiry         DATE,
  note           TEXT,
  batch          TEXT,                                     -- importazione che ha generato la riga (per ritrovarla e stornarla insieme)
  user_id        INT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind IN ('INIZIALE','CARICO') AND qty > 0) OR (kind = 'SCARICO' AND qty < 0) OR kind = 'RETTIFICA')
);
CREATE INDEX IF NOT EXISTS lab_stock_movements_article_idx ON lab_stock_movements (article_id, movement_date);
-- una sola situazione di partenza per articolo
CREATE UNIQUE INDEX IF NOT EXISTS lab_stock_movements_iniziale_uq ON lab_stock_movements (article_id) WHERE kind = 'INIZIALE';

-- Magazzino TD: rettifiche nate dalla giacenza mensile della sede che lo ospita
ALTER TABLE td_stock_movements ADD COLUMN IF NOT EXISTS stock_count_id INT REFERENCES stock_counts(id) ON DELETE SET NULL;
-- sede che ospita il Magazzino TD: Direzione Generale, se in anagrafica ce n'è una sola con quel nome (altrimenti si sceglie dalla pagina)
INSERT INTO app_settings (key, value)
SELECT 'td_warehouse_struttura_id', min(id)::text FROM strutture_v WHERE origin = 'SITE' AND name ILIKE 'Direzione Generale%' HAVING count(*) = 1
ON CONFLICT (key) DO NOTHING;
