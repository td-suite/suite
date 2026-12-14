# v0.99.79 · Ordini e Magazzino: pulizia dell'interfaccia (14/12/2026)

Segnalazione del CEO sulla pagina Ordine del laboratorio ("guarda qui come è appiccicato"). Controllo fatto su tutte le 57 viste del
widget (pagine e schede interne) con uno script che misura margini, testo attaccato ai bordi, schede a contatto, tabelle tagliate,
schede su più righe e residui della vecchia numerazione delle fasi, a 1465 e a 1280 pixel.

Trovato e corretto:
- Ordine del laboratorio: la pagina non aveva i margini di pagina e il riquadro "Nessun ordine" non aveva spazio interno.
- Residui del vecchio processo a fasi numerate: riquadri scuri "5 · Carico nel magazzino interno · Passo successivo: Fase 6" in dieci
  pagine, pulsanti "Fase 3: magazzino", "Fase 4: registra consegna", "Fase 5: carica", indicatori "Fase 2 · da verificare", descrizioni
  degli stati. Ora nessun numero di fase: i nomi sono quelli del menu e dei cinque stati (Richiesto, Approvato, Ordinato, Ricevuto, Chiuso).
- Titoli delle pagine uguali alla scheda: Da approvare, Da evadere, In consegna, Tutti gli ordini, Carico in sede, Scarico, Andamento.
- Schede dei gruppi su una riga sola (erano su due in Fabbisogni e ordini e in Anagrafiche): etichette brevi.
- Magazzino Esterno, Articoli ordinabili: la tabella aveva 19 colonne e usciva dal margine destro; ora ne ha 10 e sta nella pagina.
- Due schede una sotto l'altra senza spazio (Carico in sede); regola generale per tutte le pagine.
- Nota tecnica sulle API in fondo a Da evadere sostituita da una frase per chi lavora.

Lo script è `prove/audit-layout.mjs` (fuori dal pacchetto): va rieseguito a ogni modifica delle pagine del widget.
