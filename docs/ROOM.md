# Room Planning · dal piano della sede a Turni, Presenze e Calendario

Il personale di una sede (Sedi e ambulatori > Personale: medici, personale sanitario, accettazione) e gli ambulatori formano il **piano
della sede** (settimana-tipo calcolata da `lib/engine.js computePlan`). Dalla v0.68.4 tutto ciò che il piano assegna arriva, senza
passaggi manuali, in **Turni** ("Genera dalla pianificazione"), **Presenze** (giornata e mese) e **Calendario** (settimana e giorno).

## Causa delle segnalazioni del 10/11/2026 (v0.68.4)
"Turni non genera dalla pianificazione i turni", "in Presenze non riporta immediatamente il professionista assegnato alla sede",
"l'impegno assegnato in Sedi e ambulatori non viene riportato in calendario, turni, presenze". Verificato sul codice e riprodotto su un
database di collaudo (sede con un medico, un'infermiera di supporto, due addetti all'accettazione scelti col selettore):
1. **Solo le assegnazioni medico → ambulatorio**: `POST /personale/turni/genera`, `GET /personale/presenze/giorno` e il Calendario
   (`lib/network.js datedWeek`) leggevano dal piano soltanto `plan.assigns` (sessioni dei medici e sanitario di supporto). I turni del
   **desk di accettazione** (`plan.deskWeeks[].deskShifts`, calcolati dalle ore a contratto) e la copertura del **Punto prelievi** non
   diventavano mai turni, presenze o sessioni di calendario: nel collaudo 42 turni generati (solo medico e infermiera), zero per i due
   addetti all'accettazione, che "non comparivano". Il gruppo `accettazione` era escluso anche dal network (`buildNetwork`).
2. **Aggancio limitato ai "pianificabili"**: la generazione cercava la persona solo fra `professionisti_v.pianificabile`. Una persona
   nel personale di sede ma senza scheda Room e senza ruolo/disciplina/sede (es. ESTERNO) non era pianificabile e finiva tra i "non
   censiti come professionisti", con la richiesta di un passaggio manuale ("importale dalla pagina Professionisti"), che però creava la
   scheda solo per il gruppo sanitario.
3. Minori: il nome dell'ambulatorio nell'attività dei turni generati era sempre vuoto ("Ambulatorio " + nome cercato fra il personale);
   il selettore delle persone (PersonaPicker) teneva in memoria l'elenco per tutta la sessione, così chi era appena stato creato in
   Amministrazione > Persone non compariva senza ricaricare la pagina; il "Riepilogo mese" di Presenze chiedeva le presenze fino al
   giorno 31 di ogni mese, così nei mesi di 30 giorni (novembre compreso) e a febbraio rispondeva "Parametro non valido".

## Regole dalla v0.68.4
- **Impegni del piano** (`lib/impegni.js`, identico in `server/src/modules/room/lib` e `web/src/modules/room/lib`, verificato dal test):
  medico = sessione in ambulatorio e fascia; personale sanitario = supporto al medico e copertura delle fasce prelievi (al primo sanitario
  libero, nell'ordine del personale); accettazione = turni del desk; con la turnazione le settimane A e B si alternano (settimane ISO
  dispari = A, pari = B). Le righe "attività" (Punto prelievi, RM, RX, ...) non sono persone.
- **Aggancio** (`lib/personale.js agganciatore`): prima `person_id` della riga (scelto con il selettore), poi chiave del nome; la persona
  deve essere attiva e non esclusa dalla pianificazione. Essere nel personale di una sede è già l'aggancio con l'attività di sede.
- **Scheda Room automatica** (`assicuraSchedeRoom`): al salvataggio della sede (`PUT /strutture/:id`) e alla generazione dei turni, chi è
  agganciato e non ha la scheda la riceve (tipo dal gruppo: medico → medico; sanitario e accettazione → sanitario; profilo della riga o
  "Accettazione"/"Medico"; la sede tra le sedi abilitate). Chi ha già la scheda non si tocca; gli esclusi restano esclusi. La migrazione
  room `014_schede_dal_personale_di_sede.sql` fa lo stesso, una volta, per le righe già salvate con `person_id` (idempotente).
- **Messaggi**: le persone della sede non agganciabili (senza persona dell'anagrafica, non attive, escluse) si elencano con il motivo nella
  scheda della sede (apertura e salvataggio), nell'esito di "Genera dalla pianificazione", nella giornata e nel mese di Presenze, con il
  link alla sede e alla Diagnostica anagrafica (D52).

## Turni · Genera dalla pianificazione
`POST /api/room/personale/turni/genera` { `mese` 'AAAA-MM' **oppure** `settimana` (una data qualunque della settimana, si parte dal
lunedì), `sede_id` (facoltativo), `tipo` tutti | medici | sanitari | accettazione, `sovrascrivi` }. Salta giorni chiusi e chiusure del
Calendario, non duplica turni già presenti nella stessa fascia, accorpa le fasce contigue della stessa persona (attività elencate,
ambulatorio della parte più lunga). Risposta: `created`, `skipped`, `schede_create`, `perSede`, `nonAgganciati` [{ sede, nome, gruppo,
motivo, link, diagnostica }], `senzaImpegni` (nel personale ma senza fasce nel piano, con il motivo), `sediSenzaPiano`, `nonCensiti`
(compatibilità). I turni del desk hanno profilo "Accettazione" (stile ambra nella griglia); il Cockpit non li conta tra i "turni senza
ambulatorio".

## Presenze
- `GET /personale/presenze/giorno?sede_id&data`: turni, presenze registrate, `pianificati` (impegni del piano del giorno, tutti i gruppi,
  con `prof_id` se agganciati, altrimenti `motivo`), `nonAgganciati`, `pianoErrore` (sede chiusa, piano non calcolabile). La pagina
  precompila la giornata da turni e piano e mostra gli avvisi.
- `GET /personale/presenze/mese?sede_id&mese` (nuovo): persone assegnate alla sede con ore/settimana nel piano, turni e ore a turno,
  presenze e assenze del mese (più chi ha turni o presenze nella sede senza esserne nel personale), `nonAgganciati`. Riquadro "Persone
  assegnate alla sede" nel Riepilogo mese.

## Calendario
`buildNetwork` comprende il gruppo accettazione e, nelle sessioni della persona, desk e prelievi (settimana A); `datedWeek` aggiunge alle
sessioni d'ambulatorio quelle del desk (riga "Accettazione") e dei prelievi, con assenze, sostituzioni e chiusure come per i medici. Il
filtro per persona elenca anche gli addetti all'accettazione.

## Test e verifiche
- `server/test/v0684-stime-room.test.mjs`: impegni puri (medico, supporto, prelievi, desk, turnazione A/B), identità dei due `impegni.js`,
  Calendario; con la Suite su un database temporaneo: persona scelta col selettore (anche un ESTERNO senza ruolo) → scheda automatica →
  turni della settimana e del mese (anche solo accettazione) → presenze del giorno e del mese → conferma → Calendario; righe non
  agganciabili con motivo e D52.
- Schermate (collaudo con dati fittizi): `docs/screens/room-turni-da-pianificazione.png`, `room-turni-genera-esito.png`,
  `room-presenze-giornata.png`, `room-presenze-mese.png`, `room-calendario.png`.
- In produzione dopo il rilascio: rapporto della migrazione (schede create)
  `SELECT person_id, tipo, profilo FROM room.person_ext WHERE dati->>'origine' LIKE 'personale di sede%';`; poi Turni > Genera dalla
  pianificazione del mese e leggere l'esito (persone non agganciabili da sistemare dalla sede o da D52).

## Personale di sede da Gestione del Personale (v0.99.20)

Richiesta del CEO del 29/11/2026: il personale di sede non si inserisce più in Room. Codice: `server/src/modules/room/lib/personaleHr.js`.

- **Chi è nella sede**: persone attive con sede di appartenenza uguale alla sede, oppure con la sede fra le "Altre sedi in cui opera" (`contracts.person_ext.work_site_ids`), oppure con la sede come sede di lavoro del contratto.
- **Sezione**: dipendente con categoria Accettazione → Personale di accettazione; dipendente con categoria Personale sanitario e libero professionista → dalla professione: infermieri (anche pediatrici), ostetriche, TSRM, fisioterapisti e TSLB → Personale sanitario, ogni altra → Attività Specialistica (v0.99.44, CEO 01/12/2026; fino alla v0.99.43 erano Personale sanitario tutte le professioni delle aree L/SNT e la sezione si chiamava 'Personale Medico, Attività Specialistica'). Un dipendente senza categoria non entra in Room.
- **Cosa resta a Room**: orari e disponibilità, ambulatorio, attrezzature, durata della prestazione, supporto, specialità usate per abbinare gli ambulatori (proposte da HR solo se vuote). Il rapporto di lavoro già scritto in Room resta; se diverso da HR compare un avviso.
- **Quando si allinea**: all'apertura della sede, a ogni salvataggio (il server riallinea il documento ricevuto) e ogni ora.
- **Chi non risulta più in HR** resta nell'elenco con l'avviso "non risulta in Gestione del Personale" e si elimina a mano: non si toglie da solo perché ha turni e pianificazioni.
- **Primo avvio** (una volta, registro `ROOM_PERSONALE_IN_HR`): sede, categoria e professione di chi era nel personale delle sedi passano in Gestione del Personale, solo dove HR è vuota.

In Gestione del Personale la scheda persona ha: "Altre sedi in cui opera", "Categoria per Room Planning" (dipendenti; con Personale sanitario le tendine Professione e Specializzazione dell'incarico LP) e "Compila da rubrica (Outlook, Gmail)". Le rubriche sono aperte anche ai profili ADMIN, HR e LP del modulo.

### v0.99.21

- Scheda Anagrafica della sede: denominazione, indirizzo, contatti, site manager ed email sono testo, non campi. Gli orari non si modificano mai da Room: vengono da Amministrazione > Sedi; se lì mancano, Room mostra quelli provvisori con l'avviso di inserirli in Amministrazione.
- Persona: nome, email e rapporto di lavoro arrivano sempre da Gestione del Personale. Con il contratto di lavoro registrato in HR arrivano anche ore settimanali, giorni settimanali e massimo di ore al giorno (`employments.max_daily_hours`, nuovo); senza contratto restano di Room.
- Una volta sola (registro `ROOM_ORARI_IN_HR`): email e orario scritti in Room passano in HR dove mancano; con un contratto già presente ore e giorni di HR non si toccano e le differenze finiscono nel rapporto.
- Ogni salvataggio in Gestione del Personale riallinea subito tutte le sedi di Room.
- Finestra della persona più larga, su più colonne.

### v0.99.24

- Specialità del professionista: è quella di Gestione del Personale, in sola lettura. "Altro" apre le integrazioni proprie di Room (`disciplineExtra`), che si sommano alla specialità per l'abbinamento agli ambulatori. Al primo allineamento ciò che era stato scelto in Room e non coincide con HR diventa integrazione.
- I nomi delle specialità di Room e di HR si riconoscono fra loro (`discKey` in `lib/engine.js`: Oculistica = Oftalmologia, Radiologia = Radiodiagnostica, Cardiologia = Malattie dell'apparato cardiovascolare...), così gli ambulatori già configurati continuano ad abbinarsi.
- Chi è sospeso in Gestione del Personale resta nell'elenco con l'avviso "sospeso fino al" e non entra nella pianificazione.

## Dati fiscali dei rendiconti (v0.99.45)

Regime, cassa previdenziale, IVA e ritenuta d'acconto si impostano sull'incarico LP in Gestione del Personale (scheda della risorsa → Modifica incarico → Dati fiscali). I rendiconti di Room li leggono da lì (`contracts/lib/fiscaleLp.js`); la scheda Compenso di Room resta per tariffa, fisso, eccezioni di sede e, come ripiego, per chi non ha un incarico LP o ha il contratto senza dati fiscali.

- La cassa non è una ritenuta: si somma al compenso e forma l'imponibile IVA.
- Cassa professionale (ENPAPI, ENPAB, ENPAP, altra): ritenuta d'acconto sul solo compenso. Rivalsa INPS gestione separata: ritenuta su compenso + rivalsa. ENPAM: nessun contributo in fattura.
- Salvando il contratto, i rendiconti aperti (bozza, da approvare, respinto) della persona si ricalcolano; approvati e inviati restano come sono.
