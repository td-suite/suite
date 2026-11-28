// Disiscrizione dalle comunicazioni: collegamento personale in calce a ogni email, raggiungibile senza sessione (montato dalla Suite
// prima di sessione e CSRF). GET mostra la conferma; POST registra l'esclusione permanente dell'indirizzo (anche la disiscrizione con
// un clic dei programmi di posta, List-Unsubscribe-Post). Nessun dato personale nella pagina oltre all'indirizzo oscurato.
import { Router } from 'express';
import { one, q } from '../db.js';
import { ah } from '../../../lib/util.js';

const r = Router();
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const oscura = (v) => (v.includes('@') ? v.replace(/^(.).*(@.*)$/, '$1•••$2') : v.replace(/^(.{4}).*(.{2})$/, '$1•••$2'));
const pagina = (titolo, corpo) => `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(titolo)}</title></head>
<body style="margin:0;background:#f3f6f6;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#0f2a33"><div style="max-width:520px;margin:48px auto;background:#fff;border:1px solid #dbe5e7;border-radius:12px;overflow:hidden">
<div style="background:#01212C;padding:20px 28px;color:#FFFAE3;font-weight:700">TOSCANA DIAGNOSTICA</div><div style="padding:28px;font-size:15px;line-height:1.55"><h1 style="font-size:20px;margin:0 0 12px">${esc(titolo)}</h1>${corpo}</div></div></body></html>`;
const trova = (token) => one(`SELECT i.id, i.indirizzo, i.campagna_id, k.canale FROM invii i JOIN campagne k ON k.id = i.campagna_id WHERE i.token = $1`, [String(token || '').slice(0, 64)]);
async function escludi(i) {
  await q(`INSERT INTO esclusioni (canale, indirizzo, motivo, campagna_id) VALUES ($1,$2,'DISISCRIZIONE',$3) ON CONFLICT (canale, indirizzo) DO NOTHING`, [i.canale, i.indirizzo, i.campagna_id]);
}

r.get('/d/:token', ah(async (req, res) => {
  const i = await trova(req.params.token);
  res.setHeader('Cache-Control', 'no-store');
  if (!i) return res.status(404).send(pagina('Collegamento non valido', '<p>Il collegamento non è più valido. Per non ricevere altre comunicazioni scrivi a info@toscanadiagnostica.it.</p>'));
  if (await one('SELECT 1 FROM esclusioni WHERE canale=$1 AND indirizzo=$2', [i.canale, i.indirizzo])) return res.send(pagina('Sei già fuori dalle comunicazioni', `<p>L'indirizzo ${esc(oscura(i.indirizzo))} non riceve più comunicazioni da Toscana Diagnostica.</p>`));
  res.send(pagina('Non vuoi più ricevere comunicazioni?', `<p>Confermando, l'indirizzo ${esc(oscura(i.indirizzo))} non riceverà più comunicazioni da Toscana Diagnostica.</p>
    <form method="post"><button style="background:#1C505E;color:#fff;border:0;padding:12px 22px;border-radius:8px;font-weight:700;font-size:15px;cursor:pointer">Conferma</button></form>`));
}));
r.post('/d/:token', ah(async (req, res) => {
  const i = await trova(req.params.token);
  if (!i) return res.status(404).send(pagina('Collegamento non valido', '<p>Il collegamento non è più valido.</p>'));
  await escludi(i);
  res.send(pagina('Fatto', `<p>L'indirizzo ${esc(oscura(i.indirizzo))} non riceverà più comunicazioni da Toscana Diagnostica.</p>`));
}));

export default r;
