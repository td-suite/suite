# Cash Management: storni e rimborsi (v0.99.64)

Richiesta del CEO, 09/12/2026: "Abbiamo fatto uno storno rimborsato tramite BB. Devi poter prevedere chiusure anche solo con BB o POS, negative."

## Cosa cambia

- Una riga POS o un bonifico può avere importo negativo: è denaro restituito al paziente (storno, rimborso). Lo zero resta vietato.
- Sotto ogni riga negativa compare il campo "Motivo dello storno o del rimborso", obbligatorio. Senza motivo il rendiconto non si salva.
- Il rendiconto si chiude senza versamento anche se contiene solo un bonifico o solo un POS negativo, quindi con il totale della giornata negativo. Restano le conferme di sempre. Dalla v0.99.65 il PDF della chiusura cassa del gestionale non è richiesto quando la giornata contiene solo storni (nessun contante da versare, nessun incasso POS o bonifico positivo); torna obbligatorio appena c'è un incasso.
- I valori del gestionale (totale, POS, bonifici) accettano il segno meno, così la quadratura torna a zero anche nelle giornate di solo storno.
- Al momento della chiusura ogni storno viene scritto nel tracciamento del rendiconto (evento "Storno o rimborso" con importo e motivo) e sulla distinta PDF la riga porta la dicitura STORNO con il motivo.

## Cosa non cambia

- Il contante contato non può essere inferiore al fondo cassa: un rimborso in contanti che porta la cassa sotto il fondo resta bloccato e va gestito con una non conformità.
- Le chiusure POS lette dalla casella pos@ restano solo positive: uno storno POS si inserisce a mano.

## File

- `server/src/modules/cash/migrations/020_storni_negativi.sql`: i vincoli `amount > 0` di `pos_receipts` e `bank_transfers` diventano `amount <> 0`.
- `server/src/modules/cash/routes/reports.js`: schema del salvataggio, evento STORNO alla chiusura.
- `server/src/modules/cash/pdf/distinta.js`: dicitura STORNO nelle righe di dettaglio.
- `web/src/modules/cash/pages/ReportEdit.jsx`: righe negative, campo del motivo, riepilogo di chiusura.
- Prova: `server/test/cash-storni-negativi.test.mjs`.
