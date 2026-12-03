# Spedizioni e Kit: contatore delle richieste in arrivo e spese di spedizione una volta sola (v0.99.57, CEO 03/12/2026)

## Contatore "Richieste in arrivo"
`GET /api/shipments/badges` conta le richieste nuove più le email ancora da lavorare (`inbox_messages` in stato NEW, PARSED, ERROR), come la pagina. Prima contava solo le richieste: un'email di Affinity arrivata e non confermata non accendeva il contatore. La pagina chiede l'aggiornamento del contatore a ogni cambiamento dell'elenco.

## Spese di spedizione una volta sola
- Regola: kit spediti nello stesso giorno allo stesso destinatario e allo stesso indirizzo pagano la tariffa di spedizione una volta.
- La richiesta non ha il codice fiscale del destinatario (le email di Affinity non lo portano): si confrontano cognome e nome, via, CAP e città, senza maiuscole, spazi e punteggiatura.
- Paga la richiesta con la tariffa più alta del gruppo (a parità la più vecchia); le altre hanno `fee_shipping = 0` e in `fee_shipping_con` la richiesta che porta la spesa.
- Ricalcolo (`lib/speseUniche.js`) a: spedizione, cambio di modalità, annullamento, "torna indietro", correzione di nome o indirizzo.
- I periodi di rendicontazione chiusi non si toccano. La migrazione 007 applica la regola alle spedizioni dei periodi aperti.
- Rendiconto: le righe a 0 restano nel dettaglio con "stessa spedizione di"; nel riepilogo per modalità non contano tra le quantità.
- Vale dove c'è una tariffa di spedizione (oggi Endeavor). La tariffa del campione ricevuto non cambia.
