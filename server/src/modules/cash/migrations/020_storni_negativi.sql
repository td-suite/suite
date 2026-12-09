-- v0.99.64 · Storni e rimborsi (CEO, 09/12/2026): "Abbiamo fatto uno storno rimborsato tramite BB. Devi poter prevedere chiusure
-- anche solo con BB o POS, negative." Una riga POS o un bonifico può essere negativo (denaro restituito al paziente); resta vietato lo zero.
ALTER TABLE pos_receipts   DROP CONSTRAINT IF EXISTS pos_receipts_amount_check;
ALTER TABLE bank_transfers DROP CONSTRAINT IF EXISTS bank_transfers_amount_check;
ALTER TABLE pos_receipts   ADD CONSTRAINT pos_receipts_amount_check   CHECK (amount <> 0);
ALTER TABLE bank_transfers ADD CONSTRAINT bank_transfers_amount_check CHECK (amount <> 0);
