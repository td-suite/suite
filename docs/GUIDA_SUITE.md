# Guida alla Suite (modulo `suiteguida`) e link "Guida al widget"

Dalla v0.89.0.

- Widget **Guida alla Suite**, area Direzione, aperto a tutti i profili (esterni compresi). Contiene il Manuale d'Uso della Suite TD
  (TD-SGI-MAN009_00) diviso in capitoli e risponde alle domande sul funzionamento della Suite usando solo quel testo.
- In ogni widget, nel menu laterale sopra "Torna alla Home", il link **Guida al widget** apre `/suiteguida/widget/<chiave>`:
  capitoli del widget, campo per fare una domanda, pulsante per scaricare l'estratto PDF (TD-SGI-MAN009_NN).
- Contenuti: `server/src/modules/suiteguida/content/*.md`, una sezione per "a cosa serve", "accesso", "profili", "uso".
  Mappa widget → capitolo ed estratto in `widget.json`. PDF in `assets/` (`manuale.pdf`, `widget-<chiave>.pdf`).
- Aggiornamento: a ogni revisione del MAN009 si rigenerano contenuti e PDF dal sorgente della guida e si sostituiscono i file
  di `content/` e `assets/`. Il test `server/test/suiteguida.test.mjs` fallisce se un widget del catalogo non ha il suo capitolo.
- Le risposte usano il servizio AI già configurato per la Guida GIPO (stessa chiave, nessuna nuova variabile d'ambiente).

v0.89.1: la pagina Guida al widget ha il formato di Chiedi (campo unico per cercare o chiedere, riferito al widget, e PDF del widget da scaricare).
Corretto ModuleFrame: modulo e stato restano legati alla chiave caricata, altrimenti passando da un widget all'altro il widget di
partenza riportava alla propria pagina iniziale e il link non funzionava da nessun widget.

v0.99.51: capitolo 32, Organismo di Vigilanza (`content/32-odv.md`, `widget.json`, `assets/widget-odv.pdf` su carta intestata); nel capitolo 1 i componenti dell'ODV tra i destinatari della Suite. Il `manuale.pdf` distribuito resta quello del MAN009 in vigore: il capitolo entra nel PDF completo generato dalla Guida (`/api/suiteguida/guida.pdf`) e va recepito nella prossima revisione del Manuale.

v0.99.52: `assets/manuale.pdf` è il MAN009_00 seguito dall'Aggiornamento n. 1 del 03/12/2026 (capitoli 29 Recupero Crediti, 30 Public Affairs, 31 Comunicazione, 32 Organismo di Vigilanza, su carta intestata). Si rigenera con lo script descritto in docs/CARTA_INTESTATA_PDF.md. La revisione formale TD-SGI-MAN009_01 nel SGI resta un atto di emissione a parte.
