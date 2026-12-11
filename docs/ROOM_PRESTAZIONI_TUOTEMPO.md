# Room Planning: prestazioni dei professionisti da TuoTempo (v0.99.70)

Richiesta del CEO, 11/12/2026: "Da TuoTempo vorrei prendere l'associazione medico-prestazione già contenuta nelle API e abbinarle al personale di ogni sede in Room, sezione Attività Specialistica. In questo [modo] avremo agende allocate in spazi correlate a prestazioni. Sviluppa l'oggetto e collega tutti gli esistenti."

## Lettura da TuoTempo (Retail > TuoTempo, "Allinea" e job notturno)

- Per ogni risorsa attiva che non è una macchina: `GET activities?resourceid=<id>` (solo identificativi). Una chiamata per risorsa, nel rispetto del limite di 600 chiamate al minuto.
- Le coppie (risorsa, attività) vanno in `retail.tuotempo_risorsa_attivita`, sostituite a ogni allineamento riuscito.
- Controllo: se ogni risorsa restituisce l'intero catalogo, il parametro `resourceid` non è applicato dall'istanza. In quel caso non si salva nulla, restano i dati dell'ultimo allineamento riuscito e l'allineamento lo scrive tra gli avvisi.
- IPOTESI DA VERIFICARE SUL VERO: che l'istanza TuoTempo applichi il filtro `resourceid` sulle attività. Non è stato possibile provarlo fuori dalla produzione.

## Collegamento al personale di Room

Catena: riga del personale di sede (person_id) → persona dell'anagrafica → risorsa TuoTempo → attività.

- Risorsa abbinata e confermata in Retail > TuoTempo > Risorse: collegata.
- Risorsa solo proposta (stessa email o stesso nome): collegata comunque, con l'etichetta "abbinamento da confermare". La conferma resta in Retail > TuoTempo > Risorse e non viene fatta in automatico, perché scrive nell'anagrafica unica.
- Nessuna risorsa: "non abbinato a TuoTempo".
- Se la sede è abbinata a un'area TuoTempo, l'elenco mostra le prestazioni del professionista prenotabili in quell'area; se nessuna lo è, l'elenco completo.

## Dove si vede

- Room > Sedi e ambulatori > sede > Personale > Attività Specialistica: per ogni professionista il numero di prestazioni TuoTempo, con l'elenco per tipologia e durata.
- Room > sede > Pianificazione e controllo > Ambulatori e medici: riquadro "Spazi e prestazioni". Per ogni ambulatorio, i professionisti che la pianificazione ci mette in agenda, con i giorni, e le prestazioni che erogano.

Sola lettura: Room non scrive su TuoTempo e la pianificazione degli ambulatori non cambia.

## File

- `server/src/modules/retail/migrations/017_tuotempo_risorsa_attivita.sql`
- `server/src/modules/retail/lib/tuotempo.js` (`leggiAssociazioni`, `filtroRisorsaApplicato`, `prestazioniProfessionisti`)
- `server/src/modules/room/routes/strutture.js` (`GET /strutture/:id/prestazioni`)
- `web/src/modules/room/planner/planner.jsx` (`usePrestazioni`, `PrestazioniMedico`, `PrestazioniSpazi`, `ElencoPrestazioni`)
- Prova: `server/test/room-prestazioni-tuotempo.test.mjs`

## v0.99.71 · Agende scelte in Room, strumenti di diagnostica, estratto XLSX

Richiesta del CEO, 11/12/2026: estratto XLSX su Room > Sedi > Personale con agenda, specialista e prestazioni; "su Room troverai anche Risorse che in realtà sono Strumenti di Diagnostica (tipo RM 0.4T) che si abbinano ad altrettante agende e prestazioni su TuoTempo assegnate alla risorsa (nell'esempio Bioscienze RM Articolare). Nell'abbinamento deve poter essere possibile non solo la persona ma anche un abbinamento tra Risorsa TuoTempo e Attività Specialistica nel widget Room."

- **Abbinamento in Room.** Ogni riga di Attività Specialistica ha il pulsante "abbina agenda" (o "cambia agenda"): si scelgono una o più agende TuoTempo, professionisti o strumenti. La scelta è salvata nella riga (`ttRisorse`) con il salvataggio normale della sede. Senza scelta vale l'abbinamento della persona; con la scelta, vale la scelta.
- **Strumenti.** L'allineamento legge ora le prestazioni di tutte le risorse attive, anche quelle che TuoTempo segna come macchine. Una riga come "RM 0.4T", che non è una persona, si abbina all'agenda "Bioscienze RM Articolare" e ne prende le prestazioni, anche nel riquadro "Spazi e prestazioni".
- **Estratto XLSX.** Pulsante "Esporta agende e prestazioni (XLSX)" nell'intestazione di Attività Specialistica. Una riga per agenda e prestazione: sede, agenda TuoTempo, tipo di agenda, specialista o strumento, come è abbinato, tipologia, prestazione, codice, durata, prenotabile online, prenotabile nella sede. Chi non è abbinato compare con la dicitura "Non abbinato a TuoTempo".
- Punti di accesso: `POST /api/room/strutture/:id/prestazioni` (righe correnti del planner, sola lettura), `GET /api/room/strutture/:id/agende-tuotempo`.
