# v0.99.77 · Ordini e Magazzino: rilascio completo del modello SAP (14/12/2026)

Decisione del CEO del 14/12/2026: "Ti avevo chiesto un rilascio completo e totale. Non voglio mezze misure." Questo rilascio chiude il
ciclo: fabbisogno, approvazione, ordine, entrata merci, giacenza, inventario, su un registro unico dei movimenti. Comprende la
0.99.75 (ricerca articolo, Amazon Business, consumi) e la 0.99.76 (menu a gruppi, Da fare, giacenze uniche, fornitori).

## Cosa non cambia
Tutte le pagine e le funzioni precedenti, i loro percorsi, le API di Silva (catalogo, giacenze, destinazioni, invio e stato degli
ordini), di Amazon Business e di Synclab, i job programmati. Valore di magazzino e chiusure per il bilancio: stesse tabelle, stessi
numeri.

## 1. Registro unico dei movimenti (tabella `orders.stock_ledger`)
- Una riga per ogni movimento di ogni ubicazione: situazione di partenza, entrata, trasferimento, consumo, rettifica, variazione letta
  da Silva. Quantità con segno, costo unitario noto al momento, lotto, scadenza, ordine, utente.
- Lo alimentano trigger del database sulle tabelle esistenti (Magazzino TD, Magazzino Laboratorio, confezioni delle sedi): ogni
  schermata che già funziona continua a scrivere dove scriveva e il registro si aggiorna nella stessa transazione. Nessuna
  schermata è stata riscritta, nessun dato spostato.
- Magazzino Esterno: ogni 15 minuti la differenza tra la lettura delle giacenze di Silva e il registro diventa un movimento. Da oggi
  anche il Magazzino Esterno ha lo storico delle variazioni.
- Lo storico esistente è stato portato nel registro dalla migrazione.
- Quadratura (`orders.quadratura_v`, pagina Registro dei movimenti e riquadro Controlli aperti di Da fare): giacenza delle tabelle di
  origine contro somma del registro, per ubicazione e articolo. Deve dare zero differenze; nei test lo dà dopo ogni operazione.
- Costo medio ponderato delle entrate (`orders.costo_medio_v`): disponibile, informativo. Il criterio di valutazione a bilancio non è
  stato cambiato.

## 2. Fornitori e listini
Listino per fornitore (`orders.supplier_prices`): codice del fornitore, prezzo a confezione, giorni di consegna, minimo d'ordine,
fornitore preferito. Il prezzo del preferito diventa il prezzo dell'articolo, con lo storico dei prezzi. Pagina Anagrafiche e
registri › Fornitori e listini.

## 3. Scorte minime e massime, proposte di riordino
- Livelli per ubicazione e articolo (`orders.stock_levels`). Dove non c'è un livello proprio, per Magazzino TD e sedi vale la scorta
  minima dell'articolo.
- I livelli si possono far proporre dai consumi del registro: minima = consumo medio di un mese, massima = consumo × 1,5.
- Proposte di riordino: giacenza più ciò che è già richiesto o in arrivo sotto la minima → quantità per tornare alla massima.
- Dalle proposte scelte nascono i documenti: per una sede un ordine della struttura in bozza (si approva come sempre e parte verso
  Silva, Magazzino TD o Amazon secondo l'articolo); per Magazzino Laboratorio e Magazzino TD un ordine d'acquisto per fornitore.

## 4. Ordini d'acquisto con entrata merci
- Per i fornitori non collegati via API. Numerazione `OA-anno-progressivo`. Nascono dalle proposte di riordino, dall'ordine mensile del
  laboratorio approvato (un ordine per fornitore, un clic) o a mano.
- Invio al fornitore per email con il PDF su carta intestata; se la posta non parte l'ordine resta segnato come inviato con l'esito
  scritto, e il PDF si scarica.
- Entrata merci: confezioni arrivate per riga, lotto, scadenza, documento di trasporto. Carica Magazzino Laboratorio o Magazzino TD
  al prezzo dell'ordine, e quindi il registro. Parziale o totale; un ordine con merce ricevuta non si annulla.

## 5. Budget delle spese minute
Tetto mensile per struttura sugli ordini Amazon Business. Sopra il tetto l'invio automatico ad Amazon si ferma, resta scritto
sull'ordine e compare in Da fare; l'Area Operations decide se inviare a mano.

## 6. Cinque fasi
Gli stati dell'ordine si leggono in cinque fasi: Richiesto, Approvato, Ordinato, Ricevuto, Chiuso. Filtro per fase in Tutti gli
ordini. Gli stati interni restano gli stessi (nessun dato cambiato).

## 7. Menu
Area Operations: Da fare, Fabbisogni e ordini (Proposte di riordino, Da approvare, Da evadere, Ordini d'acquisto, Amazon Business,
Ordine del laboratorio, Dotazione di avvio, Tutti gli ordini, Nuovo ordine), Entrate merci, Giacenze, Inventari, Analisi, Anagrafiche
e registri (Fornitori e listini, Budget spese minute, Strutture, Correlazioni, registri, Impostazioni).
Sedi: Ogni giorno (È arrivato, Ho usato, Segnala una difformità), Ogni mese (Inventario del mese), Controllo (La mia giacenza, I miei
movimenti, Ordini in arrivo, Consumi, Produzione). Clienti Service: invariato.
Guida del widget aggiornata; la sezione "come si usa" è da validare sul Manuale d'uso (TD-SGI-MAN009), che va revisionato.

## Limiti dichiarati
- L'approvazione degli ordini delle strutture resta manuale (l'approvazione automatica per eccezioni non è stata decisa).
- Il consumo delle sedi resta quello registrato (scarichi e inventari): il consumo teorico dagli esami non è in questo rilascio.
- Il riscontro delle fatture dei fornitori con ordine ed entrata non è in questo rilascio: richiede il collegamento con Finance.
- Gli ordini d'acquisto valgono per gli articoli di Magazzino Laboratorio e Magazzino TD. Gli acquisti della merce custodita da Silva
  non passano dalla Suite.
- Il criterio di valutazione a bilancio non è cambiato: il costo medio è calcolato e disponibile, la scelta va fatta con il
  commercialista.

File: migrazione `orders/033_registro_unico_acquisti.sql`; `orders/lib/ciclo.js`, `orders/routes/ciclo.js`, `orders/routes/unico.js`,
`orders/lib/amazonBusiness.js`; web `orders/pages/Fabbisogni.jsx`, `Acquisti.jsx`, `Budget.jsx`, `Fornitori.jsx`, `Movimenti.jsx`,
`DaFare.jsx`, `Orders.jsx`, `format.js`, `meta.js`, `lib/gruppi.js`; guida `suiteguida/content/15-orders.md`;
test `orders-ciclo-registro.test.mjs`.
