-- Ordini e Magazzino v0.99.77 (CEO, 14/12/2026): rilascio completo del modello SAP.
--  1. stock_ledger: il registro unico dei movimenti, una tabella vera. Lo alimentano trigger sulle tabelle esistenti (Magazzino TD,
--     Magazzino Laboratorio, confezioni delle sedi) e la lettura periodica di Silva per il Magazzino Esterno: ogni schermata che già
--     funziona continua a scrivere dove scriveva e il registro si aggiorna nella stessa transazione. Le tabelle di origine NON
--     vengono modificate né svuotate: valore di magazzino e chiusure per il bilancio restano identici.
--  2. Listini dei fornitori, ordini d'acquisto con entrata merci, scorte minime e massime per ubicazione, budget delle spese minute.
-- Idempotente.

CREATE TABLE IF NOT EXISTS stock_ledger (
  id           BIGSERIAL PRIMARY KEY,
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),          -- quando è avvenuto il movimento
  ubicazione   TEXT NOT NULL,                               -- ESTERNO | TD | LAB_COLD | LAB_WARM | SEDE_<id struttura>
  kind         TEXT NOT NULL CHECK (kind IN ('ESTERNO','TD','LAB','SEDE')),
  struttura_id INT,
  article_id   INT NOT NULL REFERENCES articles(id),
  tipo         TEXT NOT NULL CHECK (tipo IN ('INIZIALE','ENTRATA','TRASFERIMENTO','CONSUMO','RETTIFICA','LETTURA')),
  qty          NUMERIC(14,2) NOT NULL CHECK (qty <> 0),     -- con segno, nell'unità della giacenza dell'ubicazione
  unit_cost    NUMERIC(14,4),                               -- costo unitario noto al momento del movimento (IVA esclusa); NULL = non noto
  order_id     INT,
  lot          TEXT,
  expiry       DATE,
  note         TEXT,
  user_id      INT,
  fonte        TEXT NOT NULL,                               -- TD | LAB | SEDE | ESTERNO: da quale tabella nasce la riga
  fonte_id     BIGINT,                                      -- id della riga di origine (TD e LAB: uno a uno)
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_ledger_ubic_idx ON stock_ledger (ubicazione, article_id);
CREATE INDEX IF NOT EXISTS stock_ledger_at_idx ON stock_ledger (at DESC);
CREATE INDEX IF NOT EXISTS stock_ledger_fonte_idx ON stock_ledger (fonte, fonte_id);
CREATE INDEX IF NOT EXISTS stock_ledger_art_idx ON stock_ledger (article_id, tipo);

-- ---- Magazzino TD: una riga di registro per ogni movimento (specchio esatto)
CREATE OR REPLACE FUNCTION ledger_da_td() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN DELETE FROM stock_ledger WHERE fonte = 'TD' AND fonte_id = OLD.id; RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' THEN
    UPDATE stock_ledger SET article_id = NEW.article_id, qty = NEW.qty, lot = NEW.lot, expiry = NEW.expiry, note = NEW.note, order_id = NEW.order_id,
           tipo = CASE NEW.kind WHEN 'CARICO' THEN 'ENTRATA' WHEN 'USCITA' THEN 'TRASFERIMENTO' ELSE 'RETTIFICA' END WHERE fonte = 'TD' AND fonte_id = NEW.id;
    RETURN NEW;
  END IF;
  INSERT INTO stock_ledger (at, ubicazione, kind, article_id, tipo, qty, unit_cost, order_id, lot, expiry, note, user_id, fonte, fonte_id)
  VALUES (NEW.created_at, 'TD', 'TD', NEW.article_id, CASE NEW.kind WHEN 'CARICO' THEN 'ENTRATA' WHEN 'USCITA' THEN 'TRASFERIMENTO' ELSE 'RETTIFICA' END, NEW.qty,
          (SELECT a.unit_price FROM articles a WHERE a.id = NEW.article_id), NEW.order_id, NEW.lot, NEW.expiry, NEW.note, NEW.user_id, 'TD', NEW.id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS td_stock_movements_ledger ON td_stock_movements;
CREATE TRIGGER td_stock_movements_ledger AFTER INSERT OR UPDATE OR DELETE ON td_stock_movements FOR EACH ROW EXECUTE FUNCTION ledger_da_td();

-- ---- Magazzino Laboratorio: specchio esatto, con il prezzo del movimento e la data di competenza
CREATE OR REPLACE FUNCTION ledger_da_lab() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE sez TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN DELETE FROM stock_ledger WHERE fonte = 'LAB' AND fonte_id = OLD.id; RETURN OLD; END IF;
  SELECT coalesce(a.lab_section, 'WARM') INTO sez FROM articles a WHERE a.id = NEW.article_id;
  IF TG_OP = 'UPDATE' THEN
    UPDATE stock_ledger SET article_id = NEW.article_id, qty = NEW.qty, unit_cost = NEW.unit_price, lot = NEW.lot, expiry = NEW.expiry, note = NEW.note, ubicazione = 'LAB_' || sez,
           at = (NEW.movement_date::timestamp AT TIME ZONE 'Europe/Rome') + interval '12 hours',
           tipo = CASE NEW.kind WHEN 'INIZIALE' THEN 'INIZIALE' WHEN 'CARICO' THEN 'ENTRATA' WHEN 'SCARICO' THEN 'CONSUMO' ELSE 'RETTIFICA' END WHERE fonte = 'LAB' AND fonte_id = NEW.id;
    RETURN NEW;
  END IF;
  INSERT INTO stock_ledger (at, ubicazione, kind, article_id, tipo, qty, unit_cost, lot, expiry, note, user_id, fonte, fonte_id)
  VALUES ((NEW.movement_date::timestamp AT TIME ZONE 'Europe/Rome') + interval '12 hours', 'LAB_' || sez, 'LAB', NEW.article_id,
          CASE NEW.kind WHEN 'INIZIALE' THEN 'INIZIALE' WHEN 'CARICO' THEN 'ENTRATA' WHEN 'SCARICO' THEN 'CONSUMO' ELSE 'RETTIFICA' END, NEW.qty, NEW.unit_price, NEW.lot, NEW.expiry, NEW.note, NEW.user_id, 'LAB', NEW.id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS lab_stock_movements_ledger ON lab_stock_movements;
CREATE TRIGGER lab_stock_movements_ledger AFTER INSERT OR UPDATE OR DELETE ON lab_stock_movements FOR EACH ROW EXECUTE FUNCTION ledger_da_lab();

-- ---- Sedi: la confezione è in giacenza quando è RICEVUTO. Ogni ingresso o uscita da quello stato è una riga (+1 o -1), mai riscritta.
CREATE OR REPLACE FUNCTION ledger_da_confezioni() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE prima BOOLEAN := FALSE; dopo BOOLEAN := FALSE; t TEXT; quando TIMESTAMPTZ := now(); sid INT; aid INT; oid INT; lotto TEXT; scad DATE; nota TEXT; costo NUMERIC;
BEGIN
  IF TG_OP <> 'INSERT' THEN prima := (OLD.status = 'RICEVUTO'); END IF;
  IF TG_OP <> 'DELETE' THEN dopo := (NEW.status = 'RICEVUTO'); END IF;
  -- confezione inserita già scaricata o già rettificata (importazioni): entra e esce, due righe
  IF TG_OP = 'INSERT' AND NEW.status IN ('IN_USO', 'RETTIFICATO') THEN
    SELECT CASE WHEN a.source IN ('TD', 'AMAZON') THEN a.unit_price END INTO costo FROM articles a WHERE a.id = NEW.article_id;
    INSERT INTO stock_ledger (at, ubicazione, kind, struttura_id, article_id, tipo, qty, unit_cost, order_id, lot, expiry, note, fonte, fonte_id)
    VALUES (coalesce(NEW.received_at, now()), 'SEDE_' || NEW.struttura_id, 'SEDE', NEW.struttura_id, NEW.article_id, CASE NEW.origin WHEN 'RETTIFICA' THEN 'RETTIFICA' WHEN 'INIZIALE' THEN 'INIZIALE' ELSE 'ENTRATA' END, 1, costo, NEW.order_id, NEW.lot, NEW.expiry, NULL, 'SEDE', NEW.id),
           (coalesce(NEW.used_at, NEW.received_at, now()), 'SEDE_' || NEW.struttura_id, 'SEDE', NEW.struttura_id, NEW.article_id, CASE WHEN NEW.status = 'IN_USO' THEN 'CONSUMO' ELSE 'RETTIFICA' END, -1, costo, NEW.order_id, NEW.lot, NEW.expiry, NEW.note, 'SEDE', NEW.id);
    RETURN NEW;
  END IF;
  IF prima = dopo THEN IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW; END IF;
  IF TG_OP = 'DELETE' THEN
    sid := OLD.struttura_id; aid := OLD.article_id; oid := OLD.order_id; lotto := OLD.lot; scad := OLD.expiry; nota := 'Confezione eliminata';
    t := CASE OLD.origin WHEN 'RETTIFICA' THEN 'RETTIFICA' WHEN 'INIZIALE' THEN 'INIZIALE' ELSE 'ENTRATA' END;
  ELSE
    sid := NEW.struttura_id; aid := NEW.article_id; oid := NEW.order_id; lotto := NEW.lot; scad := NEW.expiry; nota := NEW.note;
    IF dopo THEN
      IF TG_OP = 'UPDATE' AND OLD.status = 'IN_USO' THEN t := 'CONSUMO'; nota := 'Scarico annullato';
      ELSIF TG_OP = 'UPDATE' AND OLD.status = 'RETTIFICATO' THEN t := 'RETTIFICA';
      ELSE t := CASE NEW.origin WHEN 'RETTIFICA' THEN 'RETTIFICA' WHEN 'INIZIALE' THEN 'INIZIALE' ELSE 'ENTRATA' END; quando := coalesce(NEW.received_at, now()); END IF;
    ELSE
      IF NEW.status = 'IN_USO' THEN t := 'CONSUMO'; quando := coalesce(NEW.used_at, now());
      ELSIF NEW.status = 'RETTIFICATO' THEN t := 'RETTIFICA';
      ELSE t := 'ENTRATA'; nota := 'Carico annullato'; END IF;
    END IF;
  END IF;
  SELECT CASE WHEN a.source IN ('TD', 'AMAZON') THEN a.unit_price END INTO costo FROM articles a WHERE a.id = aid;
  INSERT INTO stock_ledger (at, ubicazione, kind, struttura_id, article_id, tipo, qty, unit_cost, order_id, lot, expiry, note, fonte, fonte_id)
  VALUES (quando, 'SEDE_' || sid, 'SEDE', sid, aid, t, CASE WHEN dopo THEN 1 ELSE -1 END, costo, oid, lotto, scad, nota, 'SEDE', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS packages_ledger ON packages;
CREATE TRIGGER packages_ledger AFTER INSERT OR UPDATE OF status OR DELETE ON packages FOR EACH ROW EXECUTE FUNCTION ledger_da_confezioni();

-- ---- Magazzino Esterno: la giacenza è la lettura di Silva. Ogni differenza tra la lettura corrente e il registro diventa un
-- movimento LETTURA: da oggi anche il Magazzino Esterno ha uno storico delle variazioni. Ritorna il numero di righe scritte.
CREATE OR REPLACE FUNCTION allinea_esterno() RETURNS INT LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE n INT;
BEGIN
  INSERT INTO stock_ledger (ubicazione, kind, article_id, tipo, qty, unit_cost, note, fonte)
  SELECT 'ESTERNO', 'ESTERNO', x.article_id, CASE WHEN x.prima IS NULL AND NOT EXISTS (SELECT 1 FROM stock_ledger WHERE fonte = 'ESTERNO') THEN 'INIZIALE' ELSE 'LETTURA' END, x.d, a.unit_price,
         'Lettura delle giacenze di Silva', 'ESTERNO'
    FROM (SELECT coalesce(w.article_id, l.article_id) AS article_id, coalesce(w.q, 0) - coalesce(l.q, 0) AS d, l.q AS prima
            FROM (SELECT article_id, sum(qty) AS q FROM warehouse_stock WHERE current GROUP BY article_id) w
            FULL JOIN (SELECT article_id, sum(qty) AS q FROM stock_ledger WHERE ubicazione = 'ESTERNO' GROUP BY article_id) l USING (article_id)) x
    JOIN articles a ON a.id = x.article_id WHERE x.d <> 0;
  GET DIAGNOSTICS n = ROW_COUNT; RETURN n;
END $$;

-- ---- Popolamento iniziale (una volta sola per fonte): lo storico esistente entra nel registro
INSERT INTO stock_ledger (at, ubicazione, kind, article_id, tipo, qty, unit_cost, order_id, lot, expiry, note, user_id, fonte, fonte_id)
SELECT m.created_at, 'TD', 'TD', m.article_id, CASE m.kind WHEN 'CARICO' THEN 'ENTRATA' WHEN 'USCITA' THEN 'TRASFERIMENTO' ELSE 'RETTIFICA' END, m.qty, a.unit_price, m.order_id, m.lot, m.expiry, m.note, m.user_id, 'TD', m.id
  FROM td_stock_movements m JOIN articles a ON a.id = m.article_id WHERE NOT EXISTS (SELECT 1 FROM stock_ledger WHERE fonte = 'TD');
INSERT INTO stock_ledger (at, ubicazione, kind, article_id, tipo, qty, unit_cost, lot, expiry, note, user_id, fonte, fonte_id)
SELECT (m.movement_date::timestamp AT TIME ZONE 'Europe/Rome') + interval '12 hours', 'LAB_' || coalesce(a.lab_section, 'WARM'), 'LAB', m.article_id,
       CASE m.kind WHEN 'INIZIALE' THEN 'INIZIALE' WHEN 'CARICO' THEN 'ENTRATA' WHEN 'SCARICO' THEN 'CONSUMO' ELSE 'RETTIFICA' END, m.qty, m.unit_price, m.lot, m.expiry, m.note, m.user_id, 'LAB', m.id
  FROM lab_stock_movements m JOIN articles a ON a.id = m.article_id WHERE NOT EXISTS (SELECT 1 FROM stock_ledger WHERE fonte = 'LAB');
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM stock_ledger WHERE fonte = 'SEDE') THEN
    -- ogni confezione entrata in giacenza: +1 alla data di carico
    INSERT INTO stock_ledger (at, ubicazione, kind, struttura_id, article_id, tipo, qty, unit_cost, order_id, lot, expiry, note, fonte, fonte_id)
    SELECT coalesce(p.received_at, p.created_at), 'SEDE_' || p.struttura_id, 'SEDE', p.struttura_id, p.article_id, CASE p.origin WHEN 'RETTIFICA' THEN 'RETTIFICA' WHEN 'INIZIALE' THEN 'INIZIALE' ELSE 'ENTRATA' END, 1,
           CASE WHEN a.source IN ('TD', 'AMAZON') THEN a.unit_price END, p.order_id, p.lot, p.expiry, CASE WHEN p.origin = 'RETTIFICA' THEN p.note END, 'SEDE', p.id
      FROM packages p JOIN articles a ON a.id = p.article_id WHERE p.status IN ('RICEVUTO', 'IN_USO', 'RETTIFICATO');
    -- confezioni scaricate: -1 alla data dello scarico
    INSERT INTO stock_ledger (at, ubicazione, kind, struttura_id, article_id, tipo, qty, unit_cost, order_id, lot, expiry, fonte, fonte_id)
    SELECT coalesce(p.used_at, p.created_at), 'SEDE_' || p.struttura_id, 'SEDE', p.struttura_id, p.article_id, 'CONSUMO', -1, CASE WHEN a.source IN ('TD', 'AMAZON') THEN a.unit_price END, p.order_id, p.lot, p.expiry, 'SEDE', p.id
      FROM packages p JOIN articles a ON a.id = p.article_id WHERE p.status = 'IN_USO';
    -- confezioni tolte da una giacenza mensile: -1 alla fine del mese della giacenza
    INSERT INTO stock_ledger (at, ubicazione, kind, struttura_id, article_id, tipo, qty, unit_cost, order_id, lot, expiry, note, fonte, fonte_id)
    SELECT coalesce(((to_date(substring(p.note from '[0-9]{4}-[0-9]{2}') || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '12 hours') AT TIME ZONE 'Europe/Rome'), p.created_at),
           'SEDE_' || p.struttura_id, 'SEDE', p.struttura_id, p.article_id, 'RETTIFICA', -1, CASE WHEN a.source IN ('TD', 'AMAZON') THEN a.unit_price END, p.order_id, p.lot, p.expiry, p.note, 'SEDE', p.id
      FROM packages p JOIN articles a ON a.id = p.article_id WHERE p.status = 'RETTIFICATO';
  END IF;
END $$;
SELECT allinea_esterno();

-- Il registro dei movimenti letto dalle pagine: ora è la tabella vera
DROP VIEW IF EXISTS movimenti_v;
CREATE VIEW movimenti_v AS
SELECT l.fonte, l.at, l.ubicazione, l.kind, l.struttura_id, l.article_id, l.tipo, l.qty::numeric AS qty, l.order_id, l.lot, l.expiry, l.note, l.user_id, l.unit_cost, l.id FROM stock_ledger l;

-- Quadratura: giacenza delle tabelle di origine contro somma del registro. Deve dare sempre zero righe con differenza.
CREATE OR REPLACE VIEW quadratura_v AS
SELECT coalesce(g.ubicazione, r.ubicazione) AS ubicazione, coalesce(g.article_id, r.article_id) AS article_id, coalesce(g.qty, 0) AS giacenza, coalesce(r.qty, 0) AS registro, coalesce(g.qty, 0) - coalesce(r.qty, 0) AS differenza
  FROM (SELECT ubicazione, article_id, sum(qty) AS qty FROM giacenze_v GROUP BY ubicazione, article_id) g
  FULL JOIN (SELECT ubicazione, article_id, sum(qty) AS qty FROM stock_ledger GROUP BY ubicazione, article_id HAVING sum(qty) <> 0) r USING (ubicazione, article_id);

-- Costo medio ponderato delle entrate con costo noto, per ubicazione e articolo (informativo: il valore a bilancio resta quello delle chiusure)
CREATE OR REPLACE VIEW costo_medio_v AS
SELECT ubicazione, article_id, round(sum(qty * unit_cost) / nullif(sum(qty), 0), 4) AS costo_medio
  FROM stock_ledger WHERE qty > 0 AND unit_cost IS NOT NULL AND tipo IN ('INIZIALE', 'ENTRATA', 'LETTURA') GROUP BY ubicazione, article_id;

-- ---- Listini dei fornitori
CREATE TABLE IF NOT EXISTS supplier_prices (
  id             SERIAL PRIMARY KEY,
  supplier_id    INT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  article_id     INT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  supplier_code  TEXT,
  price          NUMERIC(14,4) CHECK (price IS NULL OR price >= 0),      -- prezzo a confezione, IVA esclusa
  lead_time_days INT CHECK (lead_time_days IS NULL OR lead_time_days >= 0),
  min_qty        INT CHECK (min_qty IS NULL OR min_qty > 0),
  preferred      BOOLEAN NOT NULL DEFAULT TRUE,
  valid_from     DATE NOT NULL DEFAULT current_date,
  note           TEXT,
  updated_by     INT,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (supplier_id, article_id)
);
CREATE INDEX IF NOT EXISTS supplier_prices_article_idx ON supplier_prices (article_id);
INSERT INTO supplier_prices (supplier_id, article_id, supplier_code, price)
SELECT a.supplier_id, a.id, coalesce(a.supplier_code, a.asin), a.unit_price FROM articles a WHERE a.supplier_id IS NOT NULL ON CONFLICT DO NOTHING;

-- ---- Ordini d'acquisto ai fornitori non collegati via API, con entrata merci
CREATE TABLE IF NOT EXISTS purchase_orders (
  id           SERIAL PRIMARY KEY,
  number       TEXT NOT NULL UNIQUE,
  supplier_id  INT NOT NULL REFERENCES suppliers(id),
  status       TEXT NOT NULL DEFAULT 'BOZZA' CHECK (status IN ('BOZZA','INVIATO','PARZIALE','RICEVUTO','ANNULLATO')),
  notes        TEXT,
  lab_order_id INT REFERENCES lab_orders(id) ON DELETE SET NULL,
  expected_at  DATE,
  created_by   INT, created_by_name TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at      TIMESTAMPTZ, sent_to TEXT, sent_status TEXT, sent_by_name TEXT,
  received_at  TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ, cancel_reason TEXT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS purchase_order_lines (
  id           SERIAL PRIMARY KEY,
  po_id        INT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  article_id   INT NOT NULL REFERENCES articles(id),
  qty          INT NOT NULL CHECK (qty > 0),
  unit_price   NUMERIC(14,4),
  qty_received INT NOT NULL DEFAULT 0 CHECK (qty_received >= 0),
  UNIQUE (po_id, article_id)
);
CREATE TABLE IF NOT EXISTS purchase_receipts (
  id         SERIAL PRIMARY KEY,
  po_id      INT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  line_id    INT NOT NULL REFERENCES purchase_order_lines(id) ON DELETE CASCADE,
  qty        INT NOT NULL CHECK (qty > 0),
  lot        TEXT, expiry DATE, ddt TEXT,
  received_on DATE NOT NULL,
  user_id    INT, user_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---- Scorta minima e massima per ubicazione e articolo (punto di riordino)
CREATE TABLE IF NOT EXISTS stock_levels (
  ubicazione TEXT NOT NULL,
  article_id INT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  min_qty    INT NOT NULL CHECK (min_qty >= 0),
  max_qty    INT NOT NULL CHECK (max_qty >= min_qty),
  updated_by INT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (ubicazione, article_id)
);

-- ---- Budget mensile delle spese minute (Amazon Business) per struttura
CREATE TABLE IF NOT EXISTS site_budgets (
  struttura_id   INT PRIMARY KEY,
  monthly_amount NUMERIC(12,2) NOT NULL CHECK (monthly_amount >= 0),
  updated_by     INT,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Un articolo del laboratorio che cambia sezione (Cold Room / Warm Room) porta con sé i propri movimenti nel registro
CREATE OR REPLACE FUNCTION ledger_sezione_lab() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  UPDATE stock_ledger SET ubicazione = 'LAB_' || coalesce(NEW.lab_section, 'WARM') WHERE fonte = 'LAB' AND article_id = NEW.id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS articles_ledger_sezione ON articles;
CREATE TRIGGER articles_ledger_sezione AFTER UPDATE OF lab_section ON articles FOR EACH ROW WHEN (OLD.lab_section IS DISTINCT FROM NEW.lab_section) EXECUTE FUNCTION ledger_sezione_lab();
