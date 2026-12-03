# Organismo di Vigilanza (widget `odv`, area Direzione) · v0.99.49

Richiesta del CEO, 03/12/2026: gestione di tutto l'ODV ex D.Lgs. 231/2001.

## Avvio

1. Amministrazione > Attivazione moduli > Organismo di Vigilanza > avvia (parte vuoto, con i tre membri: Enrico Scopesi, Tommaso Pratovecchi, Iacopo Cupelli membro interno).
2. Membri: completare email, carica (un solo Presidente), nomina e scadenza, profilo, CV. Con "Crea l'accesso" il membro esterno riceve persona in anagrafica, utente e profilo Membro; a chi ha già un utente si assegna il profilo.
3. Documenti: caricare Modello 231, Codice etico, Regolamento dell'ODV (il cruscotto segnala quelli mancanti).
4. La casella `odv@toscanadiagnostica.it` deve essere una casella da cui la Suite può inviare (Mail.Send applicativo), come le altre caselle di invio. Variabile `ODV_MAILBOX` per cambiarla.

## Profili e riservatezza (decisione del CEO: "Membri + CEO in lettura")

| Contenuto | Membri ODV | Titolare (CEO) | Altri amministratori |
|---|---|---|---|
| Membri, documenti, calendario, convocati e invitati, flussi, rilievi | sì | sì | sì |
| Presenze, audizioni, documenti di identità, verbali in bozza o in approvazione | sì | no | no |
| Verbali approvati | sì | sola lettura | no |
| Piano di vigilanza, registro attività | sì | no | no |

Chi ha l'email di un membro attivo è membro. Owner e Admin della Suite entrano come Direzione. L'accesso al database resta, come per ogni dato della Suite, a chi amministra il server.

## Sezioni

- **Cruscotto**: composizione, documenti in vigore, prossime riunioni, verbali, rilievi, ultimo report, verbali da approvare.
- **Membri**: profilo, qualifica, nomina e scadenza, CV, accesso.
- **Modello 231 e documenti**: revisione in vigore e archivio delle precedenti; atti di nomina e altri documenti.
- **Calendario delle riunioni**: clic sul giorno = nuova riunione; clic sulla riunione = dati e ordine del giorno, convocati e invitati, presenze e audizioni, convocazione. Numerazione per anno.
  - Presenze: i membri si cliccano (presente, da remoto, assente). Audizioni: personale interno dall'elenco dell'anagrafica; esterni con cognome, nome e documento di identità (obbligatorio se presenti).
  - Convocazione: documento DOCX/PDF e email da odv@ a membri e invitati con indirizzo.
- **Verbali**: il verbale nasce precompilato (intestazione, presenti e assenti, audizioni, ordine del giorno, chiusura); si scrivono discussione e determinazioni di ogni punto. "Chiudi e firma": firma del redattore con giorno e ora, email da odv@ agli altri membri. Ogni membro approva (giorno e ora) o chiede una modifica (il verbale torna in bozza, le firme si azzerano). Archivio con PDF e Word.
- **Flussi informativi e report**: report mensile DOCX/PDF, comunicazioni della Direzione all'ODV, archivio. Invio ai membri da odv@.
- **Piano di vigilanza**: verifiche per area a rischio, incaricato, scadenza, esito.
- **Rilievi e azioni**: rilievi dell'ODV alle funzioni, azione richiesta, scadenza; la Direzione scrive il riscontro, chiude l'ODV.
- **Segnalazioni**: rimando al canale esterno già attivo (`ODV_SEGNALAZIONI_URL`, predefinito https://toscanadiagnostica.wbisweb.it/#/). Nessuna segnalazione passa dalla Suite.
- **Registro attività**: ogni operazione con utente, giorno e ora.

## Report mensile

Job `odv:report-mensile` (ogni ora): dal giorno `ODV_REPORT_GIORNO` (3) dopo le `ODV_REPORT_ORA` (8, ora di Roma) genera e invia il report del mese precedente, una volta sola. A richiesta dalla pagina, per qualsiasi mese.

Sezioni e fonti: ricavi B2C per struttura (Retail) e fatturato B2B per linea (Recupero crediti); pagamenti eseguiti e richieste aperte (Finance); incassi per struttura (Cash); crediti aperti, scaduti, incassi, solleciti, area legale (Recupero crediti); audit; circolari pubblicate; stato del SGI (REG006); integrazione delle target; operazioni straordinarie (testo della Direzione, inserito nella pagina prima di generare); contratti B2B firmati (Business); saturazione degli ambulatori per struttura (Room); ordini ed evasione; valore di magazzino per magazzino con riserve; non conformità per tipologia; ingressi e uscite del personale.

Una sezione il cui modulo non è attivo, o la cui lettura fallisce, compare nel report con "Dato non disponibile" e il motivo. Limiti: "costi" sono i pagamenti eseguiti in Finance, non il conto economico; il valore di magazzino è quello alla data di generazione, non a fine mese.

## Impaginazione dei documenti

Convocazione, verbale e report mensile escono sulla carta intestata di Toscana Diagnostica (luglio 2026): `server/src/modules/business/templates/carta_intestata_2026-07.docx`, la stessa del Business Hub. Logo e contatti in testa, dati societari e numero di pagina al piede, font Arial e colori della carta (`odv/lib/docx.js`, v0.99.50). Nessun documento della Suite deve disegnare una propria intestazione.

## Test

`server/test/odv.test.mjs` (12 prove): profili, accesso del membro esterno, documenti e revisioni, riunione con invitati e convocazione, presenze e riservatezza, verbale con firma e approvazioni, richiesta di modifica, report con note e invio, piano e rilievi, lettura di tutte le sezioni del report sugli schemi veri.
