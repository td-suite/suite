# Gestione del Personale (v0.77.0)

Dal 16/11/2026 il widget "Contratti del Personale" si chiama **Gestione del Personale**. Chiave del modulo, indirizzi e profili non cambiano
(`contracts`, `/contracts`, profili ADMIN, HR, VIEWER, LP). Oltre a contratti e dossier gestisce formazione ed ECM, tirocinanti e medicina
del lavoro. Tutto ciò che nasce qui entra nel Calendario delle scadenze del modulo, nello Scadenzario della Suite e nei richiami della
casella People.

## Formazione ed ECM

Scheda della persona, sezione **Formazione ed ECM**: una riga per corso, svolto o programmato (tabella `contracts.formazione`).
"Nuovo corso o attestato" accetta il file dell'attestato: il lettore con l'API di Anthropic (lo stesso degli allegati del dossier) propone
titolo, ente, data, ore, crediti ECM, scadenza e codice evento. Nulla si salva finché chi carica non conferma. Senza chiave API la lettura è
un'euristica sul testo e va controllata campo per campo. L'attestato finisce nel Dossier (categorie ECM, FORMAZIONE_SICUREZZA, FORMAZIONE)
senza scadenza propria: la scadenza la porta il corso, così non compare due volte.

**Contatore ECM**, solo per le professioni sanitarie. È soggetto chi ha tipo di persona Medico o Personale sanitario oppure una mansione o
disciplina sanitaria (infermiere, TSRM, tecnico di laboratorio, biologo, fisioterapista e simili). La scelta si corregge a mano da
"Posizione ECM". I tirocinanti non sono soggetti.

- Obbligo predefinito: **150 crediti nel triennio 2026-2028** (Commissione nazionale per la formazione continua, delibera n. 1 del 5 marzo
  2026). La richiesta parlava di 60 l'anno e 180 nel triennio: il dato di legge è 150, quindi 50 l'anno come riferimento. Il valore si
  cambia in Impostazioni (`ecm_obbligo_triennio`, `ecm_triennio_inizio`) e, per la singola persona, in "Posizione ECM" (obbligo personale,
  riduzioni per esoneri ed esenzioni con motivo obbligatorio).
- Contatore: dovuti meno crediti dei corsi svolti con data nel triennio. Un corso programmato non riduce nulla.
- Obiettivo progressivo a fine anno (un terzo, due terzi, tutto): è indicativo, il vincolo di legge è sul triennio.
- Menu **Formazione ed ECM**: quadro di tutte le professioni sanitarie con crediti per anno, acquisiti, dovuti, mancanti.
- Una posizione riconosciuta in automatico mostra il contatore ma **non genera scadenze né richiami finché non è attivata**: si attiva dal
  quadro ("Attiva"), salvando la Posizione ECM o registrando il primo attestato con crediti. Serve a non far partire richiami a tutto il
  personale sanitario prima che gli attestati già posseduti siano stati caricati.

### Risorsa non considerata per l'anno (v0.79.0)

Dal quadro **Formazione ed ECM**, pulsante "Non considerare nel <anno>" con motivo obbligatorio (maternità, lunga assenza, ingresso a fine
anno). Per quell'anno la risorsa non ha obiettivo, scadenze né richiami ECM e non entra negli indicatori; resta in elenco con l'etichetta
e il motivo. L'obbligo del triennio non cambia (per ridurlo c'è la riduzione in "Posizione ECM") e l'obiettivo progressivo si ripartisce
sui soli anni considerati. "Riconsidera" annulla. Dati: `ecm_profili.anni_esclusi`, `esclusione_motivo` (migrazione 024).

## Tirocinanti

Terzo tipo di persona oltre a dipendente e libero professionista (`people.kind = TIROCINANTE`, migrazione core 058). Menu **Tirocinanti**:
nuovo tirocinante ed elenco. Il tirocinio (`contracts.tirocini`) contiene convenzione con l'ente promotore, periodo, ore, indennità, sede,
**tutor aziendale** (un dipendente o un professionista, mai un tirocinante), **progetto formativo individuale** (da richiedere, richiesto,
ricevuto, firmato) e **giudizio finale** del tutor (esito, data, testo).

- "Richiedi il progetto formativo" registra la richiesta e, a scelta, la invia all'ente promotore dalla casella People.
- Il dossier del tirocinante ha i suoi documenti attesi: convenzione (contratto di inserimento), progetto formativo firmato, coperture INAIL
  e RC, formazione sicurezza, registro presenze, scheda di valutazione, attestazione finale.
- Un tirocinante non compare tra i dipendenti né tra gli LP, non entra nel Piano Ferie e nel Rimborso Spese (riservati ai dipendenti), non
  ha CCNL, RAL o busta paga. Il profilo LP non lo vede.

## Medicina del lavoro

Per dipendenti e tirocinanti. In Suite stanno **solo** il giudizio di idoneità alla mansione, le eventuali prescrizioni o limitazioni, il
protocollo sanitario assegnato e il calendario delle visite. Diagnosi, referti e cartella sanitaria restano al medico competente: i campi
con quei nomi sono rifiutati e l'audit registra che un giudizio è stato inserito, non quale.

- Accesso: profili ADMIN e HR e il titolare. Il profilo di sola lettura non vede la sezione. Ogni consultazione è nel registro letture.
- Scheda della persona, sezione **Medicina del lavoro**: sorveglianza attiva o non soggetto, protocollo, periodicità, medico competente,
  visite (preventiva, periodica, cambio mansione, rientro, su richiesta, cessazione) con giudizio e prossima visita.
- Menu **Medicina del lavoro**: personale in scadenza, protocolli sanitari, ultime convocazioni.
- **Convocazioni**: solo gli amministratori del widget (profilo ADMIN, quindi anche il titolare). Si seleziona il personale in scadenza, si
  indicano data, ora, luogo e medico; ogni persona riceve un'email personale dalla casella People con l'ufficio People in copia. La visita
  convocata entra in calendario. Chi non ha email resta convocato e l'esito lo segnala.
- Una persona senza scheda né visite è "da impostare" e **non genera scadenze**: al primo avvio nessuno ha visite registrate.

### Profilo MDL: sola lettura delle scadenze (v0.79.0)

Profilo "Scadenze di medicina del lavoro (sola lettura)", pensato per il responsabile HQS. Vede una sola pagina (`/contracts/scadenze-mdl`,
API `GET /mdl/scadenze`): persona, mansione, sede e area, ultima visita, prossima visita dovuta, stato, visita fissata. **Non vede** giudizi di
idoneità, prescrizioni, schede, dossier, contratti, dati economici; non convoca e non modifica nulla. Elenco chiuso in `lib/access.js`
come per il profilo LP: ogni altra route del modulo, comprese quelle future, risponde 403. Nello Scadenzario della Suite vede, del
personale, le sole righe di medicina del lavoro. Si assegna in Amministrazione, Utenti.

## Scadenze e richiami

Nuovi tipi in `lib/deadlines.js` (unica fonte di Calendario, Scadenzario e richiami):

| Tipo | Scadenze | Richiamo a |
| --- | --- | --- |
| FORMAZIONE | rinnovo di un corso, corso programmato | persona, HR in copia |
| ECM | crediti mancanti a fine triennio, obiettivo di fine anno | persona, HR in copia |
| TIROCINIO | progetto formativo da ottenere, fine tirocinio, giudizio finale | HR |
| MDL | visita fissata, visita periodica o preventiva da programmare | HR |

I destinatari si cambiano in Impostazioni, Casella People, come per gli altri tipi.

## Limiti dichiarati

- La lettura degli attestati con l'API reale non è stata provata da qui: i test usano la lettura di prova.
- Un attestato che arriva per email alla casella People viene archiviato nel Dossier all'approvazione, ma **non** crea da solo la riga di
  formazione né riduce il contatore: va registrato dalla sezione Formazione ed ECM.
- I crediti ECM non sono riconciliati con l'anagrafe Co.Ge.A.P.S.: il contatore conta ciò che viene caricato in Suite.
- Il trattamento dei giudizi di idoneità va validato con il DPO (base giuridica, tempi di conservazione, registro dei trattamenti).

## v0.99.12 · Profilo "Liberi professionisti (gestione)" (27/11/2026)

Decisione del CEO: il profilo LP di Gestione del Personale **non è più in sola lettura, è editor dei liberi professionisti** ("altrimenti Room Planning non è usabile": i professionisti dei turni vengono da questa anagrafica). Nel catalogo il profilo si chiama ora "Liberi professionisti (gestione)"; la chiave resta `LP`, quindi chi lo aveva lo ha già con i nuovi permessi.

- **Può**: inserire un nuovo professionista (menu "Nuovo professionista"), correggere l'anagrafica, inserire e modificare l'incarico e i compensi, caricare, leggere ed eliminare i documenti del dossier, aggiungere scadenze manuali, generare e archiviare il contratto di incarico, registrare la cessazione, riattivare, **eliminare** (con motivazione).
- **Non può**, come prima: vedere o toccare dipendenti e tirocinanti in nessuna forma; creare una persona che non sia un libero professionista; trasformare un professionista in dipendente o tirocinante; caricamento massivo da Excel, segnalazioni e solleciti delle scadenze, formazione ed ECM, impostazioni, CCNL, scouting, casella People, benefit.
- Il controllo resta l'elenco chiuso di `lib/access.js` (`lpGuard`): ogni route non elencata risponde 403, anche quelle future. Le route con una persona nell'indirizzo passano solo se la persona è un LP.
- Test: `server/test/contracts-profilo-lp.test.mjs` (7 test: ciclo completo su un professionista; nessuna scrittura su dipendenti e tirocinanti).


## CV Box: valutazione delle candidature dei responsabili di funzione (v0.99.19)

Richiesta del CEO del 29/11/2026. Codice: `server/src/modules/contracts/lib/candidature.js`, `routes/valutazioni.js`, migrazione `029_cv_valutazione.sql`; web `pages/Valutazioni.jsx`, `components/FunzioniCv.jsx`.

**Funzioni.** Otto funzioni (tabella `cv_funzioni`), ciascuna con i suoi responsabili (`cv_funzione_valutatori`, utenti della Suite), le aree che vi portano (`cv_funzione_aree`) e le parole cercate nel ruolo del candidato. La funzione di un CV (`cv_box.funzione_id`) è, nell'ordine: quella proposta dalla sintesi automatica; la funzione "per professione" le cui parole compaiono nel ruolo (Infermieri, Ostetriche, Fisioterapisti; Medici e Specialisti); la funzione dell'area di destinazione; la funzione le cui parole compaiono nel ruolo. Se nessuna regola risponde il CV resta "da smistare" e HR sceglie la funzione dalla scheda.

**Notifiche.** All'arrivo (casella recruitment@ o caricamento a mano) ogni responsabile della funzione riceve una notifica nella Suite e un'email, una sola volta per candidatura (`cv_notifiche`); più candidature nella stessa lettura diventano un solo messaggio. Chi carica il CV non viene avvisato del proprio caricamento. I CV senza funzione vanno ai destinatari dell'esito. Cambiando la funzione di un CV, i responsabili della nuova funzione vengono avvisati. Le email contengono nome, ruolo e funzione, mai il file.

**Valutazione.** Il responsabile apre "Candidature da valutare", legge sintesi e CV, sceglie esito (Da incontrare, Da tenere in evidenza, Non in linea), voto e note. "Completa la valutazione" avvisa i destinatari dell'esito (impostazione `cv_esito_destinatari`: CEO e HR Manager), tranne chi ha valutato. Una valutazione completata si può correggere; il nuovo avviso parte solo se cambia l'esito. Le valutazioni dei colleghi si vedono dopo aver dato la propria.

**Accesso.** Profilo `CV` (Valutazione candidature): elenco chiuso in `lib/access.js`, solo contatori, stato e le route `/scouting/valutazioni`, che rispondono sulle sole candidature delle funzioni dell'utente. Chi ha già un altro profilo (es. LP) valuta in aggiunta. I responsabili e i destinatari dell'esito li sceglie solo il titolare della Suite: la nomina assegna il profilo CV a chi non ha un profilo del modulo, la revoca lo toglie a chi resta senza funzioni. Aree, parole e punto zero: profili ADMIN e HR.

**Punto zero.** Dal CV Box, pulsante "Punto zero": anteprima di chi riceve che cosa, poi invio di un messaggio per responsabile con le candidature aperte non ancora valutate. Non parte da solo alla pubblicazione.

**Scadenzario.** Le scadenze del personale nello Scadenzario della Suite si vedono solo con il livello titolare o con un profilo ADMIN, HR o VIEWER del modulo. Prima della v0.99.19 le vedeva anche un amministratore della Suite senza profilo.

## Profilo ANAG: liberi professionisti e anagrafica dei dipendenti, senza retribuzioni (v0.99.23)

Richiesta del CEO del 29/11/2026. Elenco chiuso in `lib/access.js` (come LP): tutto ciò che non è previsto risponde 403.

- **Liberi professionisti**: tutto ciò che fa il profilo LP, compensi compresi.
- **Dipendenti**: elenco e scheda senza dati economici o contrattuali (RAL, costi, livello, tipo di contratto, ore, MBO, IBAN, note HR, motivo di cessazione); nuova persona con anagrafica, sede, categoria e ruolo, senza contratto di lavoro; modifica degli stessi dati. Mai contratto, busta paga, lettere di impegno, dossier, scadenze, cessazione, eliminazione, CCNL, importazioni, impostazioni.
- IBAN e note HR non si leggono e non si scrivono da questo profilo (il server li scarta dal corpo della richiesta).
- Scadenze ed estratto dei costi: solo liberi professionisti. Scadenzario della Suite: nessuna riga del personale.
- Lo assegna solo il titolare (modulo riservato), in Amministrazione > Utenti.

Elenco delle risorse: nuovo filtro **Sede** (sede di appartenenza, altre sedi in cui opera, sede di lavoro del contratto).

## Sospensione temporanea (v0.99.24)

Pulsante "Sospendi" nella scheda persona (profili Amministratore e Risorse umane): motivo (maternità o paternità, malattia, infortunio, aspettativa, altro), dal, rientro previsto (vuoto = fino a riattivazione), note. Colonne `person_ext.suspended_from`, `suspended_until`, `suspension_reason`, `suspension_note`. La persona resta ATTIVA in organico; è "sospesa" dal giorno d'inizio all'ultimo giorno di assenza, poi torna attiva da sola; "Riattiva ora" chiude prima. Il motivo è un dato particolare: lo leggono solo ADMIN e HR; elenco e Room Planning ricevono solo "sospeso fino al". In Room la persona resta nell'elenco con l'avviso e non entra nella pianificazione settimanale. Registro `RESOURCE_SUSPEND` e `RESOURCE_RESUME`.

Nella finestra "Modifica anagrafica" il Ruolo e la Data di ingresso stanno subito dopo la Sede; per i dipendenti il ruolo si sceglie dal catalogo Ruoli.

## Invio al candidato di lettere e proposte (v0.99.29)

Pulsante "Invia al candidato" sui documenti generati (lettera di impegno, proposta di contratto di lavoro, apprendistato, collaborazione professionale), per i profili Amministratore e Risorse umane. Finestra con destinatario (email dell'anagrafica), copia (il titolare della Suite), oggetto e testo modificabili; allegato il PDF (DOCX se manca). Parte dalla casella di selezione (`cv_inbox`, recruitment@); se Microsoft rifiuta l'invio da quella casella l'operazione si ferma con l'errore, senza ripiegare su un'altra casella. L'invio è registrato sul documento (`generated_documents.sent_at`, `sent_to`, `sent_cc`, `sent_from`, `sent_by`) e nel registro (`DOCUMENT_SENT`); la lettera in bozza passa a "Inviata". Le risposte arrivano a recruitment@: la lettura della casella salta i messaggi con "lettera di impegno" o "proposta di contratto" nell'oggetto, perché non sono curriculum. Rotte `GET` e `POST /documents/:id/invio`.

v0.99.28: una lettera di impegno aperta da un CV del CV Box non chiede più di allegare il CV, che passa da solo nel dossier al salvataggio.
