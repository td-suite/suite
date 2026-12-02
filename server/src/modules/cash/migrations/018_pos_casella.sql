-- v0.99.47 (CEO, 02/12/2026): "in Cash Management, sezione nuovo rendiconto, area Scontrini POS metti in ascolto ogni minuto la mail
-- pos@toscanadiagnostica.it. Abbina solo quello che è riferito a quella sede e per quello specifico giorno."
-- Ogni allegato (foto o scansione dello scontrino di chiusura giornaliera del POS) letto dalla casella diventa una riga di pos_inbox:
-- numero TML del terminale, data e totali letti dallo scontrino. L'abbinamento al rendiconto è per TML della sede (site_ext.pos_terminals)
-- e data del rendiconto. Idempotente e non distruttiva.
CREATE TABLE IF NOT EXISTS pos_inbox (
  id             SERIAL PRIMARY KEY,
  graph_id       TEXT,
  message_id     TEXT,
  received_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  from_email     TEXT,
  subject        TEXT,
  filename       TEXT,
  mime           TEXT,
  sha256         TEXT NOT NULL UNIQUE,                 -- lo stesso file non si legge due volte
  file           BYTEA,                                -- immagine (ridotta) o PDF, per rivederlo dal rendiconto
  esito          TEXT NOT NULL CHECK (esito IN ('LETTO', 'NON_LETTO', 'NON_CHIUSURA')),
  metodo         TEXT,                                 -- CLAUDE, OCR, MOCK
  tml            TEXT,                                 -- solo cifre, senza zeri iniziali
  tml_letto      TEXT,                                 -- come stampato sullo scontrino
  closing_date   DATE,
  closing_time   TEXT,
  closing_number TEXT,
  total          NUMERIC(12,2),
  lines          JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{ circuito, descrizione, n, importo }]
  dettaglio      TEXT,
  report_id      INT REFERENCES cash_reports(id) ON DELETE SET NULL,   -- rendiconto in cui è stato registrato
  simulato       BOOLEAN NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pos_inbox_giorno_idx ON pos_inbox (closing_date, tml);
ALTER TABLE pos_receipts ADD COLUMN IF NOT EXISTS inbox_id INT REFERENCES pos_inbox(id) ON DELETE SET NULL;
