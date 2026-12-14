import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, BASE } from '../api.js';
import { useApi, Loading, Empty, Card, Badge, StatusBadge, Modal, Field, Icon, useToast, ErrorBox, Kpi } from '../components/ui.jsx';
import { itDate, itDateTime } from '../format.js';
import { AMAZON_STATO, euro } from '../components/amazon.jsx';

// v0.99.75 · Amazon Business (CEO, 14/12/2026): spese minute e cancelleria. Gli articoli hanno l'ASIN di Amazon; l'ordine approvato
// parte verso la Ordering API e all'arrivo la conferma carica la giacenza della sede. Due schede: ordini, articoli.
const SCHEDE = [['ordini', 'Ordini'], ['articoli', 'Articoli']];
const VIS = [['visible_all', 'Tutti'], ['visible_sedi', 'Punti Prelievo'], ['visible_poli', 'Centri Polidiagnostici'], ['visible_lab', 'Laboratorio'], ['visible_service', 'Service']];
const NUOVO = { name: '', asin: '', amazon_price: '', unit: 'pezzo', pack_size: 1, pack_label: 'confezione', category_code: 'CANCELLERIA', min_stock_packs: 0, visible_all: false, visible_sedi: true, visible_poli: true, visible_lab: true, visible_service: false, active: true };

export default function AmazonBusiness() {
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const scheda = SCHEDE.some(([k]) => k === sp.get('scheda')) ? sp.get('scheda') : 'ordini';
  const { data, reload } = useApi('/amazon');
  const [err, setErr] = useState(null);
  const [art, setArt] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!data) return <div className="page"><Loading /></div>;
  const st = data.stato;
  const salva = async () => {
    setBusy(true); setErr(null);
    try {
      const { id, code, category_name, in_arrivo, in_giacenza, ...c } = art;
      c.asin = String(c.asin || '').trim().toUpperCase(); c.amazon_price = c.amazon_price === '' || c.amazon_price == null ? null : Number(String(c.amazon_price).replace(',', '.'));
      if (id) await api.put(`/amazon/articoli/${id}`, c); else await api.post('/amazon/articoli', c);
      toast(id ? 'Articolo aggiornato' : 'Articolo creato: è ordinabile dal catalogo'); setArt(null); reload();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const daInviare = data.ordini.filter((o) => o.status === 'APPROVATO'); const inArrivo = data.ordini.filter((o) => o.status !== 'APPROVATO');
  const Tabella = ({ righe }) => (
    <div className="table-wrap"><table className="t">
      <thead><tr><th>Ordine</th><th>Destinatario</th><th>Stato</th><th>Amazon</th><th className="num">Confezioni</th><th className="num">Arrivate</th><th className="num">Totale</th><th>Consegna prevista</th></tr></thead>
      <tbody>{righe.map((o) => { const [l, t] = AMAZON_STATO[o.amazon_status] || ['Da inviare', 'amber']; const cons = (o.spedizioni || []).map((s) => s.consegna_a).filter(Boolean).sort().pop(); return (
        <tr key={o.id} className="click" onClick={() => nav(`${BASE}/ordini/${o.id}`)}>
          <td><span className="mono strong">{o.number}</span><div className="small muted">approvato il {itDate(o.approved_at)}</div></td>
          <td>{o.struttura_label}</td><td><StatusBadge status={o.status} /></td>
          <td className="small"><Badge tone={t}>{l}</Badge>{(o.amazon_order_ids || []).length > 0 && <div className="mono small">{o.amazon_order_ids.join(', ')}</div>}{o.amazon_last_error && <div className="small" style={{ color: 'var(--red, #b42318)' }}>{o.amazon_last_error}</div>}</td>
          <td className="num">{o.confezioni}</td><td className="num">{o.ricevute || '–'}</td><td className="num">{euro(o.amazon_total)}</td><td className="small">{cons ? itDate(cons) : '–'}</td>
        </tr>); })}</tbody>
    </table></div>
  );
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Amazon Business</h1><div className="sub">Spese minute e cancelleria: l'ordine approvato parte verso Amazon Business e all'arrivo carica la giacenza della sede</div></div>
        <div className="row"><button className="btn" onClick={() => { setErr(null); setArt({ ...NUOVO }); }}><Icon name="plus" size={16} />Nuovo articolo</button></div>
      </div>
      {!st.pronto && <div className="alert info"><span><strong>Collegamento con Amazon Business non ancora attivo.</strong> Manca: {st.mancanze.join('; ')}. Il canale è già operativo: dal dettaglio di un ordine approvato si usa "Ordinato a mano sul sito", con i collegamenti ai prodotti, e si registra il numero d'ordine di Amazon. Quando Amazon abilita le API l'invio diventa automatico.</span></div>}
      {st.pronto && st.prova && <div className="alert info"><span><strong>Modalità di prova accesa.</strong> "Invia ad Amazon Business" fa controllare l'ordine ad Amazon senza crearlo e senza addebiti. Per acquistare davvero spegni la modalità di prova nel connettore.</span></div>}
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi label="Articoli attivi" value={st.articoli} foot={st.senza_asin ? `${st.senza_asin} senza ASIN` : 'tutti con ASIN'} />
        <Kpi label="Ordini da inviare" value={st.da_inviare} foot={st.invio_automatico ? 'invio automatico acceso' : 'invio a mano dal dettaglio'} />
        <Kpi label="Ordini in arrivo" value={st.in_arrivo} foot="da confermare all'arrivo" />
        <Kpi label="Tetto per ordine" value={st.tetto_ordine ? euro(st.tetto_ordine) : 'nessuno'} foot="IVA esclusa, dal connettore" />
      </div>
      <div className="tabs" role="tablist">{SCHEDE.map(([k, l]) => <button key={k} role="tab" aria-selected={scheda === k} className={scheda === k ? 'on' : ''} onClick={() => setSp({ scheda: k })}>{l}</button>)}</div>
      {scheda === 'ordini' && (<>
        <Card title={`Da inviare (${daInviare.length})`} flush>{!daInviare.length ? <Empty>Nessun ordine da inviare</Empty> : <Tabella righe={daInviare} />}</Card>
        <Card title={`In arrivo (${inArrivo.length})`} flush className="mt">{!inArrivo.length ? <Empty>Nessun ordine in arrivo</Empty> : <Tabella righe={inArrivo} />}</Card>
      </>)}
      {scheda === 'articoli' && (
        <Card flush>{!data.articoli.length ? <Empty>Nessun articolo. Crea il primo con "Nuovo articolo": serve l'ASIN, che trovi nella pagina del prodotto su Amazon Business.</Empty> : (
          <div className="table-wrap"><table className="t">
            <thead><tr><th>Articolo</th><th>ASIN</th><th>Categoria</th><th className="num">Prezzo atteso</th><th className="num">In arrivo</th><th className="num">In giacenza nelle sedi</th><th>Ordinabile da</th><th /></tr></thead>
            <tbody>{data.articoli.map((a) => (
              <tr key={a.id} style={a.active ? null : { opacity: 0.55 }}>
                <td><span className="strong">{a.name}</span><div className="small muted mono">{a.code} · {a.pack_label}</div></td>
                <td className="mono">{a.asin ? <a href={`https://www.amazon.it/dp/${a.asin}`} target="_blank" rel="noreferrer">{a.asin}</a> : <Badge tone="red">manca</Badge>}</td><td className="small">{a.category_name}</td>
                <td className="num">{euro(a.amazon_price)}{a.amazon_offer?.price != null && <div className="small">{a.amazon_offer.in_offerta ? <Badge tone="green">in offerta {euro(a.amazon_offer.price)}{a.amazon_offer.risparmio_pct ? ` −${a.amazon_offer.risparmio_pct}%` : ''}</Badge> : <span className="muted">su Amazon {euro(a.amazon_offer.price)}</span>}</div>}</td><td className="num">{a.in_arrivo || '–'}</td><td className="num">{a.in_giacenza || '–'}</td>
                <td className="small">{a.active ? VIS.filter(([k]) => a[k]).map(([, l]) => l).join(', ') || 'nessuno' : 'non attivo'}</td>
                <td className="num"><button className="iconbtn" title="Modifica" aria-label="Modifica" onClick={() => { setErr(null); setArt({ ...a, amazon_price: a.amazon_price ?? '' }); }}><Icon name="edit" size={16} /></button></td>
              </tr>))}</tbody>
          </table></div>)}
        </Card>
      )}
      {art && (
        <Modal title={art.id ? `Modifica ${art.code}` : 'Nuovo articolo Amazon Business'} onClose={() => setArt(null)} footer={<><button className="btn ghost" onClick={() => setArt(null)}>Annulla</button><button className="btn" disabled={busy} onClick={salva}>Salva</button></>}>
          <ErrorBox error={err} />
          <Field label="Nome"><input value={art.name} onChange={(e) => setArt({ ...art, name: e.target.value })} /></Field>
          <div className="form-grid">
            <Field label="ASIN" help="10 caratteri, dalla pagina del prodotto su Amazon Business"><input className="mono" value={art.asin || ''} maxLength={10} onChange={(e) => setArt({ ...art, asin: e.target.value.toUpperCase() })} /></Field>
            <Field label="Prezzo atteso (euro, IVA esclusa)" help="Se indicato, Amazon rifiuta la riga quando il prezzo è più alto"><input inputMode="decimal" value={art.amazon_price} onChange={(e) => setArt({ ...art, amazon_price: e.target.value })} /></Field>
            <Field label="Confezione"><input value={art.pack_label || ''} onChange={(e) => setArt({ ...art, pack_label: e.target.value })} /></Field>
            <Field label="Categoria"><select value={art.category_code} onChange={(e) => setArt({ ...art, category_code: e.target.value })}>{data.categorie.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></Field>
            <Field label="Scorta minima per sede (confezioni)"><input type="number" min="0" value={art.min_stock_packs ?? 0} onChange={(e) => setArt({ ...art, min_stock_packs: e.target.value })} /></Field>
          </div>
          <Field label="Ordinabile da"><div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>{VIS.map(([k, l]) => <label key={k} className="row" style={{ gap: 6 }}><input type="checkbox" checked={Boolean(art[k])} onChange={(e) => setArt({ ...art, [k]: e.target.checked })} /> {l}</label>)}</div></Field>
          <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={Boolean(art.active)} onChange={(e) => setArt({ ...art, active: e.target.checked })} /> Attivo</label>
        </Modal>
      )}
    </div>
  );
}
