-- Ordini e Magazzino v0.99.76 (CEO, 14/12/2026): riorganizzazione sul modello SAP, primo passo. NESSUN dato viene spostato o riscritto:
-- le quattro giacenze (Magazzino Esterno letto da Silva, Magazzino TD, Magazzino Laboratorio, sedi) restano nelle loro tabelle e
-- vengono lette insieme da due viste: giacenze_v (una riga per ubicazione e articolo) e movimenti_v (registro unico dei movimenti).
-- Il valore di magazzino e le chiusure per il bilancio non cambiano. In più nasce l'anagrafica dei fornitori. Idempotente.

-- Fornitori e operatori logistici. channel: come parte l'ordine (API di Amazon Business, API di Silva, email).
CREATE TABLE IF NOT EXISTS suppliers (
  id             SERIAL PRIMARY KEY,
  code           TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  role           TEXT NOT NULL DEFAULT 'FORNITORE' CHECK (role IN ('FORNITORE','OPERATORE_LOGISTICO')),
  channel        TEXT NOT NULL DEFAULT 'EMAIL' CHECK (channel IN ('EMAIL','AMAZON_API','SILVA_API')),
  vat_number     TEXT,
  email          TEXT,
  phone          TEXT,
  contact        TEXT,
  lead_time_days INT CHECK (lead_time_days IS NULL OR lead_time_days >= 0),
  min_order      NUMERIC(12,2),
  payment_terms  TEXT,
  notes          TEXT,
  active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS suppliers_name_uq ON suppliers (lower(name));
ALTER TABLE articles ADD COLUMN IF NOT EXISTS supplier_id INT REFERENCES suppliers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS articles_supplier_idx ON articles (supplier_id);

INSERT INTO suppliers (code, name, role, channel, notes) VALUES
  ('SILVA', 'Silva Group', 'OPERATORE_LOGISTICO', 'SILVA_API', 'Gestore del Magazzino Esterno: giacenze, destinazioni e ordini via API Silva v1'),
  ('AMAZON', 'Amazon Business', 'FORNITORE', 'AMAZON_API', 'Spese minute e cancelleria: ordini via Ordering API')
ON CONFLICT DO NOTHING;
-- un fornitore per ogni nome già scritto sugli articoli (in gran parte reagenti del Magazzino Laboratorio)
INSERT INTO suppliers (code, name)
SELECT 'F-' || lpad((row_number() OVER (ORDER BY n))::text, 4, '0'), n
  FROM (SELECT DISTINCT ON (lower(btrim(supplier))) btrim(supplier) AS n FROM articles WHERE btrim(coalesce(supplier, '')) <> '' ORDER BY lower(btrim(supplier)), btrim(supplier)) x
 WHERE NOT EXISTS (SELECT 1 FROM suppliers s WHERE lower(s.name) = lower(x.n)) AND NOT EXISTS (SELECT 1 FROM suppliers WHERE code LIKE 'F-%')
ON CONFLICT DO NOTHING;
UPDATE articles a SET supplier_id = s.id FROM suppliers s WHERE a.supplier_id IS NULL AND btrim(coalesce(a.supplier, '')) <> '' AND lower(s.name) = lower(btrim(a.supplier));
UPDATE articles a SET supplier_id = s.id FROM suppliers s WHERE a.supplier_id IS NULL AND a.source = 'AMAZON' AND s.code = 'AMAZON';

-- Giacenza unica: una riga per ubicazione e articolo. Ubicazioni: ESTERNO, TD, LAB_COLD, LAB_WARM, SEDE_<id struttura>.
CREATE OR REPLACE VIEW giacenze_v AS
SELECT 'ESTERNO'::text AS ubicazione, 'ESTERNO'::text AS kind, NULL::int AS struttura_id, w.article_id, sum(w.qty)::numeric AS qty, max(w.unit) AS unit, min(w.expiry) AS next_expiry
  FROM warehouse_stock w WHERE w.current GROUP BY w.article_id HAVING sum(w.qty) <> 0
UNION ALL
SELECT 'TD', 'TD', NULL, m.article_id, sum(m.qty)::numeric, NULL, NULL FROM td_stock_movements m GROUP BY m.article_id HAVING sum(m.qty) <> 0
UNION ALL
SELECT 'LAB_' || coalesce(a.lab_section, 'WARM'), 'LAB', NULL, m.article_id, sum(m.qty)::numeric, NULL, NULL
  FROM lab_stock_movements m JOIN articles a ON a.id = m.article_id GROUP BY m.article_id, a.lab_section HAVING sum(m.qty) <> 0
UNION ALL
SELECT 'SEDE_' || p.struttura_id, 'SEDE', p.struttura_id, p.article_id, count(*)::numeric, NULL, min(p.expiry)
  FROM packages p WHERE p.status = 'RICEVUTO' GROUP BY p.struttura_id, p.article_id;

-- Registro unico dei movimenti. tipo: INIZIALE, ENTRATA, TRASFERIMENTO (uscita verso una sede), CONSUMO, RETTIFICA. qty con segno.
-- Il Magazzino Esterno non ha movimenti nella Suite: la sua giacenza è la lettura di Silva.
CREATE OR REPLACE VIEW movimenti_v AS
SELECT 'TD'::text AS fonte, m.created_at AS at, 'TD'::text AS ubicazione, 'TD'::text AS kind, NULL::int AS struttura_id, m.article_id,
       CASE m.kind WHEN 'CARICO' THEN 'ENTRATA' WHEN 'USCITA' THEN 'TRASFERIMENTO' ELSE 'RETTIFICA' END AS tipo, m.qty::numeric AS qty, m.order_id, m.lot, m.expiry, m.note, m.user_id
  FROM td_stock_movements m
UNION ALL
SELECT 'LAB', (m.movement_date::timestamp AT TIME ZONE 'Europe/Rome') + interval '12 hours', 'LAB_' || coalesce(a.lab_section, 'WARM'), 'LAB', NULL, m.article_id,
       CASE m.kind WHEN 'INIZIALE' THEN 'INIZIALE' WHEN 'CARICO' THEN 'ENTRATA' WHEN 'SCARICO' THEN 'CONSUMO' ELSE 'RETTIFICA' END, m.qty::numeric, NULL::int, m.lot, m.expiry, m.note, m.user_id
  FROM lab_stock_movements m JOIN articles a ON a.id = m.article_id
UNION ALL
SELECT 'SEDE', min(p.received_at), 'SEDE_' || p.struttura_id, 'SEDE', p.struttura_id, p.article_id,
       CASE p.origin WHEN 'INIZIALE' THEN 'INIZIALE' WHEN 'RETTIFICA' THEN 'RETTIFICA' ELSE 'ENTRATA' END, count(*)::numeric, p.order_id, NULL::text, NULL::date, max(CASE WHEN p.origin = 'RETTIFICA' THEN p.note END), NULL::int
  FROM packages p WHERE p.received_at IS NOT NULL AND p.status IN ('RICEVUTO', 'IN_USO', 'RETTIFICATO')
 GROUP BY p.struttura_id, p.article_id, p.origin, p.order_id, (p.received_at AT TIME ZONE 'Europe/Rome')::date
UNION ALL
SELECT 'SEDE', max(p.used_at), 'SEDE_' || p.struttura_id, 'SEDE', p.struttura_id, p.article_id, 'CONSUMO', -count(*)::numeric, NULL::int, NULL::text, NULL::date, NULL::text, NULL::int
  FROM packages p WHERE p.status = 'IN_USO' AND p.used_at IS NOT NULL GROUP BY p.struttura_id, p.article_id, (p.used_at AT TIME ZONE 'Europe/Rome')::date
UNION ALL
SELECT 'SEDE', coalesce(((to_date(substring(p.note from '[0-9]{4}-[0-9]{2}') || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '12 hours') AT TIME ZONE 'Europe/Rome'), max(p.created_at)),
       'SEDE_' || p.struttura_id, 'SEDE', p.struttura_id, p.article_id, 'RETTIFICA', -count(*)::numeric, NULL::int, NULL::text, NULL::date, p.note, NULL::int
  FROM packages p WHERE p.status = 'RETTIFICATO' GROUP BY p.struttura_id, p.article_id, p.note;
