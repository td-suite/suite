// v0.99.83 (CEO, 16/12/2026) · Documento di trasporto del Magazzino TD. Ogni uscita verso il destinatario emette un DDT numerato
// (progressivo per anno), in PDF su carta intestata, e lo trasmette al vettore con il luogo di ritiro e il luogo di consegna: il
// fattorino sa da solo che deve ritirare il collo e dove portarlo. L'API di Silva (ordini v1) riguarda la merce del magazzino Silva e
// non ha una richiesta di ritiro: la trasmissione avviene per email alla casella ordini del connettore Silva.
import { config } from '../config.js';
import { one, many, q } from '../db.js';
import { bad, notFound, getSetting, itDate } from './util.js';
import { sendMail } from './mailer.js';
import { companyInfo } from './orders.js';
import { ORDER_COLS, ORDER_JOINS, event } from './orderflow.js';
import { buildDdtPdf } from '../pdf/ddt.js';

export const CAUSALI = { CLIENTE: 'Fornitura di materiale per service di laboratorio', INTERNO: 'Trasferimento di materiale tra sedi (movimentazione interna)' };
const annoRoma = () => Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric' }).format(new Date()));
const indirizzo = (p) => [p?.address, p?.zip, p?.city, p?.province && `(${p.province})`].filter(Boolean).join(' ');
const luogo = (s) => ({ name: s.name, address: s.address || null, zip: s.zip || null, city: s.city || null, province: s.province || null, phone: s.referente_phone || s.phone || null, referente: s.referente || null });

/** Luogo di ritiro: la sede che ospita il Magazzino TD; senza sede associata, il laboratorio; in mancanza, la sede legale. c = client o null. */
export async function luogoRitiro(c = null) {
  const uno = async (sql, p) => (c ? (await c.query(sql, p)).rows[0] : one(sql, p));
  const id = Number(await getSetting('td_warehouse_struttura_id', '')) || null;
  const s = (id && await uno('SELECT * FROM strutture_v WHERE id=$1', [id])) || await uno(`SELECT * FROM strutture_v WHERE kind='LAB' AND active ORDER BY id LIMIT 1`, []);
  if (s) return luogo(s);
  const co = await companyInfo();
  return { name: co.name, address: co.address, zip: co.zip, city: co.city, province: co.province, phone: co.phone, referente: null };
}

/** Dati del trasporto proposti per un ordine: ritiro, destinatario, destinazione, causale, vettore. */
export async function datiTrasporto(c, o) {
  const uno = async (sql, p) => (c ? (await c.query(sql, p)).rows[0] : one(sql, p));
  const s = await uno('SELECT * FROM strutture_v WHERE id=$1', [o.struttura_id]);
  // punto di consegna dell'ordine; una Legal entity con un solo punto service attivo consegna lì anche se l'ordine non lo dice
  let p = o.delivery_site_id ? await uno('SELECT name, address, zip, city, province, phone FROM public.sites WHERE id=$1', [o.delivery_site_id]) : null;
  if (!p && Number(o.struttura_id) < 0) {
    const sql = `SELECT name, address, zip, city, province, phone FROM strutture_v WHERE origin='SITE' AND delivery_point AND active AND organization_id=$1 ORDER BY sort_order, name LIMIT 2`;
    const punti = c ? (await c.query(sql, [-Number(o.struttura_id)])).rows : await many(sql, [-Number(o.struttura_id)]);
    if (punti.length === 1) p = punti[0];
  }
  const co = await companyInfo();
  const cliente = s.kind === 'CLIENTE';
  return {
    pickup: await luogoRitiro(c),
    recipient: cliente ? { name: s.organization_name || s.name, vat_number: s.vat_number || null, address: s.address, zip: s.zip, city: s.city, province: s.province }
      : { name: co.name, vat_number: co.vat_number || null, address: co.address, zip: co.zip, city: co.city, province: co.province },
    destination: p ? { ...luogo({ ...p, referente: s.referente, referente_phone: p.phone || s.referente_phone }), name: `${s.name} · ${p.name}` } : luogo(s),
    causale: cliente ? CAUSALI.CLIENTE : CAUSALI.INTERNO,
    carrier: String((await getSetting('ddt_carrier_name', 'Silva')) || 'Silva').trim(),
  };
}

/** Emette il DDT nella transazione dell'uscita. righe: [{ code, name, pack_label, qty, lots }]; trasporto: { colli, causale, aspetto, note }. */
export async function creaDdt(c, o, { righe, trasporto = null, userId = null, actor = null }) {
  const t = trasporto || {};
  const d = await datiTrasporto(c, o);
  if (!d.destination.address || !d.destination.city) throw bad('DDT: al destinatario manca l\'indirizzo di consegna. Completalo in Amministrazione › Sedi e ripeti l\'uscita');
  if (!d.pickup.address || !d.pickup.city) throw bad('DDT: al luogo di ritiro manca l\'indirizzo. Associa una sede al Magazzino TD o completa l\'indirizzo del laboratorio');
  const year = annoRoma();
  await c.query('LOCK TABLE ddt IN SHARE ROW EXCLUSIVE MODE');
  const seq = Number((await c.query('SELECT coalesce(max(seq), 0) + 1 AS n FROM ddt WHERE year=$1', [year])).rows[0].n);
  const number = `TD ${String(seq).padStart(4, '0')}/${year}`;
  const row = (await c.query(`INSERT INTO ddt (year, seq, number, order_id, pickup, recipient, destination, causale, aspetto, colli, carrier, note, lines, user_id, user_name)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id, number`,
    [year, seq, number, o.id, JSON.stringify(d.pickup), JSON.stringify(d.recipient), JSON.stringify(d.destination), String(t.causale || '').trim() || d.causale, String(t.aspetto || '').trim() || 'Scatola',
      Math.max(1, Math.round(Number(t.colli) || 1)), d.carrier, String(t.note || '').trim() || null, JSON.stringify(righe), userId, actor])).rows[0];
  return row;
}

/** PDF del DDT: generato una volta e conservato (il documento emesso non cambia). */
export async function pdfDdt(id) {
  const d = await one('SELECT * FROM ddt WHERE id=$1', [id]);
  if (!d) throw notFound('DDT non trovato');
  if (d.pdf) return { ddt: d, pdf: d.pdf };
  const order = await one(`SELECT ${ORDER_COLS} ${ORDER_JOINS} WHERE o.id=$1`, [d.order_id]);
  const pdf = await buildDdtPdf({ ddt: d, order, company: await companyInfo() });
  await q('UPDATE ddt SET pdf=$2 WHERE id=$1', [id, pdf]);
  return { ddt: d, pdf };
}

/** Trasmette il DDT al vettore: ritiro presso il magazzino e consegna a destinazione, con il PDF in allegato. ripeti = nuovo invio voluto. */
export async function trasmettiDdt(id, { userId = null, ripeti = false } = {}) {
  const { ddt: d, pdf } = await pdfDdt(id);
  const order = await one(`SELECT ${ORDER_COLS} ${ORDER_JOINS} WHERE o.id=$1`, [d.order_id]);
  const to = config.silva.email;
  if (!to) {
    await q(`UPDATE ddt SET carrier_email_status='FALLITA' WHERE id=$1`, [id]);
    await event(order.id, userId, `DDT ${d.number} non trasmesso al vettore: manca l'email del vettore (Amministrazione › Connettori › Silva, email ordini)`, { ddt_id: id });
    return { status: 'FALLITA', error: 'Email del vettore non impostata (Amministrazione › Connettori › Silva, email ordini)', to: null };
  }
  const tot = d.lines.reduce((s, l) => s + Number(l.qty || 0), 0);
  const body = [`Richiesta di ritiro e consegna${order.urgent ? ' URGENTE' : ''}: documento di trasporto ${d.number} del ${itDate(d.issued_at)}, ordine ${order.number}.`, '',
    `RITIRO presso: ${d.pickup.name}, ${indirizzo(d.pickup)}${d.pickup.phone ? ` · tel. ${d.pickup.phone}` : ''}.`,
    `CONSEGNA a: ${d.destination.name}, ${indirizzo(d.destination)}${d.destination.referente ? ` · rif. ${d.destination.referente}` : ''}${d.destination.phone ? ` · tel. ${d.destination.phone}` : ''}.`, '',
    `Colli: ${d.colli} (${d.aspetto || 'Scatola'}) · confezioni: ${tot}.`,
    ...d.lines.map((l) => `${l.qty} × ${l.name} (${l.code})`), '',
    d.note ? `Annotazioni: ${d.note}` : null,
    order.urgent && order.urgent_reason ? `Urgenza: ${order.urgent_reason}` : null,
    'Il DDT in allegato accompagna il collo: va firmato al ritiro e alla consegna.'].filter((x) => x !== null).join('\n');
  const out = await sendMail({ kind: 'DDT_VETTORE', refKey: ripeti ? `DDT:${id}:${Date.now()}` : `DDT:${id}`, to, strutturaId: order.struttura_id, sentBy: userId,
    subject: `Ritiro e consegna${order.urgent ? ' URGENTE' : ''} · DDT ${d.number} · da ${d.pickup.name} a ${d.destination.name}`, title: `Ritiro e consegna · DDT ${d.number}`, body,
    attachment: { filename: `DDT_${d.number.replace(/[^0-9A-Za-z]+/g, '_')}.pdf`, content: pdf } });
  if (out.status === 'DUPLICATA') return { ...out, to };
  await q(`UPDATE ddt SET carrier_email=$2, carrier_email_status=$3, carrier_email_at = CASE WHEN $3='INVIATA' THEN now() ELSE carrier_email_at END WHERE id=$1`, [id, to, out.status]);
  await event(order.id, userId, out.status === 'INVIATA' ? `DDT ${d.number} trasmesso al vettore ${d.carrier} (${to}): ritiro presso ${d.pickup.name}, consegna a ${d.destination.name}` : `DDT ${d.number} non trasmesso al vettore (${out.error || out.status}): rimandalo da Magazzino TD › DDT emessi`, { ddt_id: id, to, status: out.status });
  return { ...out, to };
}

export const elencoDdt = () => many(`SELECT d.id, d.number, d.issued_at, d.order_id, o.number AS order_number, o.status AS order_status, d.pickup->>'name' AS ritiro, d.destination->>'name' AS destinazione, d.destination->>'city' AS citta,
    d.colli, d.causale, d.carrier, d.carrier_email, d.carrier_email_at, d.carrier_email_status, d.user_name,
    (SELECT coalesce(sum((l->>'qty')::int), 0)::int FROM jsonb_array_elements(d.lines) l) AS confezioni
  FROM ddt d JOIN orders o ON o.id=d.order_id ORDER BY d.id DESC LIMIT 300`);
