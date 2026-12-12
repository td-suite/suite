# Cash: chiusura con solo POS arrivato dalla casella (v0.99.73, 12/12/2026)

Segnalazione del CEO: rendiconto con 2 scontrini POS (78,00 euro), contante da versare 0. Alla registrazione il sistema rispondeva
"Giornata a 0 euro: conferma la chiusura senza incassi", mentre il riepilogo mostrava gli scontrini.

Causa. Le righe POS recuperate dalla casella pos@ si aggiungevano alla pagina, ma la pagina non veniva segnata come modificata
(il conteggio delle righe aggiunte era letto prima che React eseguisse l'aggiornamento, quindi valeva sempre zero). Senza quel
segno "Chiudi" non salvava: il server non trovava scontrini e trattava la giornata come a zero. Mancava anche l'avviso
"Chiusura POS recuperata: salva il rendiconto".

Correzione (`web/src/modules/cash/pages/ReportEdit.jsx`).
- Il conteggio delle righe aggiunte si fa prima di aggiornare la pagina: la pagina risulta modificata e l'avviso compare.
- Il pulsante di chiusura salva sempre ciò che è a video prima di aprire il riepilogo, anche se la pagina non risulta modificata.

Non è la correzione degli storni (0.99.64 e 0.99.65): quella riguardava gli importi negativi e resta valida.

`render.yaml`: tolte `SSO_SECRET` e `LEGACY_SYNC_MINUTES`, già rimosse dal servizio su Render il 12/12/2026.

Prova nel browser: chiusura POS simulata dalla casella (50 + 28 euro), contante 0, registrazione riuscita, stato CLOSED,
due scontrini nel database.
