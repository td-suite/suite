# Ordini v0.99.83 · Lotti alla creazione, DDT del Magazzino TD, clienti Service senza giacenza

Richiesta del CEO del 16/12/2026.

## 1. Lotto e scadenza sugli articoli nuovi del Magazzino TD
La finestra "Nuovo articolo interno" registra lotto e scadenza della giacenza iniziale (prima li accettava solo il carico successivo).
La scheda "Giacenze e articoli" mostra sotto ogni articolo i lotti in giacenza con scadenza e confezioni; evidenzia i lotti scaduti e
quelli che scadono entro 60 giorni. Il saldo di un lotto è la somma dei suoi movimenti.

## 2. DDT all'uscita dal Magazzino TD
- "Registra uscita" scala la giacenza per lotto, dal più vicino alla scadenza (un movimento USCITA per lotto), ed emette il DDT nella
  stessa transazione: tabella `ddt`, numero `TD 0001/AAAA` progressivo per anno.
- Contenuto: mittente (società), destinatario (Legal entity del cliente, oppure la società per le sedi proprie), luogo di ritiro (sede
  che ospita il Magazzino TD; se non è associata, il laboratorio), luogo di destinazione (punto di consegna dell'ordine), causale,
  vettore, colli, aspetto dei beni, righe con lotto e scadenza, riquadri per firme, data e ora di ritiro e di consegna.
- Causale proposta: "Trasferimento di materiale tra sedi (movimentazione interna)" per le sedi proprie, "Fornitura di materiale per
  service di laboratorio" per i clienti. Si corregge nella finestra dell'uscita.
- Trasmissione al vettore: email alla casella ordini del connettore Silva (Amministrazione › Connettori › Silva, "email ordini"),
  oggetto "Ritiro e consegna · DDT … · da … a …", PDF in allegato. L'API ordini v1 di Silva riguarda la merce del magazzino Silva e non
  ha una richiesta di ritiro: per questo l'invio è per email. Nome del vettore: impostazione `ddt_carrier_name` (predefinito "Silva").
- Se l'email non parte il DDT resta emesso; la scheda "DDT emessi" lo mostra come non trasmesso e lo rimanda.
- Alla consegna in una sede TD le confezioni da caricare portano lotto e scadenza del DDT.
- API: `GET /api/orders/td/ordini/:id/trasporto`, `GET /api/orders/td/ddt`, `GET /api/orders/td/ddt/:id/pdf`, `POST /api/orders/td/ddt/:id/vettore`.

## 3. Clienti Service senza giacenza
Il cliente ordina le quantità che gli servono. Alla consegna l'ordine è CHIUSO e le confezioni sono registrate come consumate
(entrata e consumo nello stesso momento nel registro unico, saldo zero). Tolte al cliente la voce "Materiale ricevuto" e le pagine di
giacenza e scarico; il cruscotto del cliente mostra ordini in corso, in arrivo e confezioni ricevute nel mese.
La migrazione 035 porta a "consumate" le confezioni che risultavano ancora in giacenza presso i clienti.
