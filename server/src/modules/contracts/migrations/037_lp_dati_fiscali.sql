-- Gestione del Personale v0.99.45 (CEO, 01/12/2026): i dati fiscali della fattura del libero professionista stanno sul contratto
-- (regime, tipo di cassa previdenziale e percentuale, IVA, ritenuta d'acconto). I rendiconti di Room li leggono da qui.
-- Il tipo di cassa decide la base della ritenuta: cassa professionale fuori, rivalsa INPS gestione separata dentro.
-- Idempotente e non distruttiva; vat_regime (testo libero) resta come nota.
ALTER TABLE lp_contracts ADD COLUMN IF NOT EXISTS tax_regime TEXT;
ALTER TABLE lp_contracts ADD COLUMN IF NOT EXISTS pension_fund TEXT;
ALTER TABLE lp_contracts ADD COLUMN IF NOT EXISTS pension_percent NUMERIC(5,2);
ALTER TABLE lp_contracts ADD COLUMN IF NOT EXISTS vat_percent NUMERIC(5,2);
ALTER TABLE lp_contracts ADD COLUMN IF NOT EXISTS withholding_percent NUMERIC(5,2);
ALTER TABLE lp_contracts DROP CONSTRAINT IF EXISTS lp_contracts_tax_regime_check;
ALTER TABLE lp_contracts ADD CONSTRAINT lp_contracts_tax_regime_check CHECK (tax_regime IS NULL OR tax_regime IN ('FORFETTARIO','ORDINARIO'));
ALTER TABLE lp_contracts DROP CONSTRAINT IF EXISTS lp_contracts_pension_fund_check;
ALTER TABLE lp_contracts ADD CONSTRAINT lp_contracts_pension_fund_check CHECK (pension_fund IS NULL OR pension_fund IN ('NESSUNA','ENPAPI','ENPAB','ENPAP','ENPAM','INPS_GS','ALTRA'));
