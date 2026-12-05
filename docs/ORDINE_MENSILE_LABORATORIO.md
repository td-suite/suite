# Ordine mensile del laboratorio (v0.99.62, CEO 05/12/2026)

## Chi ordina da dove
- Ogni struttura, laboratorio compreso, ordina dal Magazzino Esterno (Silva) e dal Magazzino TD: gli articoli interni (`source = 'TD'`) sono nel catalogo delle strutture a cui sono visibili e l'ordine misto si divide da solo all'approvazione (v0.99.14).
- Il Magazzino Laboratorio (`source = 'LAB'`) è riservato al Laboratorio di Analisi: i suoi articoli non sono in catalogo e si riordinano solo con l'ordine mensile descritto qui.

## Flusso
1. **Giacenza del mese** (Ordini e Magazzino › Ordine mensile del laboratorio › Giacenza del mese; profilo Laboratorio o Area Operations). Si scrive la quantità contata solo dove è diversa da quella a sistema. Alla conferma le differenze diventano rettifiche del Magazzino Laboratorio legate all'ordine (`lab_stock_movements.lab_order_id`). Una sola giacenza per mese.
2. **Calcolo** (`lib/ordineLab.js`, `calcolaRiga`):
   - consumo del periodo = scarichi e rettifiche tra la conta precedente (o la situazione di partenza) e questa, mai negativo, riportato a 30 giorni (periodi sotto i 7 giorni non si proiettano); i carichi non sono consumo;
   - consumo medio = media con i due mesi precedenti, quando ci sono;
   - scorta obiettivo ("gold standard") = consumo medio × 1,5, arrotondata per eccesso (moltiplicatore in `lab_order_factor`);
   - da ordinare = scorta obiettivo − giacenza contata, mai negativo.
3. **Approvazione del COO** nella Suite: può correggere le quantità; approva chi è super amministratore o è in `lab_order_approvers` (email; deve avere accesso a Ordini e Magazzino). Dopo l'approvazione l'ordine non si modifica.
4. **Invio**: all'approvazione XLSX (foglio Ordine per fornitore e foglio Prospetto completo) e PDF su carta intestata partono agli indirizzi di `lab_order_recipients` (Procurement e Finance; predefiniti acquisti@ e amministrazione@). "Invia di nuovo" ripete l'invio.
5. Un ordine ancora da approvare si può annullare: le rettifiche della conta vengono tolte e il mese si può ricontare.

## Limiti
- Il primo mese ha un solo periodo di consumo: la scorta obiettivo diventa stabile dal terzo mese.
- Un articolo mai consumato non viene mai proposto: per introdurlo serve un carico o una quantità scritta a mano dal COO.
- L'arrivo della merce ordinata si registra come carico nel Magazzino Laboratorio: l'ordine mensile non segue le consegne dei fornitori.
- La conta del Magazzino Laboratorio è separata dalla giacenza mensile della struttura Laboratorio per gli articoli di Magazzino Esterno e Magazzino TD.

Tabelle: `lab_orders`, `lab_order_lines` (migrazione 029). API: `/api/orders/lab-ordine`. Prove: `server/test/orders-ordine-laboratorio.test.mjs`.

v0.99.63: chi approva è preimpostato sul COO, Valentina Zezza (migrazione 030, solo se il campo è vuoto). I super amministratori possono comunque approvare.
