// Pagina PUBBLICA di offerta per le indagini di mercato di Ordini e Magazzino (v0.99.78): /offerta/<collegamento>, senza accesso alla
// Suite. Il fornitore indica prezzo a confezione (IVA esclusa), tempi e minimo d'ordine, oppure che non è interessato.
// API: /api/orders/offerta/<collegamento> (server/src/modules/orders/routes/offerta.js). Al fornitore non si mostrano né il prezzo
// attuale né gli altri invitati.
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';

const API = '/api/orders/offerta';
const dataIt = (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : '');
const Pagina = ({ children }) => (
  <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
    <div style={{ background: 'var(--jet)', color: '#fff', padding: '18px 16px' }}>
      <div style={{ maxWidth: 1040, margin: '0 auto', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <img src="/logo-light.svg" alt="Toscana Diagnostica" style={{ height: 34 }} />
        <div style={{ fontWeight: 700, opacity: 0.9 }}>Richiesta di offerta</div>
      </div>
    </div>
    <div style={{ maxWidth: 1040, margin: '0 auto', padding: '22px 16px 48px' }}>{children}</div>
  </div>
);
const campo = { padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 8, font: 'inherit', width: '100%', boxSizing: 'border-box', background: '#fff' };

export default function OffertaFornitore() {
  const { token } = useParams();
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [v, setV] = useState({});
  const [t, setT] = useState({ referente: '', pagamento: '', validita_giorni: '', nota: '' });
  const [fatto, setFatto] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch(`${API}/${encodeURIComponent(token)}`).then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Collegamento non disponibile'); return j; })
      .then((j) => { setD(j); setV(Object.fromEntries(j.articoli.map((a) => [a.id, { price: a.price ?? '', supplier_code: a.supplier_code || '', pack_label: a.offerta_confezione || '', lead_time_days: a.lead_time_days ?? '', min_qty: a.min_qty ?? '', note: a.note || '' }])));
        setT({ referente: j.referente || '', pagamento: j.pagamento || '', validita_giorni: j.validita_giorni ?? '', nota: j.nota || '' }); })
      .catch((e) => setErr(e.message));
  }, [token]);
  const invia = async (nonInteressato = false) => {
    setBusy(true); setErr(null);
    try {
      const num = (x) => (x === '' || x == null ? null : Number(String(x).replace(',', '.')));
      const corpo = nonInteressato ? { non_interessato: true, nota: t.nota || null } : { referente: t.referente || null, pagamento: t.pagamento || null, validita_giorni: num(t.validita_giorni), nota: t.nota || null,
        righe: Object.entries(v).map(([item_id, x]) => ({ item_id: Number(item_id), price: num(x.price), supplier_code: x.supplier_code || null, pack_label: x.pack_label || null, lead_time_days: num(x.lead_time_days), min_qty: num(x.min_qty), note: x.note || null })) };
      const r = await fetch(`${API}/${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'td-suite' }, body: JSON.stringify(corpo) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Invio non riuscito');
      setFatto(nonInteressato ? 'no' : 'si');
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  if (err && !d) return <Pagina><div className="card" style={{ padding: 24 }}><h2 style={{ marginTop: 0 }}>Collegamento non disponibile</h2><p>{err}</p><p className="muted small">Se avete ricevuto un promemoria, usate il collegamento dell'email più recente.</p></div></Pagina>;
  if (!d) return <Pagina><div className="empty">Caricamento…</div></Pagina>;
  if (fatto) return <Pagina><div className="card" style={{ padding: 28 }}><h2 style={{ marginTop: 0 }}>{fatto === 'si' ? 'Offerta ricevuta' : 'Risposta ricevuta'}</h2><p>{fatto === 'si' ? `Grazie. La vostra offerta per la richiesta ${d.numero} è stata registrata.` : 'Grazie per la risposta: non vi contatteremo ancora per questa richiesta.'}</p>{fatto === 'si' && d.aperta && <p className="muted">Potete correggerla riaprendo lo stesso collegamento{d.scadenza ? ` fino al ${dataIt(d.scadenza)}` : ''}.</p>}</div></Pagina>;
  const set = (id, k, x) => setV({ ...v, [id]: { ...v[id], [k]: x } });
  return (
    <Pagina>
      <div className="card" style={{ padding: 22, marginBottom: 16 }}>
        <div className="small muted" style={{ fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase' }}>Richiesta {d.numero}</div>
        <h2 style={{ margin: '6px 0 8px' }}>{d.titolo}</h2>
        <p style={{ margin: 0 }}>Gentili {d.fornitore}, Toscana Diagnostica vi invita a presentare la vostra offerta per gli articoli qui sotto{d.scadenza ? `, entro il ${dataIt(d.scadenza)}` : ''}. Prezzi a confezione, IVA esclusa. Potete compilare anche solo alcuni articoli.</p>
        {d.note && <p className="muted" style={{ marginBottom: 0 }}>{d.note}</p>}
        {d.risposto_il && <p className="small" style={{ marginBottom: 0 }}>Avete già risposto il {dataIt(d.risposto_il)}: qui sotto la vostra offerta, che potete correggere.</p>}
      </div>
      {!d.aperta ? <div className="card" style={{ padding: 24 }}><strong>La richiesta è chiusa:</strong> non si ricevono più offerte.</div> : (<>
        {err && <div className="alert err" style={{ marginBottom: 12 }}>{err}</div>}
        {d.articoli.map((a) => (
          <div key={a.id} className="card" style={{ padding: 18, marginBottom: 12 }}>
            <div style={{ fontWeight: 700 }}>{a.name}</div>
            <div className="small muted" style={{ marginBottom: 10 }}>Confezione di riferimento: {a.pack_label}{a.qty_year ? ` · fabbisogno annuo stimato ${a.qty_year} confezioni` : ''}</div>
            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' }}>
              <label className="f"><span>Prezzo a confezione (euro, IVA esclusa)</span><input inputMode="decimal" style={campo} value={v[a.id]?.price ?? ''} onChange={(e) => set(a.id, 'price', e.target.value)} /></label>
              <label className="f"><span>Vostro codice articolo</span><input style={campo} value={v[a.id]?.supplier_code ?? ''} onChange={(e) => set(a.id, 'supplier_code', e.target.value)} /></label>
              <label className="f"><span>Vostra confezione, se diversa</span><input style={campo} value={v[a.id]?.pack_label ?? ''} onChange={(e) => set(a.id, 'pack_label', e.target.value)} /></label>
              <label className="f"><span>Consegna (giorni)</span><input type="number" min="0" style={campo} value={v[a.id]?.lead_time_days ?? ''} onChange={(e) => set(a.id, 'lead_time_days', e.target.value)} /></label>
              <label className="f"><span>Quantità minima (confezioni)</span><input type="number" min="1" style={campo} value={v[a.id]?.min_qty ?? ''} onChange={(e) => set(a.id, 'min_qty', e.target.value)} /></label>
              <label className="f"><span>Note sull'articolo</span><input style={campo} value={v[a.id]?.note ?? ''} onChange={(e) => set(a.id, 'note', e.target.value)} /></label>
            </div>
          </div>
        ))}
        <div className="card" style={{ padding: 18, marginBottom: 16 }}>
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
            <label className="f"><span>Referente</span><input style={campo} value={t.referente} onChange={(e) => setT({ ...t, referente: e.target.value })} /></label>
            <label className="f"><span>Condizioni di pagamento</span><input style={campo} value={t.pagamento} onChange={(e) => setT({ ...t, pagamento: e.target.value })} /></label>
            <label className="f"><span>Validità dell'offerta (giorni)</span><input type="number" min="1" style={campo} value={t.validita_giorni} onChange={(e) => setT({ ...t, validita_giorni: e.target.value })} /></label>
            <label className="f" style={{ gridColumn: '1 / -1' }}><span>Note</span><textarea rows={3} style={campo} value={t.nota} onChange={(e) => setT({ ...t, nota: e.target.value })} /></label>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button className="btn ghost" disabled={busy} onClick={() => invia(true)}>Non siamo interessati</button>
          <button className="btn" disabled={busy} onClick={() => invia(false)}>Invia l'offerta</button>
        </div>
      </>)}
      <p className="small muted" style={{ marginTop: 18 }}>Toscana Diagnostica S.r.l. · I dati inseriti servono solo a valutare l'offerta. Per informazioni rispondete all'email con cui avete ricevuto questo collegamento.</p>
    </Pagina>
  );
}
