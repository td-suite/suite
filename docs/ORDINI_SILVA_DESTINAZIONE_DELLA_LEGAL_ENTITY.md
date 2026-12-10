# Ordini: il punto di consegna senza destinazione Silva usa quella della Legal entity (v0.99.68)

Segnalazione del CEO, 10/12/2026: ordine ORD-2026-0014 del Centro Medico Osmannoro, inserito da Operations al posto del cliente, approvato e poi bloccato con "Trasmissione a Silva bloccata: dati da completare".

## Causa

La Legal entity era abbinata alla destinazione Silva 11. In seguito le è stata creata la sede service (il punto di consegna), che non aveva una destinazione propria. Dalla v0.68.3 l'ordine usa il codice del punto: essendo vuoto, la trasmissione si fermava. La pagina Destinazioni Silva mostrava il punto tra i "Non presenti in Silva" e non proponeva la destinazione 11, perché risultava già usata dalla Legal entity.

Nella stessa condizione c'erano altri punti (Villa Donatello, i reparti di Villa Fiorita).

## Regola nuova

- Se il punto di consegna non ha una destinazione Silva e la Legal entity sì, l'ordine parte con la destinazione della Legal entity. Nell'anteprima compare l'avviso.
- Se il punto ha un nome diverso dalla Legal entity (un reparto), il nome va nelle note di consegna: "Per: Day Surgery".
- Un punto con una destinazione propria la tiene.
- In Destinazioni Silva il punto risulta tra le abbinate, con l'etichetta "dalla Legal entity". Si può scegliere una destinazione propria se Silva consegna a un indirizzo diverso.

## File

- `server/src/modules/orders/lib/silva.js` (`destinazioneOrdine`, `componiOrdineSilva`, `classificaUnita`, `elencoUnitaSilva`)
- `web/src/modules/orders/pages/Strutture.jsx`
- prova in `server/test/orders-punto-consegna.test.mjs`
