# Cash Management: tabulato "Riepilogo di analitico fatturazione per data" (v0.99.67)

Richiesta del CEO, 10/12/2026: alcune strutture allegano al rendiconto questo tabulato al posto della stampa cassa di GIPO. La logica è nella colonna "Pag.": 1 contante, 2 POS/carte, 4 bonifico.

## Lettura

Il tabulato si carica nello stesso punto del rendiconto ("Chiusura cassa del gestionale"). Una riga per documento:

`Data, P. Num., T., Cod., Rag.Sociale, Pag., Caus., Trasp., Imb., S.Banc., S.Gener., Bol/Eff., Bol.Es+Ef, Impon., Imposta, Tot.Doc., ...`

- Contanti, POS e bonifici da gestionale = somma di Tot.Doc. per codice Pag. (1, 2, 4).
- Totale giornata = somma di Tot.Doc.
- Bolli della giornata = somma della colonna Bol/Eff. (v0.99.66: esclusi dalla base delle royalty di sede).
- Giorno = periodo "Dalla data ... alla data ...", non la data di stampa.

## Controlli

I valori si compilano da soli solo se tutto torna. Altrimenti restano da confermare a mano, con l'avviso:

- numero dei documenti e totale diversi dalla riga finale "N. Documenti";
- documenti con un codice Pag. diverso da 1, 2, 4 (finiscono in "altre modalità");
- tabulato di più giorni, o di un giorno diverso da quello del rendiconto.

## File

- `server/src/modules/cash/lib/gestionale.js` (`parseAnalitico`, `PAG_ANALITICO`), `routes/reports.js`.
- `web/src/modules/cash/pages/ReportEdit.jsx`.
- Prove in `server/test/cash-royalty-bolli.test.mjs`.
