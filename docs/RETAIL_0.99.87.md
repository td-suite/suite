# Retail 0.99.87: incassi B2C da Cash Management, costo per test sugli esami del laboratorio, dati di Google solo come identificativo

Richieste del CEO del 17/12/2026: "Per ora da Cash Management e TuoTempo, che sono già nella Suite"; "correggi guida. e completa tutte le modifiche del widget retail".

## Incassi B2C (Andamento › Incassi B2C)
- Fonte unica: `server/src/lib/incassiCash.js`. Un rendiconto conta da CLOSED in poi; incasso = contanti da versare + POS + bonifici; i bolli si tolgono dove il rendiconto li riporta. La stessa regola è usata dal Conto economico di Finance.
- `GET /api/retail/incassi?periodo=&site_id=`: totale, periodo precedente della stessa durata, anno prima, per sede (quota, giorni, media per giorno, forma di pagamento, budget di sede sul mese con pro rata sui giorni di calendario, prima disponibilità e prestazioni prenotabili di TuoTempo), andamento giornaliero, ultimi 13 mesi, giorno della settimana, canali digitali registrati in Cash.
- Cruscotto di rete: righe e indicatore degli incassi, connettore Cash Management. Cruscotto B2C: avviso quando non ci sono vendite del gestionale.
- Budget B2C › Analisi degli scostamenti: nel mese senza vendite del gestionale il consuntivo di sede sono gli incassi netti (dichiarato in pagina; la tabella per linea resta senza consuntivo).
- Limiti: sono incassi e non produzione; Cash non dà prestazione né cliente; TuoTempo non dà il numero delle prenotazioni (API non aperte dal fornitore).

## Costo per test: esami del laboratorio
In produzione il catalogo di Retail arriva da TuoTempo: i suoi codici non incontrano i codici esame di Ordini (0 prestazioni coperte su 2.464 con 1.562 correlazioni). La pagina ora parte dagli esami che il laboratorio produce (copia Synclab, ultimi 12 mesi, `produzionePerEsame` in `lib/synclab/letture.js`): quantità, valore, prezzo medio applicato, costo dei materiali dalla distinta base, margine per esame e totale, copertura della produzione. Il catalogo resta nella seconda scheda.

## Dati di Google solo come identificativo (migrazione 019)
- In archivio: place_id, categoria e sottocategoria nostre, distanza, indicatore "attivo", date; coordinate per 30 giorni al massimo (tolte dal lavoro orario). Conteggi, punteggio di attrattività e numeri del posizionamento (senza nomi) calcolati alla rilevazione.
- Non in archivio: nome, indirizzo, voto, recensioni, orari, sito, telefono, tipi, stato dell'attività. La migrazione li toglie dalle righe esistenti.
- Dal vivo: subito dopo una rilevazione i dettagli sono in memoria del server per 30 minuti (`lib/intornoVivo.js`); poi `POST /api/retail/intorno/rilevazioni/:id/dettagli` ripete le ricerche e li rimette in memoria, senza scrivere. L'estratto XLSX richiede i dettagli letti.
- Confronto tra rilevazioni: nuovi e scomparsi per identificativo; "cambiato" solo aperto/chiuso.
- Dopo la pubblicazione le rilevazioni esistenti non hanno i numeri del posizionamento: si ricostruiscono con la nuova rilevazione delle sedi.

## Guida
Capitoli 8 (Business Hub) e 12 (Retail Assistant) riscritti sulla struttura attuale, nove sezioni ciascuno.
