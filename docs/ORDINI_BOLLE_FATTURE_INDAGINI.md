# v0.99.78 · Bolle di consegna, fatture dei fornitori, indagini di mercato, consumo teorico, IVA, Amazon senza API (14/12/2026)

Decisioni del CEO del 14/12/2026 sui punti lasciati aperti dalla 0.99.77.

| Punto | Decisione | Fatto |
|---|---|---|
| Approvazione degli ordini delle strutture | "Rimangono a mano" | Nessuna modifica |
| Consumo teorico | "Proponi un consumo teorico mensile sulla base degli esami e dei consumi standard e segnala differenze rispetto alla giacenza inserita" | Analisi › Consumi › Teorico dagli esami |
| Riscontro delle fatture | "Costruiamolo!" | Entrate merci › Fatture dei fornitori; scadenze nello Scadenziario |
| Merce custodita da Silva | "In ascolto continuo di bolle@toscanadiagnostica.it; chiediamo a Silva di scannerizzare e inviare la bolla" | Entrate merci › Bolle di consegna; ordini d'acquisto anche per gli articoli del Magazzino Esterno |
| IVA | "IVA in sanità è indetraibile. Il fatturato è esente ex art. 10. I costi sono + IVA" | Aliquota per articolo, IVA mostrata come costo |
| Amazon | "Rendilo operativo subito" | Ordine a mano sul sito registrato nella Suite; le API restano pronte |
| Indagini di mercato | "Pubblica anche indagini di mercato" | Fabbisogni e ordini › Indagini di mercato, pagina pubblica di offerta |

## Consumo teorico dagli esami
Consumo standard = correlazione tra esame e materiale (pezzi per esame). Teorico del mese = esami del mese × pezzi per esame ÷ pezzi a
confezione. Effettivo = scarichi e confezioni mancanti all'inventario, dal registro. Giacenza attesa = giacenza dell'inventario
precedente + entrate del mese − teorico, confrontata con la giacenza inserita. Segnali: manca, avanza, consumo sopra o sotto il teorico;
soglia almeno una confezione e almeno il 25% del teorico. Limite: vale dove ci sono esami registrati per la sede (Produzione) e una
correlazione attiva; le sedi senza esami del mese sono elencate in fondo alla tabella.

## Bolle di consegna
Casella `ddt_mailbox` (predefinita bolle@toscanadiagnostica.it), letta ogni 5 minuti con le stesse credenziali Microsoft della casella
degli scontrini POS; serve che la casella esista e che l'applicazione della Suite sia autorizzata a leggerla. Lettura con Claude (PDF o
immagine): fornitore, numero, data, riferimento d'ordine, righe con codice, quantità, lotto, scadenza. Abbinamento del fornitore per
partita IVA o nome, degli articoli per codice a listino, codice Silva, codice, GTIN o descrizione identica, dell'ordine d'acquisto per
numero scritto sulla bolla o per ordine aperto del fornitore. Riscontro per riga: a posto, oltre l'ordine, non ordinato, non
riconosciuto, senza ordine; per la merce di Silva è mostrata la variazione della giacenza letta da Silva dopo la data della bolla.
La conferma registra l'entrata sull'ordine d'acquisto (per Magazzino Laboratorio e Magazzino TD carica anche il magazzino). Una bolla
senza ordine non si conferma: si abbina o si archivia con il motivo. Lo stesso file non entra due volte.

## Fatture dei fornitori
Registrazione con righe prese dagli ordini d'acquisto del fornitore (o righe senza ordine, in evidenza); il PDF si può far leggere per
precompilare testata e importi. Riscontro a tre vie: prezzo entro mezzo punto percentuale da quello dell'ordine; quantità fatturata,
sommata alle altre fatture sulla stessa riga, non oltre il ricevuto; somma delle righe uguale all'imponibile (5 centesimi). Conforme:
ok al pagamento. Difforme: ok solo con la motivazione scritta. Poi "pagata". Le fatture non pagate con scadenza compaiono nello
Scadenziario (area Finance). Non c'è la creazione automatica della richiesta di pagamento in Payments.

## IVA
`articles.vat_rate` (22% predefinita, da correggere sugli articoli con aliquota diversa). IVA mostrata come costo in: Tutte le
giacenze, ordini d'acquisto (schermo e PDF), fatture, e come dato in più in Valore di magazzino. Il valore delle chiusure per il
bilancio resta al netto dell'IVA: includerla cambia la cifra di bilancio e va deciso con il commercialista.

## Amazon Business senza API
Dal dettaglio di un ordine Amazon approvato: "Ordinato a mano sul sito" mostra i prodotti con il collegamento e la quantità; si
registra il numero d'ordine di Amazon e il totale; l'ordine passa in preparazione e segue il percorso normale fino all'arrivo
confermato dalla sede. Con le API abilitate: invio automatico, lettura dei prezzi una volta al giorno e segnalazione degli articoli in
offerta (prezzo almeno il 5% sotto quello atteso o di listino), anche in Da fare.

## Indagini di mercato
Indagine `IM-anno-progressivo` con uno o più articoli, fabbisogno annuo, scadenza. Ricerca: Amazon Business via API (se abilitate) e
Google con la ricerca programmabile (chiave Google e impostazione `search_cx` nel connettore); senza configurazione restano i
collegamenti per cercare a mano. I domini trovati da Google sono proposti come fornitori di mercato; l'email la indica una persona.
Inviti per email dalla casella `orders_sender` (predefinita ordini@toscanadiagnostica.it) con collegamento personale alla pagina
pubblica `/offerta/<codice>`: il fornitore indica prezzo a confezione, codice, consegna, minimo, oppure "non interessato". Del
collegamento si conserva solo l'impronta; un promemoria ne genera uno nuovo. Al fornitore non si mostrano il prezzo attuale né gli
altri invitati. Confronto con risparmio per confezione e annuo; "Adotta" porta l'offerta nel listino come fornitore preferito e
aggiorna il prezzo dell'articolo con lo storico; un fornitore nuovo entra in anagrafica.

## Da verificare in produzione
- Le caselle bolle@ e ordini@ devono esistere ed essere autorizzate all'applicazione Microsoft della Suite (lettura per bolle@, invio per
  ordini@). Se l'invio da ordini@ non è autorizzato, inviti e ordini d'acquisto risultano "non partiti".
- La lettura delle bolle con dati reali (scansioni di Silva) non è stata provata: i test usano una lettura simulata.
- Product Search API di Amazon: struttura della risposta letta in modo tollerante, da verificare con le API abilitate.

File: migrazione `orders/034_iva_bolle_fatture_indagini.sql`; `orders/lib/bolle.js`, `fatture.js`, `indagini.js`, `teorico.js`,
`amazonBusiness.js`, `ciclo.js`; `orders/routes/documenti.js`, `offerta.js`; `lib/scadenzario.js`; web `orders/pages/Bolle.jsx`,
`Fatture.jsx`, `Indagini.jsx`, `Consumi.jsx`, `pages/OffertaFornitore.jsx`, `App.jsx`; test `orders-bolle-fatture-indagini.test.mjs`.

## Manuale d'uso e Guida

Il Manuale d'uso della Suite TD (TD-SGI-MAN009_00) è a revisione 01 del 14/12/2026: il capitolo 20 Ordini e Magazzino è riscritto sul nuovo
processo, con tre schermate riprese nell'ambiente di collaudo. La Guida al widget Ordini e Magazzino (TD-SGI-MAN009_14) è a revisione 01.
Il codice del file del Manuale resta `_00` e la revisione è interna al documento, come per TD-SGI-MAN005, perché i codici MAN009_01–27
sono le Guide al widget. Nel modulo Guida alla Suite: `assets/manuale.pdf` è il Manuale rev. 01 seguito dall'Aggiornamento n. 1,
`assets/widget-orders.pdf` è la Guida rev. 01, le quattro sezioni di `content/15-orders.md` sono VALIDATE sul Manuale rev. 01.
