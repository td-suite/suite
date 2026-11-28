-- Gestione del Personale v0.99.18 (CEO, 28/11/2026): la disciplina del libero professionista non è più un campo libero. Si sceglie da
-- tendine annidate (professione sanitaria → specializzazione); "Altro" lascia scrivere a mano. lp_contracts.discipline resta il testo
-- usato da contratti, organigramma e statistiche, ricavato dalla scelta. Idempotente.
ALTER TABLE lp_contracts ADD COLUMN IF NOT EXISTS profession TEXT;
ALTER TABLE lp_contracts ADD COLUMN IF NOT EXISTS specialty TEXT;
