-- Finance Management v0.99.90 (CEO, 19/12/2026: "Rivedi interamente il widget Finance Management... ci servono i P&L di sede, il
-- monitoraggio sui conti"). Riconciliazione attiva dei movimenti bancari e budget di sede. Idempotente e non distruttiva.
-- Un movimento del conto si chiude una volta sola, con una categoria e, se c'è, il documento che lo spiega (istanza, scadenza,
-- fattura del fornitore, versamento di cassa, incasso di un cliente).
CREATE TABLE IF NOT EXISTS bank_recon (
  bank_tx_id BIGINT PRIMARY KEY,
  categoria  TEXT NOT NULL,
  rif_tipo   TEXT,                 -- ISTANZA, SCADENZA, FATTURA_FORNITORE, VERSAMENTO_CASSA, INCASSO_CLIENTE
  rif_id     TEXT,
  site_id    INT,
  nota       TEXT,
  user_id    INT,
  user_name  TEXT,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bank_recon_categoria_idx ON bank_recon (categoria);
-- Budget di sede per anno: ricavi e costi diretti attesi (il mese vale un dodicesimo).
CREATE TABLE IF NOT EXISTS site_budget (
  year       INT NOT NULL,
  site_id    INT NOT NULL,
  ricavi     NUMERIC(14,2),
  costi      NUMERIC(14,2),
  nota       TEXT,
  updated_by_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (year, site_id)
);
