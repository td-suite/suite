// Pagina di offerta del fornitore (v0.99.78): PUBBLICA, senza accesso alla Suite. L'accesso è il collegamento personale ricevuto per
// email (di cui la Suite conserva solo l'impronta). Montata prima della sessione sotto /api/orders/offerta.
// GET /:token  dati della richiesta e risposta già data · POST /:token  offerta o "non interessato".
// Limiti: 60 letture e 20 invii ogni 15 minuti per indirizzo IP. Le POST vogliono l'intestazione X-Requested-With della Suite.
import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { getModuleState } from '../../../lib/modules.js';
import { paginaOfferta, riceviOfferta } from '../lib/indagini.js';

const r = Router();
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const lettura = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Troppe richieste: riprovate tra qualche minuto' } });
const invio = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Troppi invii in poco tempo: riprovate tra qualche minuto' } });
r.use(ah(async (_req, _res, next) => { const st = await getModuleState('orders'); if (st.mode !== 'LIVE' || !st.schema_ready) throw Object.assign(new Error('Servizio non disponibile'), { status: 503 }); next(); }));
r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('X-Robots-Tag', 'noindex, nofollow'); next(); });
r.get('/:token', lettura, ah(async (req, res) => res.json(await paginaOfferta(req.params.token))));
const testo = (n) => z.string().trim().max(n).optional().nullable();
const schema = z.object({ non_interessato: z.boolean().optional(), nota: testo(1000), referente: testo(160), pagamento: testo(160), validita_giorni: z.coerce.number().int().min(1).max(730).optional().nullable(),
  righe: z.array(z.object({ item_id: z.coerce.number().int(), price: z.union([z.coerce.number().min(0).max(10000000), z.literal(''), z.null()]).optional(), supplier_code: testo(60), pack_label: testo(120), lead_time_days: z.union([z.coerce.number().int().min(0).max(365), z.literal(''), z.null()]).optional(), min_qty: z.union([z.coerce.number().int().min(1).max(1000000), z.literal(''), z.null()]).optional(), note: testo(300) })).max(200).optional() });
r.post('/:token', invio, (req, _res, next) => (req.get('X-Requested-With') === 'td-suite' ? next() : next(Object.assign(new Error('Richiesta non valida'), { status: 403 }))), ah(async (req, res) => {
  const p = schema.safeParse(req.body || {}); if (!p.success) throw Object.assign(new Error('Dati non validi: controllate prezzi e quantità'), { status: 400 });
  res.json(await riceviOfferta(req.params.token, p.data));
}));
r.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.status ? err.message : 'Errore del servizio' }));   // mai dettagli interni verso l'esterno

export function mountOfferta(app) { app.use('/api/orders/offerta', express.json({ limit: '200kb' }), r); }
