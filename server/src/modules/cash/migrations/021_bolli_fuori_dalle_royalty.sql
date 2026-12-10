-- v0.99.66 · Royalty di sede (CEO, 10/12/2026): "eliminare dal valore totale a cui si applica la percentuale i bolli (i 2 euro per
-- accettazione!)". I bolli della giornata si leggono dalla riga "Totale bolli" della chiusura cassa del gestionale, oppure si scrivono a mano.
ALTER TABLE cash_reports ADD COLUMN IF NOT EXISTS stamps_total  NUMERIC(12,2) CHECK (stamps_total IS NULL OR stamps_total >= 0);
ALTER TABLE cash_reports ADD COLUMN IF NOT EXISTS stamps_source TEXT CHECK (stamps_source IS NULL OR stamps_source IN ('PDF', 'MANUALE', 'NON_LETTO'));
ALTER TABLE site_royalty_statements ADD COLUMN IF NOT EXISTS stamps NUMERIC(12,2) NOT NULL DEFAULT 0;
