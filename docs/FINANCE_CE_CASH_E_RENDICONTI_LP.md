# Conto economico di sede: ricavi dagli incassi di Cash e costo dei liberi professionisti dai rendiconti di Room (v0.99.74, 13/12/2026)

Richiesta del CEO, sul conto economico di Quarrata di novembre 2026: "In assenza di flusso ricavi diretto, prendi quello di cassa.
Perché il costo approvato del libero professionista (Di Pietro Matteo) non viene riportato nel conto economico di sede?"

## Cosa si vedeva (letto in produzione)

Quarrata, novembre 2026: ricavi 0 (nessuna vendita di Retail per la sede), incassi Cash 13.416,75 euro in 25 rendiconti (riga di
controllo, non sommata), liberi professionisti 0 con una riga "Di Pietro Matteo · compenso da indicare". In Room il rendiconto di
novembre di Di Pietro era INVIATO: 76 ore, compenso 1.900, cassa 76, totale 1.976 euro.

Causa: il conto leggeva i liberi professionisti solo dal tariffario dell'incarico (Gestione del personale) e quantificava soltanto i
compensi fissi mensili. Un compenso orario restava "da indicare" e i rendiconti di Room non erano una fonte del conto.

## Cosa cambia

Ricavi. La sede che in un mese non ha un flusso di ricavi diretto (nessuna vendita di Retail; per il Laboratorio nessuna produzione
Service) prende come ricavo gli incassi dei rendiconti di cassa chiusi: contanti da versare + POS + bonifici, al netto dei bolli
quando sono indicati nel rendiconto. Riga nuova "Ricavi dagli incassi di Cash", sommata ai ricavi e usata per ripartire i costi
centrali. La regola vale mese per mese: nel conto dell'anno una sede può avere mesi da Retail e mesi da Cash. La riga di controllo
"Incassi Cash" resta.

Liberi professionisti. Il rendiconto di Room APPROVATO o INVIATO è il costo del mese: compenso più cassa previdenziale (più l'IVA se
l'impostazione la tratta come costo). La ritenuta d'acconto non riduce il costo. Va sulle sedi in cui il compenso è maturato, in
proporzione; un compenso fisso senza presenze va sulla sede della persona. Per quella persona e quel mese sostituisce la stima dal
tariffario, compresa la riga "da indicare". I rendiconti in bozza, da approvare o respinti non contano.

## Limiti dichiarati

- Gli incassi non sono produzione: comprendono ciò che il paziente ha pagato nel mese, non ciò che è stato erogato.
- I bolli si tolgono solo dove il rendiconto di cassa li riporta; la descrizione della riga dice su quanti rendiconti non sono noti.
- Un libero professionista senza rendiconto approvato nel mese resta com'era (fisso dal tariffario o "da indicare").

File: `finance/lib/contoEconomico.js` (riga `ricavi_cash`, `costoRendiconto`), `finance/lib/controlloData.js`, `finance/lib/controlloExport.js`,
`web/.../finance/pages/ContoEconomico.jsx`, test `finance-ce-cash-lp.test.mjs`.
