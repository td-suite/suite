-- v0.99.48 (CEO, 02/12/2026: "ho una mail su POS con un allegato in jpg ma non viene vista"). La lettura saltava i messaggi con la
-- foto nel corpo della mail (per Microsoft non hanno "allegati") e le immagini piccole. Ora ogni messaggio letto lascia una riga con
-- l'esito, visibile nel rendiconto; la casella si rilegge dagli ultimi 7 giorni. Idempotente e non distruttiva.
CREATE TABLE IF NOT EXISTS pos_inbox_messaggi (
  graph_id    TEXT PRIMARY KEY,
  received_at TIMESTAMPTZ,
  from_email  TEXT,
  subject     TEXT,
  allegati    INT NOT NULL DEFAULT 0,      -- file trovati nel messaggio (allegati e immagini nel corpo)
  immagini    INT NOT NULL DEFAULT 0,      -- di cui immagini o PDF presi in lettura
  esito       TEXT,
  letto_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
DELETE FROM app_settings WHERE key = 'pos_casella_since';
