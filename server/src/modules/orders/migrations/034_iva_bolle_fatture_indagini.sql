-- Ordini e Magazzino v0.99.78 (CEO, 14/12/2026).
--  1. IVA indetraibile: le prestazioni sono esenti (art. 10), quindi l'IVA sugli acquisti è costo. Aliquota per articolo (22% predefinita).
--  2. Amazon Business operativo anche senza API: ordine fatto a mano sul sito e registrato sull'ordine della Suite.
--  3. Bolle di consegna: la casella bolle@ riceve le scansioni; la Suite le legge, le archivia e le riscontra con l'ordine d'acquisto
--     e con la giacenza. Gli ordini d'acquisto valgono ora anche per la merce custodita da Silva.
--  4. Fatture dei fornitori con riscontro a tre vie (ordine, entrata, fattura) e scadenza nello Scadenziario.
--  5. Indagini di mercato: richiesta d'offerta ai fornitori con pagina di risposta, confronto, prezzi e offerte di Amazon.
-- Idempotente.

ALTER TABLE articles ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5,2) NOT NULL DEFAULT 22 CHECK (vat_rate >= 0 AND vat_rate <= 100);
ALTER TABLE articles ADD COLUMN IF NOT EXISTS amazon_offer JSONB;                 -- ultima lettura del prezzo su Amazon Business: { price, list_price, at, in_offerta, risparmio_pct }
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amazon_manual BOOLEAN NOT NULL DEFAULT FALSE;   -- ordinato a mano sul sito di Amazon Business

-- ---- Bolle di consegna (DDT)
CREATE TABLE IF NOT EXISTS delivery_notes (
  id            SERIAL PRIMARY KEY,
  source        TEXT NOT NULL DEFAULT 'CASELLA' CHECK (source IN ('CASELLA','CARICATA')),
  graph_id      TEXT, received_at TIMESTAMPTZ, from_email TEXT, subject TEXT,
  filename      TEXT, mime TEXT, sha256 TEXT NOT NULL UNIQUE, file BYTEA,
  status        TEXT NOT NULL DEFAULT 'DA_VERIFICARE' CHECK (status IN ('DA_VERIFICARE','RISCONTRATA','NON_BOLLA','NON_LEGGIBILE','ARCHIVIATA')),
  metodo        TEXT, motivo TEXT,
  supplier_name TEXT, supplier_vat TEXT, supplier_id INT REFERENCES suppliers(id) ON DELETE SET NULL,
  ddt_number    TEXT, ddt_date DATE, order_ref TEXT, destination TEXT,
  lines         JSONB NOT NULL DEFAULT '[]',      -- [{ codice, descrizione, qty, unita, lotto, scadenza, article_id, come }]
  po_id         INT REFERENCES purchase_orders(id) ON DELETE SET NULL,
  riscontro     JSONB,                            -- esito del riscontro con l'ordine e con la giacenza
  reviewed_by   INT, reviewed_by_name TEXT, reviewed_at TIMESTAMPTZ, note TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS delivery_notes_status_idx ON delivery_notes (status, created_at DESC);
CREATE TABLE IF NOT EXISTS delivery_note_messages (graph_id TEXT PRIMARY KEY, received_at TIMESTAMPTZ, from_email TEXT, subject TEXT, esito TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
ALTER TABLE purchase_receipts ADD COLUMN IF NOT EXISTS delivery_note_id INT REFERENCES delivery_notes(id) ON DELETE SET NULL;

-- ---- Fatture dei fornitori
CREATE TABLE IF NOT EXISTS supplier_invoices (
  id            SERIAL PRIMARY KEY,
  supplier_id   INT NOT NULL REFERENCES suppliers(id),
  number        TEXT NOT NULL,
  invoice_date  DATE NOT NULL,
  due_date      DATE,
  net           NUMERIC(12,2) NOT NULL,            -- imponibile
  vat           NUMERIC(12,2) NOT NULL DEFAULT 0,  -- IVA (indetraibile: è costo)
  total         NUMERIC(12,2) NOT NULL,
  status        TEXT NOT NULL DEFAULT 'DA_RISCONTRARE' CHECK (status IN ('DA_RISCONTRARE','CONFORME','DIFFORME','APPROVATA','PAGATA','ANNULLATA')),
  riscontro     JSONB,
  filename      TEXT, mime TEXT, file BYTEA,
  note          TEXT,
  approved_by   INT, approved_by_name TEXT, approved_at TIMESTAMPTZ, approval_note TEXT,
  paid_at       DATE,
  created_by    INT, created_by_name TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (supplier_id, number, invoice_date)
);
CREATE TABLE IF NOT EXISTS supplier_invoice_lines (
  id          SERIAL PRIMARY KEY,
  invoice_id  INT NOT NULL REFERENCES supplier_invoices(id) ON DELETE CASCADE,
  po_line_id  INT REFERENCES purchase_order_lines(id) ON DELETE SET NULL,
  article_id  INT REFERENCES articles(id),
  description TEXT,
  qty         NUMERIC(12,2) NOT NULL CHECK (qty > 0),
  unit_price  NUMERIC(14,4) NOT NULL CHECK (unit_price >= 0),
  vat_rate    NUMERIC(5,2) NOT NULL DEFAULT 22
);
CREATE INDEX IF NOT EXISTS supplier_invoice_lines_po_idx ON supplier_invoice_lines (po_line_id);

-- ---- Indagini di mercato
CREATE TABLE IF NOT EXISTS market_surveys (
  id          SERIAL PRIMARY KEY,
  number      TEXT NOT NULL UNIQUE,
  title       TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'BOZZA' CHECK (status IN ('BOZZA','APERTA','CHIUSA','ANNULLATA')),
  deadline    DATE,
  notes       TEXT,
  created_by  INT, created_by_name TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  opened_at   TIMESTAMPTZ, closed_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS market_survey_items (
  id            SERIAL PRIMARY KEY,
  survey_id     INT NOT NULL REFERENCES market_surveys(id) ON DELETE CASCADE,
  article_id    INT NOT NULL REFERENCES articles(id),
  qty_year      INT,                               -- fabbisogno annuo stimato (confezioni), comunicato ai fornitori
  current_price NUMERIC(14,4),                     -- prezzo attuale alla data dell'indagine
  current_supplier TEXT,
  web           JSONB,                             -- risultati di Amazon e di Google alla data della ricerca
  web_at        TIMESTAMPTZ,
  UNIQUE (survey_id, article_id)
);
CREATE TABLE IF NOT EXISTS market_survey_invites (
  id           SERIAL PRIMARY KEY,
  survey_id    INT NOT NULL REFERENCES market_surveys(id) ON DELETE CASCADE,
  supplier_id  INT REFERENCES suppliers(id) ON DELETE SET NULL,
  name         TEXT NOT NULL,
  email        TEXT NOT NULL,
  origin       TEXT NOT NULL DEFAULT 'ATTUALE' CHECK (origin IN ('ATTUALE','MERCATO')),
  token_hash   TEXT NOT NULL UNIQUE,               -- SHA-256 del codice del collegamento: il codice in chiaro non si conserva
  sent_at      TIMESTAMPTZ, sent_status TEXT, reminders INT NOT NULL DEFAULT 0,
  opened_at    TIMESTAMPTZ, answered_at TIMESTAMPTZ, declined_at TIMESTAMPTZ,
  answer_note  TEXT, validity_days INT, payment_terms TEXT, contact TEXT,
  UNIQUE (survey_id, email)
);
CREATE TABLE IF NOT EXISTS market_survey_offers (
  id             SERIAL PRIMARY KEY,
  invite_id      INT NOT NULL REFERENCES market_survey_invites(id) ON DELETE CASCADE,
  item_id        INT NOT NULL REFERENCES market_survey_items(id) ON DELETE CASCADE,
  price          NUMERIC(14,4) CHECK (price IS NULL OR price >= 0),   -- prezzo a confezione, IVA esclusa
  supplier_code  TEXT, pack_label TEXT,
  lead_time_days INT, min_qty INT, note TEXT,
  adopted_at     TIMESTAMPTZ, adopted_by_name TEXT,
  UNIQUE (invite_id, item_id)
);
