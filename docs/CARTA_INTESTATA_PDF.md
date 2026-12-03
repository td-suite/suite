# Carta intestata sui PDF della Suite (v0.99.52)

Tutti i PDF generati dal server portano la carta intestata di Toscana Diagnostica (logo e contatti in alto, ragione sociale e dati societari al piede).

- `server/src/lib/cartaPdf.js`: `cartaIntestata` (pagina piena), `cartaFascia` (intestazione bassa con titolo), `cartaSuOgniPagina(doc)`.
- `cartaSuOgniPagina` va chiamata subito dopo `new PDFDocument(...)`: a ogni pagina disegna la carta e riduce in proporzione l'area di disegno, così l'impaginazione esistente del documento finisce tra intestazione e piè senza essere riscritta. Il documento non deve più disegnare logo, contatti o piè societario propri.
- Usano `cartaSuOgniPagina`: esportazioni Business Hub, cedolini, Piano Ferie, Guida GIPO e Guida alla Suite (PDF completi), rapporto Non conformità, infografica sedi Retail, nota Rimborsi, documenti Shipments, Ticket, organigramma. Usano `cartaFascia`: Audit, Facility, controllo Finance, scadenzario. Usano `cartaIntestata`: Cash, Ordini, Room, ODV.
- Escluse: le etichette adesive.
- Un PDF nuovo parte sempre da una di queste funzioni: mai una testata propria.

Manuale MAN009 distribuito (`suiteguida/assets/manuale.pdf`): MAN009_00 più l'Aggiornamento con i capitoli non ancora presenti, composto dai file `suiteguida/content/NN-*.md` con `odv/lib/docx.js` (`componiDocx`, `inPdf`) e unito con `qpdf --empty --pages vecchio.pdf aggiornamento.pdf -- manuale.pdf`.

## v0.99.58: blocco del server sulle stampe lunghe (502 in produzione, 03/12/2026)
Con la carta nel documento lo stesso file di carattere è registrato due volte (CartaR/CartaB della carta, R/B del documento). pdfkit tiene in memoria solo il primo: per il secondo rilegge ed esamina il file a ogni `doc.font()`. Una stampa di 120 righe e 51 colonne del DB Opportunità passava da 0,9 a 15 secondi di calcolo bloccante; con la pipeline intera il server non rispondeva ai controlli di Render e veniva riavviato. Rimedio in `lib/cartaPdf.js` (`font()`): al primo uso della carta `doc.font` viene avvolto e ogni carattere registrato resta in memoria sotto il proprio nome. Prova in `test/carta-ogni-pdf.test.mjs` (10.000 cambi di carattere sotto 2,5 s; prima 6 s).
Resta vero che pdfkit lavora in modo bloccante: 1.500 righe per 51 colonne tengono fermo il server circa 6 secondi, come prima della carta.

## v0.99.59: dati per la fatturazione sul rendiconto mensile di Room (CEO, 03/12/2026)
Sul PDF "Rendiconto compensi" (professionisti e società), sotto il riepilogo per sede, il riquadro "Dati per la fatturazione" (ragione sociale, sede, P.IVA e C.F., REA, codice SDI M5UXCR1, mail, PEC, web) e, sotto i totali, il riquadro "Invio della fattura: scadenze". I due testi stanno nelle Impostazioni di Room (`rendiconto_fatturazione`, `rendiconto_scadenze`); il PDF li legge da `GET /api/room/portale/fatturazione`. Le scadenze nascono vuote: finché non si scrivono, il riquadro non si stampa. Gli stessi testi vanno in coda all'email di invio del rendiconto.
