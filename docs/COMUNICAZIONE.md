# Comunicazione (chiave `comms`, area Direzione) · v0.99.17, 28/11/2026

Richiesta del CEO del 28/11/2026. Un solo luogo in cui nascono le liste di distribuzione della Suite e da cui partono le comunicazioni di massa per email, SMS e WhatsApp, istituzionali e promozionali. Il widget di Retail and Flow che si chiamava Comunicazione ora si chiama Community (chiave `comunicazione` invariata).

## Decisioni
- Email da info@toscanadiagnostica.it con un servizio di invio dedicato (Brevo), non dalla posta di Microsoft 365.
- SMS e WhatsApp con Twilio (decisione del CEO del 28/11/2026, "vogliamo tornare a Twilio", dopo una prima scelta di Skebby).
- SMS dalla regione Irlanda di Twilio (IE1): numero e testo sono trattati e conservati nell'Unione Europea fino alla consegna agli operatori.
- WhatsApp non è disponibile nella regione Irlanda: passa dall'infrastruttura predefinita di Twilio e da Meta. È una deroga alla regola "nessun dato fuori dall'Unione Europea", accettata dal CEO; da far validare al DPO.
- Il consenso promozionale è registrato da ogni applicazione che raccoglie il contatto: ogni contatto porta la fonte del suo consenso.
- Le liste si possono comporre dal personale della Suite (dipendenti e liberi professionisti), anche per struttura in cui lavora.

## Liste di distribuzione
- Dinamiche (una regola, letta a ogni uso): personale per tipo e struttura; clienti (Legal entity, a richiesta le sedi service); contatti per tipo.
- Una persona "lavora in" una struttura se è la sua sede in anagrafica, la sede di lavoro del contratto o della lettera d'impegno (Gestione del Personale), oppure se vi ha turni in Room Planning negli ultimi 180 giorni.
- Statiche: contatti scelti o incollati (una riga per contatto; chi esiste già non si duplica).
- "Disponibile nel widget Circolari": la lista compare in Circolari come lista automatica `COMMS:<id>` con chi ha un'email; togliendo la spunta in Circolari viene disattivata, non eliminata.

## Controlli prima dell'invio
1. Indirizzo valido per il canale (SMS e WhatsApp solo verso cellulari), nessun doppione.
2. Lista di esclusione permanente per indirizzo: disiscrizioni (collegamento in calce a ogni email, anche con un clic dal programma di posta), indirizzi respinti, reclami, esclusioni a mano. Una disiscrizione non si annulla dal widget.
3. Campagna promozionale: un contatto la riceve solo con consenso CONCESSO per quel canale (vale l'ultima registrazione; rifiuto e revoca prevalgono). Il personale la riceve come comunicazione interna. Un cliente dell'anagrafica senza consenso registrato solo per email. Da validare con il DPO.
4. Tetto di frequenza: massimo 2 messaggi promozionali per indirizzo in 7 giorni (impostabile).
5. Testo: campi sconosciuti e testo vuoto bloccano; parole che fanno pensare a un dato sanitario generano un avviso; SMS oltre 4 parti bloccato.
6. Invio di prova obbligatorio; ogni modifica al contenuto riporta la campagna in bozza e annulla prova e approvazione.
7. Approvazione di un amministratore diverso da chi chiede l'invio: sempre per le promozionali, oltre 100 destinatari per le altre (impostabile). Il titolare della Suite può approvare le proprie.
8. Conferma del numero dei destinatari al momento dell'invio; se è cambiato va riconfermato.
9. SMS e WhatsApp solo nei giorni feriali, dalle 9 alle 20 (impostabile). Invio a scaglioni dal job `comms:coda` (ogni minuto); prima di ogni messaggio si ricontrolla la lista di esclusione.
10. Registro di tutte le operazioni.

## Collegare i canali (variabili d'ambiente del servizio su Render)
- Email: `COMMS_BREVO_API_KEY`. Dominio e mittente già autenticati in Brevo. Per le statistiche: webhook transazionale di Brevo verso l'indirizzo degli eventi (Canali e controlli).
- Twilio, conto: `COMMS_TWILIO_ACCOUNT_SID`.
- SMS: `COMMS_TWILIO_IE1_KEY_SID`, `COMMS_TWILIO_IE1_KEY_SECRET`, una chiave API creata nella regione Irlanda (le chiavi della regione predefinita lì non valgono). Mittente: un numero del conto con regione attiva IE1, oppure un nome di al massimo 11 caratteri registrato presso Twilio (obbligo AGCOM per l'Italia), aggiunto in Canali e controlli.
- WhatsApp: `COMMS_TWILIO_KEY_SID`, `COMMS_TWILIO_KEY_SECRET` (regione predefinita). Serve un mittente WhatsApp attivo sul conto (numero verificato da Meta) e almeno un modello approvato (Twilio, Content Template Builder). Una campagna WhatsApp parte solo da un modello approvato; un modello di categoria marketing obbliga la finalità promozionale.
- Lo stato di SMS e WhatsApp arriva da Twilio da solo: l'indirizzo viaggia con ogni messaggio (StatusCallback), non va configurato in Twilio.
- Skebby resta come ripiego per gli SMS, usato solo se le chiavi IE1 di Twilio mancano e ci sono `COMMS_SKEBBY_USER` e `COMMS_SKEBBY_PASSWORD`.
- Senza credenziali il canale risulta "non collegato": le campagne si preparano e si approvano, non partono.

## Profili
ADMIN (approva, canali e controlli, registro), EDITOR (contatti, liste, modelli, campagne), VIEWER. Widget riservato: nessun accesso senza profilo.

## Statistiche (v0.99.16)
- Email: Brevo chiama la Suite a ogni evento (`POST /api/comms/pub/eventi/brevo/<segreto>`, indirizzo in Canali e controlli, da inserire in Brevo tra i webhook transazionali con tutti gli eventi). Si registrano consegna, apertura, clic (con il collegamento), rimbalzo definitivo e temporaneo, reclamo, disiscrizione dal programma di posta.
- Un rimbalzo definitivo, un indirizzo non valido o bloccato, un reclamo e una disiscrizione mettono l'indirizzo in lista di esclusione da soli.
- SMS e WhatsApp: Twilio comunica lo stato di ogni messaggio (`POST /api/comms/pub/eventi/twilio/<segreto>`): consegnato, letto (WhatsApp), non consegnato. Il job `comms:esiti` rilegge ogni 10 minuti gli SMS senza esito. Un numero che non riceverà mai (non valido, fisso, non su WhatsApp) va in esclusione.
- Dove si leggono: nella campagna (tassi di consegna, apertura e clic, collegamenti seguiti, risultato per lista, esito per destinatario con filtri ed esportazione CSV) e nella pagina Statistiche (totali per canale nel periodo, messaggi per mese, una riga per campagna).
- Aperture e clic si calcolano sui consegnati. Le aperture sono indicative; i clic sono il dato affidabile. Finché il fornitore non comunica nessun esito i tassi non si dichiarano.
- "Verifica il collegamento" (Canali e controlli) interroga il fornitore senza inviare nulla: chiave, piano e mittente per l'email; accesso, crediti e alias con il loro stato per gli SMS.
- Alias Skebby: si leggono da `GET /alias`; utilizzabili quelli con stato 1 (confermato da Skebby), 2 (confermato da AGCOM), 9 (pre-confermato).

## Non ancora fatto
- Lettura automatica dei contatti e dei consensi da StudioLab, TuoTempo e GIPO: la copia StudioLab non contiene telefono, email né consenso dei pazienti; TuoTempo e GIPO non hanno ancora un connettore. Oggi i contatti esterni entrano a mano o da elenco incollato, con la fonte del consenso dichiarata.
- Nessuna prova su conti veri di Brevo e Twilio: le chiamate seguono la documentazione dei fornitori e sono provate contro un fornitore finto. La prima verifica reale è il pulsante "Verifica il collegamento".
