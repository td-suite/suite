-- Cash v0.99.92 (19/12/2026). In produzione i rendiconti di una sede avevano i bolli letti dal PDF uguali all'intero incasso della
-- giornata (colonna sbagliata della stampa): il conto economico toglieva i bolli e i ricavi della sede andavano a zero, e la base
-- delle royalty di sede si azzerava. I bolli non possono superare una piccola parte dell'incasso (2 euro per documento sopra 77,47
-- euro): i valori impossibili letti dal PDF tornano "non letti". Quelli inseriti a mano non si toccano. Idempotente.
UPDATE cash_reports SET stamps_total = NULL, stamps_source = 'NON_LETTO'
 WHERE stamps_source = 'PDF' AND stamps_total IS NOT NULL AND stamps_total > 0.05 * (coalesce(pos_total, 0) + coalesce(cash_to_deposit, 0) + coalesce(transfer_total, 0)) + 2;
