// Retail v0.99.86 · Planimetria della sede con l'allestimento: dove stanno vetrine, quadri, locandine, monitor e totem. La planimetria
// è quella unica della Suite (la stessa di Room, caricata in Amministrazione › Sedi); qui si collocano gli elementi con un clic.
// PDF: si disegna la prima pagina con pdf.js, come in Room e in Facility.
import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { api, apiBase } from '../api.js';
import { useApi, Card, Badge, Empty, Loading, ErrorBox, useToast } from './ui.jsx';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;
const COLORE = { VETRINA: '#b3372f', QUADRI: '#8a5aa8', MONITOR: '#1C505E', DIGITAL: '#1C505E', TOTEM: '#2e7d6b', ESTERNO: '#c2410c', INGRESSO: '#d97706', ACCETTAZIONE: '#0369a1', ATTESA: '#0e7490' };
const colore = (e) => COLORE[e.zona] || (e.tipo === 'DOTAZIONE' ? '#475569' : '#71B1BD');

function Pdf({ url, onPronta }) {
  const cv = useRef(null); const wrap = useRef(null); const [err, setErr] = useState(null);
  useEffect(() => { let morto = false; (async () => {
    try {
      const buf = await (await fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'td-suite' } })).arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise; const page = await pdf.getPage(1);
      if (morto || !cv.current) return;
      const v0 = page.getViewport({ scale: 1 }); const w = Math.max(320, (wrap.current?.parentElement?.clientWidth || 900) - 2); const dpr = window.devicePixelRatio || 1;
      const vp = page.getViewport({ scale: Math.min(w / v0.width, 2) * dpr });
      cv.current.width = vp.width; cv.current.height = vp.height; cv.current.style.width = `${vp.width / dpr}px`;
      await page.render({ canvasContext: cv.current.getContext('2d'), viewport: vp }).promise; onPronta?.();
    } catch (e) { if (!morto) setErr(e); } })(); return () => { morto = true; }; }, [url]);
  if (err) return <div className="small muted" style={{ padding: 16, lineHeight: 1.4 }}>La planimetria non si riesce a disegnare: <a href={url} target="_blank" rel="noreferrer">apri il PDF</a></div>;
  return <span ref={wrap}><canvas ref={cv} /></span>;
}

export default function PiantaSede({ siteId }) {
  const toast = useToast();
  const q = useApi(`/sedi/${siteId}/allestimento`, [siteId]);
  const [sel, setSel] = useState(null);   // elemento da collocare: 'TIPO:id'
  const d = q.data;
  if (q.error) return <ErrorBox error={q.error} />;
  if (!d) return <Loading />;
  const chiave = (e) => `${e.tipo}:${e.id}`;
  const scelto = d.elementi.find((e) => chiave(e) === sel) || null;
  const posa = async (ev) => {
    if (!scelto || !d.can_edit) return;
    const r = ev.currentTarget.getBoundingClientRect();
    const x = Math.round(((ev.clientX - r.left) / r.width) * 1000) / 10; const y = Math.round(((ev.clientY - r.top) / r.height) * 1000) / 10;
    try { await api.put(`/sedi/${siteId}/allestimento/posizione`, { tipo: scelto.tipo, id: scelto.id, x, y }); setSel(null); q.reload(); } catch (e) { toast(e.message, 'err'); }
  };
  const togli = async (e) => { try { await api.put(`/sedi/${siteId}/allestimento/posizione`, { tipo: e.tipo, id: e.id, x: null, y: null }); q.reload(); } catch (er) { toast(er.message, 'err'); } };
  const url = `${apiBase}/sedi/${siteId}/planimetria/file`;
  const collocati = d.elementi.filter((e) => e.plan_x != null);
  const zone = [...new Map(d.elementi.map((e) => [e.zona, e])).values()];
  return (
    <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(280px, 1fr)', gap: 16, alignItems: 'start' }}>
      <Card title="Planimetria e allestimento" actions={<span className="small muted">{collocati.length} di {d.elementi.length} elementi collocati</span>}>
        {!d.planimetria ? <Empty>Questa sede non ha una planimetria. Si carica una volta sola in Amministrazione › Sedi (o dalla scheda dell'immobile in Facility) e vale per Room, Facility e Retail.</Empty> : <>
          {scelto && <div className="alert info small" style={{ marginBottom: 10 }}>Clicca sulla planimetria il punto dove si trova <b>{scelto.nome}</b>. <button className="btn link small" onClick={() => setSel(null)}>Annulla</button></div>}
          <div className={`pianta ${scelto ? 'posa' : ''}`} onClick={posa} data-testid="pianta-sede">
            {d.planimetria.pdf ? <Pdf url={url} /> : <img src={url} alt={`Planimetria di ${d.site.name}`} />}
            {collocati.map((e, i) => <span key={chiave(e)} className={`segno ${sel === chiave(e) ? 'sel' : ''}`} style={{ left: `${e.plan_x}%`, top: `${e.plan_y}%`, background: colore(e) }} title={`${e.nome}${e.dettaglio ? ` · ${e.dettaglio}` : ''} (${e.zona_nome})`}
              onClick={(ev) => { ev.stopPropagation(); if (d.can_edit) setSel(chiave(e)); }}>{i + 1}</span>)}
          </div>
          <div className="legenda-pianta">{zone.map((e) => <span key={e.zona}><i style={{ background: colore(e) }} />{e.zona_nome}</span>)}</div>
          <div className="small muted">Planimetria {d.planimetria.filename}, la stessa di Room. Per spostare un elemento selezionalo e clicca il nuovo punto.</div>
        </>}
      </Card>
      <Card title="Elementi della sede" flush>
        {!d.elementi.length ? <Empty>Nessun materiale e nessuna dotazione: si aggiungono dalle schede Vetrine e allestimento e Dotazioni.</Empty> : <table className="t"><tbody>
          {d.elementi.map((e) => { const n = collocati.indexOf(e); return (
            <tr key={chiave(e)} className={sel === chiave(e) ? 'sel' : ''}>
              <td style={{ width: 44 }}>{n >= 0 ? <span style={{ display: 'inline-block', minWidth: 24, height: 24, lineHeight: '24px', borderRadius: 12, color: '#fff', fontSize: 11, fontWeight: 700, textAlign: 'center', background: colore(e) }}>{n + 1}</span> : <i style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 6, background: colore(e), opacity: 0.4 }} />}</td>
              <td><div className="strong">{e.nome}{e.quantity > 1 ? ` × ${e.quantity}` : ''}</div><div className="small muted">{[e.zona_nome, e.dettaglio, e.promozione].filter(Boolean).join(' · ')}{e.status === 'DA_SOSTITUIRE' || e.status === 'NON_CONFORME' ? <> <Badge tone="red">{e.status === 'DA_SOSTITUIRE' ? 'da sostituire' : 'non conforme'}</Badge></> : null}</div></td>
              <td className="num" style={{ whiteSpace: 'nowrap' }}>{d.can_edit && d.planimetria && <button className="btn sm ghost" onClick={() => setSel(chiave(e))}>{n >= 0 ? 'Sposta' : 'Colloca'}</button>}{d.can_edit && n >= 0 && <> <button className="btn sm ghost" title="Togli dalla planimetria" onClick={() => togli(e)}>×</button></>}</td>
            </tr>); })}
        </tbody></table>}
      </Card>
    </div>
  );
}
