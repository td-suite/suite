# Carta intestata sui PDF della Suite (v0.99.52)

Tutti i PDF generati dal server portano la carta intestata di Toscana Diagnostica (logo e contatti in alto, ragione sociale e dati societari al piede).

- `server/src/lib/cartaPdf.js`: `cartaIntestata` (pagina piena), `cartaFascia` (intestazione bassa con titolo), `cartaSuOgniPagina(doc)`.
- `cartaSuOgniPagina` va chiamata subito dopo `new PDFDocument(...)`: a ogni pagina disegna la carta e riduce in proporzione l'area di disegno, così l'impaginazione esistente del documento finisce tra intestazione e piè senza essere riscritta. Il documento non deve più disegnare logo, contatti o piè societario propri.
- Usano `cartaSuOgniPagina`: esportazioni Business Hub, cedolini, Piano Ferie, Guida GIPO e Guida alla Suite (PDF completi), rapporto Non conformità, infografica sedi Retail, nota Rimborsi, documenti Shipments, Ticket, organigramma. Usano `cartaFascia`: Audit, Facility, controllo Finance, scadenzario. Usano `cartaIntestata`: Cash, Ordini, Room, ODV.
- Escluse: le etichette adesive.
- Un PDF nuovo parte sempre da una di queste funzioni: mai una testata propria.

Manuale MAN009 distribuito (`suiteguida/assets/manuale.pdf`): MAN009_00 più l'Aggiornamento con i capitoli non ancora presenti, composto dai file `suiteguida/content/NN-*.md` con `odv/lib/docx.js` (`componiDocx`, `inPdf`) e unito con `qpdf --empty --pages vecchio.pdf aggiornamento.pdf -- manuale.pdf`.
