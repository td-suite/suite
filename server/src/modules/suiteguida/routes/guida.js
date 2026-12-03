// Guida alla Suite · route di consultazione (tutti gli interni: LETTORE e ADMIN): indice, sezioni, FAQ, ricerca, domande, valutazione, PDF.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { z } from 'zod';
import { ah, audit, parse, notFound, bad } from '../../../lib/util.js';
import { many, one, q } from '../db.js';
import { contesto, linkGipo, SQL_NUMERO, contaCoda } from '../lib/core.js';
import { cercaGuida, registraRicerca } from '../lib/ricerca.js';
import { maschera, senzaSegnaposto } from '../lib/privacy.js';
import { chiedi, valuta } from '../lib/risposta.js';

const r = Router();

// Contatori del menu del modulo (Shell della Suite: GET /api/<modulo>/badges): domande in coda, solo per la redazione
r.get('/badges', ah(async (req, res) => res.json(contesto(req).isAdmin ? { coda: await contaCoda() } : {})));

// Indice: capitoli con le sezioni (numero, titolo, slug, stato, fonte, livello), senza il corpo
r.get('/indice', ah(async (_req, res) => {
  const capitoli = await many('SELECT numero, titolo, intro FROM capitoli ORDER BY numero');
  const sezioni = await many(`SELECT s.id, s.capitolo, s.titolo, s.slug, s.stato, s.percorso_gipo, s.fonte, s.livello, ${SQL_NUMERO} AS numero FROM sezioni s ORDER BY s.capitolo, s.ordine, s.id`);
  const tot = await one(`SELECT (SELECT count(*) FROM sezioni)::int AS sezioni, (SELECT count(*) FROM sezioni WHERE stato = 'DA_VALIDARE')::int AS da_validare, (SELECT count(*) FROM faq WHERE pubblicata)::int AS faq,
    (SELECT count(*) FROM sezioni WHERE livello = 'BACK_END')::int AS back_end, (SELECT count(*) FROM sezioni WHERE fonte IN ('MANUALE_TD', 'INTERFACCIA+MANUALE'))::int AS dal_manuale,
    (SELECT max(aggiornata_il) FROM sezioni) AS aggiornata_il`);
  res.json({ capitoli: capitoli.map((k) => ({ ...k, sezioni: sezioni.filter((s) => s.capitolo === k.numero) })), totali: tot });
}));

// Una sezione: corpo markdown, link "Apri in GIPO" (solo consultazione), FAQ collegate, precedente e successiva
r.get('/sezioni/:slug', ah(async (req, res) => {
  const tutte = await many(`SELECT s.id, s.slug, s.titolo, s.capitolo, ${SQL_NUMERO} AS numero FROM sezioni s ORDER BY s.capitolo, s.ordine, s.id`);
  const i = tutte.findIndex((x) => x.slug === req.params.slug);
  if (i < 0) throw notFound('Sezione inesistente');
  const s = await one(`SELECT s.*, k.titolo AS capitolo_titolo, u.full_name AS aggiornata_da_nome, v.full_name AS validata_da_nome FROM sezioni s
    LEFT JOIN capitoli k ON k.numero = s.capitolo LEFT JOIN public.users u ON u.id = s.aggiornata_da LEFT JOIN public.users v ON v.id = s.validata_da WHERE s.id = $1`, [tutte[i].id]);
  const faq = await many('SELECT id, domanda, risposta, origine FROM faq WHERE sezione_id = $1 AND pubblicata ORDER BY ordine, id', [s.id]);
  const numeri = Object.fromEntries(tutte.map((x) => [x.slug, { numero: x.numero, titolo: x.titolo }]));
  res.json({ ...s, tsv: undefined, ricerca_tsv: undefined, seme_hash: undefined, seme_meta_hash: undefined, numero: tutte[i].numero, link_gipo: linkGipo(s.percorso_gipo), faq, sezioni: numeri,
    precedente: tutte[i - 1] || null, successiva: tutte[i + 1] || null });
}));

// FAQ pubblicate per capitolo (con ricerca facoltativa)
r.get('/faq', ah(async (req, res) => {
  const p = parse(z.object({ q: z.string().trim().max(200).optional() }), req.query);
  let filtro = null;
  if (p.q && p.q.length >= 2) {
    const { testo } = maschera(p.q);
    const trovate = await cercaGuida(senzaSegnaposto(testo), { limite: 60, tipi: ['faq'] });
    filtro = new Map(trovate.map((x, k) => [x.id, { k, snippet: x.snippet }]));
    await registraRicerca(req.user.id, testo, trovate.length).catch(() => {});
  }
  const righe = await many(`SELECT f.id, f.domanda, f.risposta, f.origine, f.ruolo, f.sezione_id, s.slug AS sezione_slug, s.titolo AS sezione_titolo, s.capitolo, s.stato AS sezione_stato,
      k.titolo AS capitolo_titolo FROM faq f LEFT JOIN sezioni s ON s.id = f.sezione_id LEFT JOIN capitoli k ON k.numero = s.capitolo
    WHERE f.pubblicata ORDER BY s.capitolo NULLS LAST, f.ordine, f.id`);
  const voci = filtro ? righe.filter((x) => filtro.has(x.id)).map((x) => ({ ...x, snippet: filtro.get(x.id).snippet })).sort((a, b) => filtro.get(a.id).k - filtro.get(b.id).k) : righe;
  res.json({ q: p.q || '', totale: righe.length, voci });
}));

// Ricerca immediata (mentre si scrive) su sezioni e FAQ
r.get('/cerca', ah(async (req, res) => {
  const p = parse(z.object({ q: z.string().trim().min(2, 'scrivi almeno due caratteri').max(200), registra: z.enum(['0', '1']).optional(), livello: z.enum(['BACK_END', 'OPERATIVO']).optional() }), req.query);
  const { testo, mascherati } = maschera(p.q);
  const risultati = await cercaGuida(senzaSegnaposto(testo), { limite: 12, livello: p.livello || null });
  if (p.registra !== '0') await registraRicerca(req.user.id, testo, risultati.length).catch(() => {});
  res.json({ q: testo, mascherati, risultati: risultati.map((x) => ({ ...x, testo: undefined, score: Math.round(x.score * 1000) / 1000 })) });
}));

// Domanda con risposta (vedi lib/risposta.js): limite orario, mascheramento, registrazione
r.post('/chiedi', ah(async (req, res) => {
  const b = parse(z.object({ domanda: z.string().trim().min(1, 'scrivi la domanda').max(1000, 'domanda troppo lunga (al massimo 1000 caratteri)') }), req.body);
  res.json(await chiedi(b.domanda, { userId: req.user.id }));
}));

// Le domande recenti dell'utente (pagina Chiedi)
r.get('/domande/mie', ah(async (req, res) => {
  res.json(await many(`SELECT d.id, d.testo, d.esito, d.risolta_dalla_guida, d.rigenerata_il, d.risposta, d.fonti, d.utile, d.nota_utente, d.creata_il, d.risolta_il, d.chiusa_il, d.risolta_con_faq_id, f.domanda AS faq_domanda
    FROM domande d LEFT JOIN faq f ON f.id = d.risolta_con_faq_id WHERE d.utente = $1 ORDER BY d.creata_il DESC LIMIT 20`, [req.user.id]));
}));
// Cancellazione delle proprie domande (13/11/2026, richiesta del CEO): una sola o tutte, insieme alle proprie ricerche. La redazione può
// cancellare qualunque domanda. Va dichiarata prima della rotta con :id.
r.delete('/domande/mie', ah(async (req, res) => {
  const d = await q('DELETE FROM domande WHERE utente = $1', [req.user.id]);
  const c = await q('DELETE FROM ricerche WHERE utente = $1', [req.user.id]);
  res.json({ ok: true, domande: d.rowCount, ricerche: c.rowCount });
}));
r.delete('/domande/:id', ah(async (req, res) => {
  const d = await q('DELETE FROM domande WHERE id = $1 AND (utente = $2 OR $3)', [Number(req.params.id) || 0, req.user.id, contesto(req).isAdmin]);
  if (!d.rowCount) throw notFound('Domanda inesistente');
  res.json({ ok: true });
}));
r.get('/domande/:id', ah(async (req, res) => {
  const d = await one(`SELECT d.id, d.testo, d.esito, d.risposta, d.fonti, d.utile, d.nota_utente, d.creata_il, d.risolta_il, d.risolta_con_faq_id, d.risolta_dalla_guida, d.rigenerata_il,
      f.domanda AS faq_domanda, f.risposta AS faq_risposta
    FROM domande d LEFT JOIN faq f ON f.id = d.risolta_con_faq_id WHERE d.id = $1 AND (d.utente = $2 OR $3)`, [Number(req.params.id) || 0, req.user.id, contesto(req).isAdmin]);
  if (!d) throw notFound('Domanda inesistente');
  res.json(d);
}));

// "Mi è stata utile: sì / no" (+ nota): solo chi ha posto la domanda; "no" la mette nella coda della redazione
r.post('/domande/:id/valuta', ah(async (req, res) => {
  const b = parse(z.object({ utile: z.boolean(), nota: z.string().trim().max(1000).optional().nullable() }), req.body);
  const d = await valuta(Number(req.params.id) || 0, req.user.id, b);
  if (!d) throw bad('Puoi valutare solo le tue domande');
  res.json({ ok: true, in_coda: d.utile === false || d.esito === 'SENZA_RISPOSTA' });
}));

// PDF: il manuale completo TD-SGI-MAN009_00 e le guide dei singoli widget (estratti TD-SGI-MAN009_NN), file del SGI distribuiti con la
// Suite in assets/ (si rigenerano a ogni revisione del manuale). ?scarica=1 per salvarli invece di aprirli.
const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const WIDGET = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'widget.json'), 'utf8'));
function inviaPdf(req, res, file, nome) {
  const f = path.join(ASSETS, file);
  if (!fs.existsSync(f)) throw notFound('PDF non disponibile in questa versione');
  res.setHeader('Content-Type', 'application/pdf');
  // nome con lettere accentate (Non conformità): filename ASCII di riserva + filename* in UTF-8, altrimenti il browser salva "download"
  const ascii = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_');
  res.setHeader('Content-Disposition', `${req.query.scarica === '1' ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nome)}`);
  res.setHeader('Cache-Control', 'private, no-cache');
  res.send(fs.readFileSync(f));
}
r.get('/guida.pdf', ah(async (req, res) => inviaPdf(req, res, 'manuale.pdf', 'TD-SGI-MAN009_00 con Aggiornamento 1 - Manuale d\'Uso della Suite TD.pdf')));
// Guida al widget: capitolo, pagina e PDF di ogni widget (chiave del modulo → capitolo della guida)
r.get('/widget', ah(async (_req, res) => res.json(WIDGET)));
r.get('/widget/:key.pdf', ah(async (req, res) => {
  const w = WIDGET[req.params.key];
  if (!w) throw notFound('Widget inesistente');
  // estratto assente: guida di lavoro di un widget non ancora recepito nel Manuale TD-SGI-MAN009 (nessun codice SGI finché non viene emesso)
  const nome = w.nome.replace(/[^\p{L}\p{N} &-]/gu, '');
  inviaPdf(req, res, `widget-${req.params.key}.pdf`, w.estratto ? `TD-SGI-MAN009_${w.estratto} - Guida al widget ${nome}.pdf` : `Guida al widget ${nome} (bozza di lavoro).pdf`);
}));

export default r;
