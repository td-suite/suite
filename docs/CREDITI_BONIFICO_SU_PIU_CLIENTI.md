# Recupero Crediti: un bonifico che paga fatture di più Legal entity (v0.99.69)

Richiesta del CEO, 11/12/2026: bonifico di 11.578,08 euro che paga due fatture intestate a due Legal entity dello stesso gruppo. La Suite rifiutava: "Le fatture devono essere dello stesso cliente". "Il cliente è lo stesso. Permetti l'abbinamento."

## Regola

- Nell'abbinamento a mano si possono scegliere fatture intestate a Legal entity diverse. Compare un avviso con i nomi dei clienti e una spunta: senza la spunta il pulsante di conferma resta spento e il server rifiuta.
- L'incasso viene registrato sulla scheda di ciascun cliente, con la sua parte e il riferimento agli altri clienti pagati dallo stesso bonifico.
- Il movimento resta intestato al cliente con l'importo maggiore; nella nota c'è il dettaglio per cliente.
- L'IBAN dell'ordinante non viene memorizzato come IBAN di un cliente, perché non ne identifica uno solo.
- Il riconoscimento automatico non cambia: da solo abbina sempre e soltanto fatture di un cliente.
- Ogni fattura deve comunque essere abbinata a una Legal entity.

## File

- `server/src/modules/crediti/lib/riconcilia.js` (`applica`, opzione `piuClienti`), `routes/api.js` (`piu_clienti`)
- `web/src/modules/crediti/pages/Riconciliazione.jsx`
- prova in `server/test/crediti-flusso.test.mjs`
