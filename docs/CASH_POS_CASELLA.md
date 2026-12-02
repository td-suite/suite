# Cash Management · Scontrini POS dalla casella pos@ (v0.99.47)

Richiesta del CEO, 02/12/2026: nel rendiconto, area Scontrini POS, ascoltare ogni minuto `pos@toscanadiagnostica.it` e abbinare solo ciò che riguarda quella sede e quel giorno; numero TML del POS nelle impostazioni di sede; pulsante "Recupera chiusura del …" che non annulla gli altri dati della pagina.

## Come funziona

- Alla casella arrivano foto o scansioni (JPG, PNG, PDF) dello scontrino di **chiusura giornaliera** del POS.
- Mentre un rendiconto è in **bozza**, la pagina chiama `POST /api/cash/reports/:id/pos-casella` all'apertura, ogni 60 secondi (a scheda visibile) e con il pulsante **Recupera chiusura del gg/mm/aaaa**. Il server legge la casella al più una volta ogni 50 secondi in tutta la Suite.
- Ogni allegato nuovo viene letto (TML, data, ora, numero chiusura, totale, dettaglio per circuito) e registrato in `cash.pos_inbox`. Lo stesso file non si rilegge (sha256).
- Al rendiconto arrivano **solo** le chiusure con il TML della sede (Sedi e fondo cassa > Terminali POS) e la data del rendiconto. Un TML appartiene a una sola sede: il salvataggio di un TML già usato da un'altra sede è rifiutato.
- Le righe si aggiungono alla tabella Scontrini POS **nella pagina**, senza ricaricarla: banconote, monete, bonifici, note e righe scritte a mano restano. Si registrano con il normale salvataggio del rendiconto. Una riga tolta a mano non viene rimessa dall'ascolto; il pulsante la ripropone.
- Una riga per circuito quando il dettaglio quadra con il totale, altrimenti una riga sola con il totale (circuito "Altro"). Chiusura a zero: nessuna riga, resta la conferma "nessun incasso POS".
- Dalla riga e dall'elenco si apre lo scontrino originale. Una chiusura già registrata in un rendiconto non entra in un altro.
- Sotto il titolo della scheda: stato dell'ascolto, chiusure arrivate, chiusure del giorno con un TML di nessuna sede (per completare le impostazioni), errore di lettura della casella.

## Lettura dell'immagine

1. Claude (chiave Anthropic della Suite, Amministrazione > Impostazioni > Claude), su immagine ridotta a 2000 px.
2. In mancanza della chiave o se la lettura fallisce: OCR locale (tesseract, già nell'immagine Docker) con lettore a regole (TML, data, totale generale; senza dettaglio per circuito).

Lo scontrino di chiusura non contiene dati di pazienti. La lettura con Claude manda l'immagine ad Anthropic, come già avviene per Referti esterni.

## Requisiti in produzione

- Credenziali Microsoft Graph della Suite con `Mail.Read` applicativo che copra la casella `pos@toscanadiagnostica.it` (se c'è una application access policy, la casella va aggiunta al gruppo consentito). Senza, la scheda mostra il motivo e l'inserimento resta manuale.
- Variabili facoltative: `CASH_POS_MAILBOX` (casella diversa), `TESSERACT_BIN`, `PDFTOPPM_BIN`, `OCR_LANG`.
- Dipendenza nuova: `sharp` (riduzione e raddrizzamento delle foto). Se non si carica, l'immagine si usa così com'è.
- Alla prima lettura si considerano i messaggi degli ultimi 7 giorni.

## Limiti noti

- Le foto in formato HEIC non si leggono: dal telefono inviare JPG o PDF.
- Si leggono gli allegati veri di qualsiasi dimensione fino a 15 MB e le immagini inserite nel corpo della mail sopra 15 KB (sotto sono i loghi delle firme). Il tipo del file si riconosce dai byte, non da quello dichiarato dalla posta (v0.99.48).
- Ogni messaggio letto lascia una riga in `cash.pos_inbox_messaggi` con l'esito; la scheda mostra gli ultimi messaggi delle 48 ore ("Ultimi messaggi arrivati alla casella").
- La lettura con Claude e quella OCR su foto reali vanno verificate sui primi scontrini veri: le prove automatiche usano letture simulate e un'immagine sintetica.

## Collaudo

Fuori produzione, con `CASH_POS_LETTURA_MOCK=1`: `POST /api/cash/reports/pos-casella/simula` (amministratori) registra un file come se fosse arrivato alla casella; il file è il JSON della lettura attesa. Test: `server/test/cash-pos-casella.test.mjs`.
