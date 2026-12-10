# Cash Management: royalty di sede al netto dei bolli (v0.99.66)

Richiesta del CEO, 10/12/2026: "Nel rendiconto/royalties eliminare dal valore totale a cui si applica la percentuale i bolli (i 2 euro per accettazione!)".

## Regola

Base della percentuale = incassi della base scelta (totale, contanti e POS, solo contanti) meno i bolli del mese. La quota fissa non cambia.

## Da dove vengono i bolli

- Dal PDF della chiusura cassa del gestionale, riga "Totale bolli", al caricamento nel rendiconto.
- Dal campo "di cui bolli" del rendiconto, scritto a mano (solo in bozza).
- Per i rendiconti caricati prima di questa versione, il PDF già archiviato viene riletto una volta sola, la prima volta che si apre il riepilogo delle royalty del mese.

Un rendiconto senza il dato vale zero bolli e viene segnalato: etichetta "N senza bolli" nel riepilogo e nota sul report PDF provvisorio.

## Cosa non cambia

- I mesi già confermati restano congelati con i valori della conferma: per ricalcolarli si annulla la conferma e si conferma di nuovo.
- I bolli non sono distinti per modalità di pagamento: con base "solo contanti" o "contanti e POS" viene tolto comunque l'intero importo dei bolli della giornata.
- Le royalty a contratto per azienda (scaglioni) non sono toccate.

## File

- `server/src/modules/cash/migrations/021_bolli_fuori_dalle_royalty.sql`: `cash_reports.stamps_total`, `stamps_source`; `site_royalty_statements.stamps`.
- `server/src/modules/cash/lib/gestionale.js` (lettura), `lib/siteRoyalty.js` (calcolo), `routes/reports.js`, `routes/siteRoyalty.js` (riepilogo, conferma, PDF).
- `web/src/modules/cash/pages/ReportEdit.jsx`, `SiteRoyalty.jsx`, `PartnerRoyalties.jsx`.
- Prova: `server/test/cash-royalty-bolli.test.mjs`.
