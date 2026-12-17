# Retail v0.99.86 · due aree (Sviluppo e Gestione), scheda sede con planimetria, costo per test da Ordini

Richiesta del CEO del 17/12/2026: "Rivedere interamente e profondamente il widget Retail … Deve servire a due cose: pianificare e
progettare nuove opportunità; analizzare posizionamenti, campagne, andamenti, fatturati, sedi e vetrine, planimetrie, quadri e
digital signage, produzione in rapporto alla distinta base".

## Menu: da 29 voci a 11
Andamento · [Sviluppo] Mercato e nuove aperture · [Gestione] Posizionamento, Campagne e promozioni, Sedi e vetrine, Produzione e
margine, Clienti · [Dati] Import, Connettori, Impostazioni, Registro. Le pagine dello stesso compito sono schede in testa
(`web/.../retail/lib/gruppi.js`, `components/Gruppo.jsx`). I percorsi non cambiano. La voce di menu resta accesa sulle schede del suo
gruppo (`match`, con `exact` per Andamento: `web/src/components/Shell.jsx`).
"Listini applicati" esce dal menu: anagrafica, contratti e listini dei clienti B2B sono nel Business Hub; "Aziende e strutture"
diventa "Clienti B2B: produzione e fatturato" (lettura).

## Pagine nuove
- `rete/mercato` Mercato intorno alle sedi: tabella delle sedi con punteggio, conteggi entro 1 km, novità, stato della rilevazione
  (parziale segnalata), "Rileva tutte le sedi".
- `rete/lead` Lead intorno a me: per una sede prescrittori e attrattori dell'ultima rilevazione, e collegamento a Business Hub › Lead ›
  Intorno a una sede con la sede già scelta (`/business/lead?scheda=intorno&sede=<id>`): i lead B2B non si duplicano in Retail.
- `b2c/costi` Costo per test.
- Scheda sede: schede "Planimetria e allestimento" e "Vetrine e materiali" (la pagina Esposizione della sede, incorporata).

## Planimetria e allestimento
La planimetria è quella unica della Suite (`public.site_documents`, `lib/roomPlan.js`), la stessa di Room. Migrazione 018:
`exposure_items.plan_x/plan_y`, `site_assets.plan_x/plan_y` (percentuale della pianta), zona "Quadri e pannelli".
API: `GET /sedi/:id/allestimento`, `GET /sedi/:id/planimetria/file`, `PUT /sedi/:id/allestimento/posizione`.
PDF disegnato con pdf.js (prima pagina), immagini come sono.

## Costo per test
`GET /costi`: per prestazione il costo di Retail (a mano, tabella, distinta importata) e il costo dei materiali da Ordini:
somma di `exam_mappings.qty_per_exam` × prezzo della confezione / (pack_size × unit_pieces). Margine sul prezzo con il costo di Retail
e, dove manca, quello di Ordini. `POST /costi/applica`: porta in Retail il costo di Ordini solo dove manca (fonte ORDINI), mai sopra
un costo a mano o importato. Limite: comprende i soli materiali correlati in Ordini.

## Rilevazione del territorio
Una rilevazione parziale vale per il mese solo 7 giorni, poi il lavoro mensile la ripete (prima restava parziale fino al mese dopo).

## Non compreso
Conservazione dei soli identificativi di Google con lettura dei dettagli dal vivo; verifica in produzione dei connettori TuoTempo,
GIPO e StudioLab.
