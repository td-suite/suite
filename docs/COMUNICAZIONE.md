# Comunicazione (chiave `comms`, area Direzione) · v0.99.16, 28/11/2026

Richiesta del CEO del 28/11/2026. Un solo luogo in cui nascono le liste di distribuzione della Suite e da cui partono le comunicazioni di massa per email, SMS e WhatsApp, istituzionali e promozionali. Il widget di Retail and Flow che si chiamava Comunicazione ora si chiama Community (chiave `comunicazione` invariata).

## Decisioni
- Email da info@toscanadiagnostica.it con un servizio di invio dedicato (Brevo), non dalla posta di Microsoft 365.
- SMS con Skebby. Nessun dato fuori dall'Unione Europea.
- WhatsApp predisposto e spento: manca un fornitore con dati nell'Unione Europea.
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
- Email: `COMMS_BREVO_API_KEY`. Il dominio toscanadiagnostica.it va autenticato in Brevo (record DNS indicati da Brevo) prima del primo invio.
- SMS: `COMMS_SKEBBY_USER`, `COMMS_SKEBBY_PASSWORD`. Gli alias mittente si registrano sul conto Skebby (AGCOM) e si leggono da "Canali e controlli › Leggi gli alias dal fornitore".
- Senza credenziali il canale risulta "non collegato": le campagne si preparano e si approvano, non partono.

## Profili
ADMIN (approva, canali e controlli, registro), EDITOR (contatti, liste, modelli, campagne), VIEWER. Widget riservato: nessun accesso senza profilo.

## Statistiche (v0.99.16)
- Email: Brevo chiama la Suite a ogni evento (`POST /api/comms/pub/eventi/brevo/<segreto>`, indirizzo in Canali e controlli, da inserire in Brevo tra i webhook transazionali con tutti gli eventi). Si registrano consegna, apertura, clic (con il collegamento), rimbalzo definitivo e temporaneo, reclamo, disiscrizione dal programma di posta.
- Un rimbalzo definitivo, un indirizzo non valido o bloccato, un reclamo e una disiscrizione mettono l'indirizzo in lista di esclusione da soli.
- SMS: il job `comms:esiti` legge da Skebby ogni 10 minuti lo stato dei messaggi partiti negli ultimi tre giorni, finché non è definitivo. Un numero non valido va in esclusione.
- Dove si leggono: nella campagna (tassi di consegna, apertura e clic, collegamenti seguiti, risultato per lista, esito per destinatario con filtri ed esportazione CSV) e nella pagina Statistiche (totali per canale nel periodo, messaggi per mese, una riga per campagna).
- Aperture e clic si calcolano sui consegnati. Le aperture sono indicative; i clic sono il dato affidabile. Finché il fornitore non comunica nessun esito i tassi non si dichiarano.
- "Verifica il collegamento" (Canali e controlli) interroga il fornitore senza inviare nulla: chiave, piano e mittente per l'email; accesso, crediti e alias con il loro stato per gli SMS.
- Alias Skebby: si leggono da `GET /alias`; utilizzabili quelli con stato 1 (confermato da Skebby), 2 (confermato da AGCOM), 9 (pre-confermato).

## Non ancora fatto
- Lettura automatica dei contatti e dei consensi da StudioLab, TuoTempo e GIPO: la copia StudioLab non contiene telefono, email né consenso dei pazienti; TuoTempo e GIPO non hanno ancora un connettore. Oggi i contatti esterni entrano a mano o da elenco incollato, con la fonte del consenso dichiarata.
- WhatsApp: fornitore da confermare (proposta: 360dialog con archiviazione locale nell'Unione Europea); i modelli WhatsApp vanno approvati da Meta.
- Nessuna prova su conti veri di Brevo e Skebby: le chiamate seguono la documentazione dei fornitori e sono provate contro un fornitore finto. La prima verifica reale è il pulsante "Verifica il collegamento".
