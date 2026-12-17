# Business Hub v0.99.85 · riorganizzazione sul modello Lead → Account → Opportunità → Contratto → Attività

Richiesta del CEO del 17/12/2026: "Rivedere interamente Business Hub sul modello di Salesforce … le cose ci siano una volta sola e in
un posto solo". Il flusso di costruzione del contratto e la pipeline non cambiano. Nessuna tabella nuova, nessuna migrazione.

## Menu: da 23 voci a 7
Oggi · Lead · Account · Opportunità (la pipeline) · Contratti · Aperture · Analisi; sotto, Organizzazioni e sedi, Impostazioni,
Registro attività. La linea di business è un filtro in testa alla pagina (`web/.../components/Hubbar.jsx`: `ConLinea`, `useLinea`,
`Vai`): resta nell'indirizzo (`?linea=SRV|PP|MDL|ALL`) e si ricorda sul dispositivo. Sostituisce la decisione del 06/11/2026 sulle
voci replicate per linea. Nella stessa fascia le schede della pagina (`?scheda=`).

| Prima | Ora |
|---|---|
| Cruscotto × 3 linee | Analisi › Cruscotto (per linea) |
| Ricerca prospect × 3 | Lead › Ricerca prospect, più Lead › Intorno a una sede |
| Pipeline × 3 | Opportunità |
| Clienti e prospect × 3, Clienti × 2 | Account (viste: Tutti, Prospect, In trattativa, Firmati in avvio, Clienti attivi, Dal gestionale) |
| Email da assegnare × 3 | Oggi › Posta da assegnare |
| Panoramica contratti, Tutti i contratti | Contratti (schede Elenco e Panoramica) |
| Punti Prelievo e Centri, Fascicoli | Aperture (schede) |
| DB Opportunità | Analisi › Tabella completa |

I vecchi indirizzi (`/business/clienti`, `/clienti-attivi`, `/ricerca-prospect`, `/email`, `/contratti-panoramica`, `/punti-prelievo`,
`/fascicoli`, `/db-opportunita`, `/service`, `/medicina-del-lavoro`, `/contratti-pp`) portano alla pagina nuova con gli stessi parametri.

## Oggi (`GET /api/business/hub/oggi?linea=&mie=1`)
Prossime azioni scadute e dei prossimi 3 giorni, offerte in attesa (fasi 4 e 5 ferme da 7 giorni), trattative ferme, account senza
owner o senza prossima azione, conferme del CEO, allegati da verificare, criticità, contratti in scadenza a 60 giorni, contratti in
bozza o proposta, clienti in ritardo sul pro quota (gestionale), clienti del gestionale senza account, promemoria delle aperture,
prospect da richiamare. Contatore di menu `oggi` = azioni scadute o di oggi più email da assegnare.

## Scheda account: da 17 schede a 7
Panoramica · Attività (Diario, Email) · Persone (Referenti, Accessi al Portale) · Trattativa e contratto (Contratto, Listino e offerta,
Kit e contrattualizzazione, Pacchetto di benvenuto; per i Punti Prelievo Contratto, Punto prelievi, Pacchetto) · Servizio (Criticità,
Ordini, Non conformità, Ticket, Circolari) · Documenti (Documenti, Fascicoli) · Gestionale. I componenti sono quelli di prima.
"Prossimo passo" (guida della fase): un solo passo per fase, con il pulsante che apre il punto giusto. Le fasi 4 e 6 avanzano da sole
all'invio del kit o dell'offerta e al caricamento del contratto firmato (già così dal codice: `avanzaFase`); la finestra "Cambia fase"
lo dice. Le chiavi di prima in `?scheda=` restano valide.

## Gestionale del cliente (StudioLab/Synclab)
- `GET /hub/accounts/:id/gestionale`: anagrafica del cliente nel gestionale (con email per fatture e non conformità, listino),
  differenze con l'anagrafica della Suite, andamento di 24 mesi, tempi di refertazione (mediana e 90° percentile per mese), mix,
  ultima accettazione, esami più richiesti, prezzi applicati, documenti, avvisi (nessuna accettazione da 30 giorni, calo del 30%,
  cliente non attivo, senza listino), data di aggiornamento di ogni insieme. `…/gestionale.xlsx`: gli stessi dati in un file.
- `POST /hub/accounts/:id/gestionale/aggiorna`: delta immediato di clienti, accettazioni, documenti e listini, in coda con i cicli.
- `GET /hub/gestionale/senza-account`: clienti attivi del gestionale con accettazioni negli ultimi 90 giorni e nessun account.
- Aggiornamento di giorno (`lib/synclab/sync.js`, `cicloIntraday`): oltre alle accettazioni ogni N minuti, ora anche clienti,
  documenti, listini ed esami ogni max(3 × N, 180) minuti (`altriDaEseguire`). Prima si aggiornavano solo di notte.

## Lead intorno a una sede
`POST /scouting/google/intorno` (`lib/scouting/google.js`, `cercaGoogleIntorno`): ricerca testuale di Google Places con cerchio
intorno alla sede e ordinamento per distanza, fino a 60 risultati, esclusi quelli oltre il raggio. Riporta distanza, valutazione,
recensioni, telefono, sito, collegamento a Google Maps, se è già nei lead o già account. Nulla si salva: all'aggiunta ai lead resta
l'identificativo del luogo (regola di Google) e il profilo si legge dal sito dell'azienda.

## Verifiche
`server/test/business-crm.test.mjs` (7 prove); test del Business Hub e di Synclab: 129 prove, 127 superate, 2 saltate.
