# v0.99.76 · Ordini e Magazzino: riorganizzazione sul modello SAP, primo passo (14/12/2026)

Decisione del CEO del 14/12/2026: "Partiamo immediatamente con la riorganizzazione totale e completa stile SAP. Non perdiamo le API
di Amazon e le API di Silva." E: "non dimentichiamo tutto quello che abbiamo costruito fino ad oggi sui consumi, i controlli, le API di
Synclab, tutto."

## Principio di questo rilascio
Nessuna funzione tolta, nessun dato spostato. Tutte le pagine esistenti restano, con lo stesso percorso e lo stesso comportamento;
cambia come ci si arriva e si aggiunge lo strato unico sopra i quattro modelli di giacenza. Le integrazioni non sono state toccate:
Silva (catalogo, giacenze, destinazioni, invio e stato degli ordini), Amazon Business (Ordering API), Synclab (produzione e
contenitori), StudioLab. I job programmati sono gli stessi.

## Cosa cambia per l'Area Operations
Menu: da 26 voci a 7, nell'ordine del processo. Le pagine di ogni gruppo sono schede in testa alla pagina.

| Voce | Schede |
|---|---|
| Da fare | pagina di apertura |
| Fabbisogni e ordini | Da approvare, Da evadere, Amazon Business, Ordine del laboratorio, Dotazione di avvio, Tutti gli ordini, Nuovo ordine |
| Entrate merci | In consegna, Carico in sede, Difformità |
| Giacenze | Tutte le giacenze (nuova), Registro dei movimenti (nuova), Magazzino Esterno, Magazzino TD, Magazzino Laboratorio, Confezioni per sede, Scarico |
| Inventari | Giacenze mensili, Valore e chiusure |
| Analisi | Consumi, Andamento (l'ex Cruscotto), Scorte della rete, Produzione StudioLab |
| Anagrafiche e registri | Fornitori (nuova), Strutture, Correlazione esami e materiali, Registro invii, Registro attività, Impostazioni |

I menu delle sedi TD e dei clienti Service non cambiano in questo rilascio.

## Pagine nuove
- **Da fare** (`/orders`): l'elenco di lavoro in sei riquadri (da approvare, da evadere, da ricevere, sotto scorta, in scadenza entro
  60 giorni, controlli aperti) e in testa lo stato dei collegamenti con Silva e con Amazon Business (attivo, ultima lettura delle
  giacenze, invio automatico, ordini fermi per errore).
- **Tutte le giacenze** (`/orders/giacenze-uniche`): Magazzino Esterno, Magazzino TD, Cold Room, Warm Room e sedi in un quadro, per
  articolo o per ubicazione, con scorta minima, prossima scadenza, in arrivo e valore. Vista `orders.giacenze_v`.
- **Registro dei movimenti** (`/orders/movimenti`): entrate, trasferimenti, consumi, rettifiche e situazioni di partenza di Magazzino
  TD, Magazzino Laboratorio e sedi. Vista `orders.movimenti_v`. Verificato nei test: la somma dei movimenti di ogni ubicazione
  coincide con la sua giacenza.
- **Fornitori** (`/orders/fornitori`): anagrafica unica (tabella `orders.suppliers`, `articles.supplier_id`). La migrazione crea Silva
  Group (operatore logistico, API Silva), Amazon Business (fornitore, API Amazon) e un fornitore per ogni nome già scritto sugli
  articoli, collegando gli articoli. Silva non è trattato da fornitore: custodisce e consegna gli articoli del Magazzino Esterno.

## Cosa NON è in questo rilascio (e perché)
- Lo spostamento fisico dei dati in un'unica tabella dei movimenti e il passaggio al costo medio. Toccano il valore di magazzino che
  va a bilancio: si fanno dopo la chiusura del 31/12, con quadratura al centesimo sull'ultima chiusura. Fino ad allora le viste danno
  lo stesso risultato in lettura senza alcun rischio sul valore.
- Il Magazzino Esterno resta una lettura di Silva: non ha movimenti nella Suite.
- Listini per fornitore, ordini d'acquisto per fornitore del laboratorio con entrata merci, budget per sede, riordino automatico con
  scorta minima e massima per ubicazione, consumo teorico dagli esami, riscontro delle fatture: rilasci successivi.
- Indagini di mercato (richiesta del 14/12): rilascio successivo, poggia sull'anagrafica fornitori nata qui.

File: migrazione `orders/032_modello_unico.sql`; `orders/routes/unico.js`; web `orders/lib/gruppi.js`, `components/Gruppo.jsx`,
`pages/DaFare.jsx`, `GiacenzeUniche.jsx`, `Movimenti.jsx`, `Fornitori.jsx`, `meta.js`, `index.jsx`; `components/Shell.jsx` (voce di
menu accesa su tutte le pagine del gruppo); test `orders-modello-unico.test.mjs`.
