---
capitolo: 15
titolo: Ordini e Magazzino
intro: Gestisce il materiale della rete e dei clienti in un solo ciclo: fabbisogno, approvazione, ordine, entrata merci, giacenza, inventario. Un registro unico tiene tutti i movimenti di Magazzino Esterno, Magazzino TD, Magazzino Laboratorio e sedi.
---

=== sezione
ordine: 1
slug: orders-serve
titolo: Ordini e Magazzino: a cosa serve
percorso_gipo: /orders
parole_chiave: ordini e magazzino, operations, a cosa serve, cos'è
sintesi: Gestisce il materiale della rete e dei clienti in un solo ciclo: fabbisogno, approvazione, ordine, entrata merci, giacenza, inventario. Un registro unico tiene tutti i movimenti di Magazzino Esterno, Magazzino TD, Magazzino Laboratorio e sedi.
fonte: MANUALE_TD
livello: OPERATIVO
stato: VALIDATA
validazione: Manuale d'uso della Suite TD, TD-SGI-MAN009_00 rev. 01
===
Gestisce il materiale della rete e dei clienti in un solo ciclo: fabbisogno, approvazione, ordine, entrata merci, giacenza, inventario. Un registro unico tiene tutti i movimenti di Magazzino Esterno (la merce custodita dall'operatore logistico Silva), Magazzino TD, Magazzino Laboratorio e sedi. La Suite propone da sola cosa riordinare quando una giacenza scende sotto la scorta minima.

### Da ricordare
Il menu dell'Area Operations segue l'ordine del processo: Da fare, Fabbisogni e ordini, Entrate merci, Giacenze, Inventari, Analisi, Anagrafiche e registri. Le pagine di ogni voce sono le schede in testa alla pagina.

=== sezione
ordine: 2
slug: orders-accesso
titolo: Ordini e Magazzino: a chi è destinato e come si apre
parole_chiave: ordini e magazzino, operations, accesso, aprire, dove si trova, destinatari, chi lo usa
sintesi: Chi usa Ordini e Magazzino e da dove si apre.
fonte: MANUALE_TD
livello: OPERATIVO
stato: VALIDATA
validazione: Manuale d'uso della Suite TD, TD-SGI-MAN009_00 rev. 01
===
### A chi è destinato
Area Operations, laboratorio, sedi; clienti Service per i propri ordini.

### Come si apre
Dalla Home, area Operations, tessera Ordini e Magazzino. Dal Portale Service la voce Ordine del materiale apre lo stesso widget.

=== sezione
ordine: 3
slug: orders-profili
titolo: Ordini e Magazzino: profili
parole_chiave: ordini e magazzino, operations, profili, permessi, ruoli, super amministratore, area operations, laboratorio e sede, cliente
sintesi: I profili di Ordini e Magazzino e che cosa può fare ciascuno.
fonte: MANUALE_TD
livello: OPERATIVO
stato: VALIDATA
validazione: Manuale d'uso della Suite TD, TD-SGI-MAN009_00 rev. 01
===
Il profilo stabilisce che cosa ciascuno vede e può fare nel widget. Lo assegna l'Amministrazione della Suite.

- **Super amministratore**: Tutta la filiera, impostazioni, annullamento e riapertura di una giacenza.
- **Area Operations**: Tutto il ciclo: proposte di riordino, approvazione, ordini e ordini d'acquisto, indagini di mercato, entrate merci, bolle e fatture dei fornitori, giacenze, inventari, fornitori e listini.
- **Laboratorio e Sede**: Ordini della propria struttura, carico, scarico e giacenza mensile.
- **Cliente**: Nuovo ordine dal catalogo, I miei ordini, difformità. Il cliente Service non tiene giacenza: ordina le quantità che gli servono e l'ordine si chiude alla consegna.

=== sezione
ordine: 4
slug: orders-uso
titolo: Ordini e Magazzino: come si usa
parole_chiave: ordini e magazzino, operations, come si fa, uso, da fare, fabbisogni, riordino, ordini d'acquisto, entrate merci, bolle di consegna, fatture dei fornitori, riscontro, giacenze, registro dei movimenti, inventari, fornitori, listino, budget, indagini di mercato, amazon business, consumo teorico, iva
sintesi: Le operazioni principali di Ordini e Magazzino.
fonte: MANUALE_TD
livello: OPERATIVO
stato: VALIDATA
validazione: Manuale d'uso della Suite TD, TD-SGI-MAN009_00 rev. 01
===
**Da fare.** La pagina di apertura dell'Area Operations: cosa approvare, evadere, ricevere, riordinare, cosa scade e quali controlli sono aperti, con lo stato dei collegamenti con Silva e con Amazon Business.

**Fabbisogni e ordini.** Le proposte di riordino nascono dove la giacenza, contando ciò che è già in arrivo, è sotto la scorta minima; la quantità riporta alla massima. Da una proposta nasce un ordine della struttura oppure un ordine d'acquisto al fornitore. L'approvazione è sempre di una persona dell'Area Operations. Gli ordini approvati partono verso il Magazzino Esterno (Silva), il Magazzino TD o Amazon Business secondo l'articolo. Gli ordini d'acquisto si inviano al fornitore per email, con il PDF, da ordini@toscanadiagnostica.it.

**Entrate merci.** La struttura registra le quantità ricevute; per un ordine d'acquisto si indicano confezioni, lotto e scadenza e il magazzino si carica. Difformità raccoglie le differenze tra ordinato e ricevuto.

**Uscite dal Magazzino TD e DDT.** Un articolo interno si carica con lotto e scadenza, anche alla creazione. Quando la merce di un ordine esce dal Magazzino TD la giacenza scala, partendo dal lotto che scade prima, e la Suite emette il documento di trasporto: numero progressivo dell'anno, mittente, destinatario, luogo di ritiro, luogo di consegna, causale, colli, articoli con lotto e scadenza. Il DDT è trasmesso al vettore per email con il PDF in allegato; la scheda DDT emessi li conserva e permette di ristamparli e di trasmetterli di nuovo.

**Bolle di consegna.** Le bolle arrivano, in scansione o in fotografia, alla casella bolle@toscanadiagnostica.it, anche quelle che Silva scansiona per la merce che custodisce. La Suite le legge, le archivia e le confronta riga per riga con l'ordine d'acquisto e con la giacenza; la conferma registra l'entrata sull'ordine. Una bolla senza ordine d'acquisto resta in evidenza.

**Fatture dei fornitori.** Si registrano e si riscontrano con ordine d'acquisto ed entrata merci: se prezzo e quantità coincidono si approvano al pagamento, altrimenti l'approvazione richiede una motivazione scritta. La scadenza compare nello Scadenziario.

**Giacenze.** Tutte le ubicazioni in un quadro, con scorta minima, scadenze e valore. Il registro dei movimenti riporta ogni entrata, trasferimento, consumo e rettifica; la quadratura controlla che coincida con le giacenze.

**Inventari.** Entro la data fissata ogni struttura dichiara la giacenza del mese, anche con più lotti e scadenze per lo stesso articolo. Valore e chiusure tiene il valore di magazzino per il bilancio.

**Indagini di mercato.** Per un articolo o per un insieme di articoli si confronta il prezzo attuale con ciò che offrono Amazon Business, Google e i fornitori, attuali e nuovi, invitati per email con un collegamento personale alla pagina di offerta. L'offerta scelta diventa il listino del fornitore preferito e il prezzo dell'articolo.

**Amazon Business.** Spese minute e cancelleria: l'ordine approvato si fa sul sito di Amazon Business dai collegamenti ai prodotti e si registra il numero d'ordine; la sede conferma l'arrivo e la giacenza si carica. Con le API di Amazon abilitate l'invio è automatico. Ogni struttura può avere un budget mensile.

**Analisi e anagrafiche.** Consumi per articolo e per sede, con il consumo teorico calcolato dagli esami eseguiti e il confronto con il consumo effettivo e con la giacenza inserita nell'inventario; andamento, produzione. In Anagrafiche: fornitori con il listino, budget delle spese minute, strutture, correlazioni tra esami e materiali.

I prezzi sono IVA esclusa; l'IVA, che per Toscana Diagnostica non è detraibile, è mostrata a parte come costo.

Per una sede il lavoro è in tre gesti: è arrivato (carico), ho usato (scarico), inventario del mese.

### Da ricordare
La bolla di consegna di ogni fornitore va inviata a bolle@toscanadiagnostica.it: senza la bolla l'entrata non è riscontrata con l'ordine d'acquisto.
