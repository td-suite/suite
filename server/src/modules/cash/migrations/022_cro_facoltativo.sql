-- v0.99.80 (CEO, 14/12/2026): il CRO/TRN del bonifico è facoltativo. Le strutture che chiudono con il tabulato di analitico
-- fatturazione (Pag. 4 = bonifico) spesso non hanno il CRO al momento della chiusura.
ALTER TABLE bank_transfers ALTER COLUMN cro DROP NOT NULL;
