-- Ordini e Magazzino v0.99.62 (CEO, 05/12/2026): ordine mensile del laboratorio.
-- Il laboratorio conta ogni mese il Magazzino Laboratorio; dalla conta la Suite calcola il consumo, la scorta obiettivo
-- ("gold standard" = consumo medio mensile x 1,5) e la quantità da ordinare (scorta obiettivo - giacenza). L'ordine è approvato dal
-- COO nella Suite; all'approvazione XLSX e PDF partono a Procurement e Finance. Idempotente.
CREATE TABLE IF NOT EXISTS lab_orders (
  id               SERIAL PRIMARY KEY,
  month            TEXT NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  count_date       DATE NOT NULL,                       -- data della conta
  period_from      DATE NOT NULL,                       -- conta precedente (o situazione di partenza): inizio del periodo di consumo
  days             INT NOT NULL,
  factor           NUMERIC(5,2) NOT NULL DEFAULT 1.5,   -- moltiplicatore del consumo per la scorta obiettivo
  status           TEXT NOT NULL DEFAULT 'DA_APPROVARE' CHECK (status IN ('DA_APPROVARE','APPROVATO','ANNULLATO')),
  note             TEXT,
  counted_by       INT, counted_by_name TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_by      INT, approved_by_name TEXT, approved_at TIMESTAMPTZ,
  sent_at          TIMESTAMPTZ, sent_to TEXT, sent_status TEXT,
  cancelled_at     TIMESTAMPTZ, cancelled_by_name TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS lab_orders_month_uq ON lab_orders (month) WHERE status <> 'ANNULLATO';
CREATE TABLE IF NOT EXISTS lab_order_lines (
  id             SERIAL PRIMARY KEY,
  order_id       INT NOT NULL REFERENCES lab_orders(id) ON DELETE CASCADE,
  article_id     INT NOT NULL REFERENCES articles(id),
  stock_before   INT NOT NULL,                 -- giacenza a sistema prima della conta
  stock          INT NOT NULL,                 -- giacenza contata
  consumption    NUMERIC(12,2) NOT NULL,       -- consumo del periodo riportato a 30 giorni
  avg_consumption NUMERIC(12,2) NOT NULL,      -- media con i mesi precedenti (fino a tre)
  months_used    INT NOT NULL DEFAULT 1,
  target         INT NOT NULL,                 -- scorta obiettivo (gold standard)
  qty_proposed   INT NOT NULL,
  qty            INT NOT NULL CHECK (qty >= 0),
  unit_price     NUMERIC(12,2),
  UNIQUE (order_id, article_id)
);
ALTER TABLE lab_stock_movements ADD COLUMN IF NOT EXISTS lab_order_id INT REFERENCES lab_orders(id) ON DELETE SET NULL;
INSERT INTO app_settings (key, value) VALUES
  ('lab_order_recipients', 'acquisti@toscanadiagnostica.it, amministrazione@toscanadiagnostica.it'),
  ('lab_order_approvers', ''),
  ('lab_order_factor', '1.5')
ON CONFLICT (key) DO NOTHING;
