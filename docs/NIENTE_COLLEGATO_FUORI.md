# Niente collegato fuori dalla Suite (v0.99.72)

Decisione del CEO, 12/12/2026: "per me deve tutto stare nella suite. non ci deve più essere niente collegato fuori eccetto portale service e sgi per ovvie ragioni di raggiungibilità."

## Cosa cambia nella Suite

- **Sorgenti delle app di origine spente.** Le variabili `LEGACY_<MODULO>_DATABASE_URL` non hanno più effetto, anche se restano nel pannello di Render. Il lavoro periodico `legacy:sync-all` non viene più registrato.
- **Nessun indirizzo esterno sui moduli.** La migrazione 063 azzera `modules.legacy_url` e `sso_secret`; il catalogo non li ripristina più all'avvio.
- **Vecchio lancio.** `/api/sso/launch/<modulo>` e `/go/<modulo>` portano alla pagina interna del modulo.
- **Restano fuori, per scelta:** Portale Service (service.toscanadiagnostica.it) e Portale SGI (sgi.toscanadiagnostica.it), che la Suite rilegge ogni 6 ore.
- **Restano i connettori verso i fornitori** (TuoTempo, GIPO, StudioLab, Silva, Microsoft 365, banca, Twilio, Claude): non sono app nostre su Render e non rientrano in questa decisione.

## Riaccensione temporanea

Per un'ultima importazione di storico da una vecchia app: variabile `LEGACY_SOURCES=on` nel pannello di Render, con la `LEGACY_<MODULO>_DATABASE_URL` del modulo. Finita l'importazione si toglie.

## Da fare su Render (a mano)

1. Backup di ogni database delle dieci app (cash, orders, shipments, planning, nc, retail, business, finance, integration, contracts).
2. Sospendere i dieci servizi web; dopo due settimane senza segnalazioni, cancellare servizi e database.
3. Togliere dal servizio della Suite le variabili `LEGACY_*_DATABASE_URL`, `LEGACY_SYNC_MINUTES`, `SSO_SECRET` e `SSO_SECRET_*`.
4. DNS: togliere i dieci sottodomini, oppure reindirizzarli a suite.toscanadiagnostica.it.
