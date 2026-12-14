# v0.99.75 · Ricerca dell'articolo negli ordini, Amazon Business, Consumi (14/12/2026)

Richieste del CEO del 14/12/2026.

## 1. Ricerca del singolo articolo negli ordini
Archivio ordini (`/orders/ordini`): campo "Cerca un articolo". Trova gli ordini con almeno una riga il cui articolo corrisponde per nome,
codice, codice Silva, codice del fornitore, GTIN o ASIN. Più parole: devono comparire tutte, in qualsiasi ordine. Sotto il numero
dell'ordine compaiono gli articoli trovati con le confezioni; sopra la tabella il totale delle confezioni. Nuovo filtro "Canale"
(Magazzino Esterno, Magazzino TD, Amazon Business). Limite invariato: 500 ordini per ricerca.
API: `GET /api/orders/orders?articolo=...` (campo `articoli_trovati` su ogni ordine).

## 2. Amazon Business (spese minute e cancelleria)
- Articoli con `source = 'AMAZON'`, codice automatico `AMZ-0001`, ASIN obbligatorio e unico, prezzo atteso facoltativo, categoria
  predefinita "Cancelleria e spese minute". Si creano in Ordini e Magazzino › Amazon Business › Articoli e sono ordinabili dal catalogo.
- All'approvazione l'ordine con soli articoli Amazon prende il canale AMAZON; l'ordine misto si divide (figlio `<numero>-AMZ`), come
  per il Magazzino TD. Gli articoli Amazon non vanno mai a Silva.
- Invio: Ordering API di Amazon Business (`POST /ordering/2022-10-30/orders`, regione EU), autenticazione Login with Amazon con
  refresh token. Connettore in Amministrazione › Connettori › Amazon Business: client id, client secret, refresh token, identificativo
  del gruppo di acquisto, email dell'acquirente, telefono, tetto per ordine.
- Sicurezze: connettore spento alla nascita; **modalità di prova accesa** (Amazon controlla e non crea l'ordine); invio automatico
  all'approvazione spento; tetto per ordine; il prezzo atteso diventa la salvaguardia del prezzo di Amazon; un ordine reale non si
  invia due volte.
- Dopo l'invio reale: ordine "In preparazione" con i numeri d'ordine Amazon e il totale; le quantità rifiutate da Amazon riducono
  l'approvato e restano scritte sulla riga. Ogni 30 minuti la Suite rilegge lo stato: alla prima spedizione l'ordine diventa
  "Spedito" con corriere, numero di tracciamento e consegna prevista.
- Arrivo: la API di Amazon non comunica la consegna avvenuta. La sede (o l'Area Operations) conferma le confezioni arrivate dal
  dettaglio dell'ordine: entrano subito nella giacenza della sede. Arrivo parziale: l'ordine resta "Spedito" con il residuo; a
  residuo zero si chiude. Da lì scarico, giacenza mensile e consumi come per ogni altro articolo.

### Da verificare con il primo ordine in modalità di prova
La documentazione pubblica descrive la struttura dell'ordine, non il dettaglio di tre riferimenti: gruppo (`GroupIdentity`), acquirente
(`UserEmail`) e metodo di pagamento (`StoredPaymentMethod`). Sono scritti come li ricordo: se Amazon li rifiuta, l'errore compare
sull'ordine e si correggono in `orders/lib/amazonBusiness.js` (funzione `componiOrdineAmazon`).

### Cosa serve da Amazon (non dipende dalla Suite)
Abilitazione alle API di Amazon Business: registrazione dello sviluppatore, verifica d'identità del legale rappresentante,
approvazione dei ruoli, creazione dell'applicazione, autorizzazione da parte dell'amministratore dell'account (rilascia il refresh
token). Amazon indica alcune settimane. Sull'account: un gruppo con sistema di acquisto "Ordering API", metodo di pagamento e
indirizzi del gruppo. Limiti dichiarati della API: niente prodotti digitali, buoni regalo, Fresh, articoli pesanti o voluminosi.

## 3. Consumi (Ordini e Magazzino › Consumi)
Per sede, articolo e mese, in confezioni. Consumate = confezioni scaricate + rettifiche della giacenza mensile (quelle trovate in
meno sono consumo non scaricato, quelle in più lo riducono). A fianco: ordinate (approvate nel mese) e ricevute.
Schede: Da controllare, Per articolo, Per sede, Sede e articolo. Filtri: periodo (predefinito sei mesi), sede, categoria, articolo.
Segnali: picco (ultimo mese concluso oltre il 50% sopra la media dei precedenti, con almeno due mesi e media di almeno una
confezione), accumulo (ordinato almeno una volta e mezza il consumato e almeno 3 confezioni in più), non misurato (ordini senza
scarichi né giacenze). Excel con quattro fogli. Le strutture TD vedono solo i propri consumi.
Limiti: il valore è calcolato solo per gli articoli con prezzo a confezione (Magazzino TD e Amazon Business); per gli articoli del
Magazzino Esterno il prezzo è nell'unità della giacenza di Silva e non viene convertito. Il Magazzino Laboratorio non è in questa
pagina: i suoi consumi sono nell'ordine mensile del laboratorio. I clienti Service non hanno consumo misurabile.

File: `orders/lib/amazonBusiness.js`, `orders/routes/amazon.js`, `orders/lib/consumi.js`, `orders/routes/stats.js`,
`orders/lib/magazzinoTd.js`, `orders/routes/orders.js`, migrazioni `064_connettore_amazon_business.sql` e
`orders/031_amazon_business.sql`; web `orders/pages/AmazonBusiness.jsx`, `Consumi.jsx`, `Orders.jsx`, `components/amazon.jsx`;
test `orders-amazon-consumi.test.mjs`.

## 4. Cruscotto › Ultimi movimenti: eliminazione degli ordini annullati
L'Area Operations elimina dall'elenco un ordine annullato con il cestino sulla riga, oppure tutti gli annullati in elenco con
"Elimina gli annullati". È la stessa eliminazione definitiva dell'Archivio ordini (con conferma, scritta nel registro attività):
resta rifiutata per gli ordini con confezioni già caricate o usate e per quelli nati da una giacenza mensile ancora collegata.
