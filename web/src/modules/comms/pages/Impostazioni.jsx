// Canali, mittenti e controlli (solo amministratore del widget), con il registro delle operazioni.
import React, { useEffect, useState } from 'react';
import { api, useApi } from '../api.js';
import { Card, Field, Loading, Badge, ErrorBox, useToast, PageHead, CopyButton } from '../../../components/ui.jsx';
import { CANALE, itDateTime } from '../format.js';

export default function Impostazioni() {
  const toast = useToast();
  const rif = useApi('/riferimenti');
  const reg = useApi('/registro');
  const [imp, setImp] = useState(null); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false); const [ver, setVer] = useState({}); const [nuovo, setNuovo] = useState({ SMS: '', WHATSAPP: '' });
  const verifica = async (k) => { setBusy(true); setErr(null); try { const r = await api.post(`/canali/${k}/verifica`, {}); setVer((v) => ({ ...v, [k]: r })); } catch (e) { setErr(e); } finally { setBusy(false); } };
  useEffect(() => { if (rif.data) setImp(rif.data.impostazioni); }, [rif.data]);
  if (!rif.data || !imp) return <div className="page"><Loading /></div>;
  const fai = async (fn, msg) => { setBusy(true); setErr(null); try { await fn(); toast(msg); rif.reload(); } catch (e) { setErr(e); } finally { setBusy(false); } };
  const num = (k, label, help, passo = 1) => <Field label={label} help={help}><input type="number" step={passo} value={imp[k]} onChange={(e) => setImp({ ...imp, [k]: e.target.value })} style={{ maxWidth: 140 }} /></Field>;
  return (
    <div className="page">
      <PageHead title="Canali e controlli" icon="gear" sub="Fornitori di invio, mittenti e regole che ogni campagna deve rispettare" />
      <ErrorBox error={err} />
      <div className="grid g3 mb">{Object.entries(rif.data.canali).map(([k, c]) => (
        <Card key={k} title={CANALE[k].label}>
          <div><Badge tone={c.collegato ? 'green' : 'amber'}>{c.collegato ? 'collegato' : 'non collegato'}</Badge> {c.fornitore && <span className="small muted">{c.fornitore}</span>}</div>
          {!c.collegato && <div className="small muted" style={{ marginTop: 6 }}>{c.manca}</div>}
          <div className="small" style={{ marginTop: 8 }}>{rif.data.mittenti.filter((m) => m.canale === k).map((m) => <div key={m.id} className="row" style={{ gap: 8 }}><span className="mono">{m.valore}</span>{k !== 'EMAIL' && <button className="btn sm link" disabled={busy} onClick={() => fai(() => api.del(`/mittenti/${m.id}`), 'Mittente tolto')}>togli</button>}</div>)}{!rif.data.mittenti.some((m) => m.canale === k) && <span className="muted">Nessun mittente</span>}</div>
          {k !== 'EMAIL' && <div className="row" style={{ gap: 6, marginTop: 8 }}><input value={nuovo[k]} placeholder={k === 'SMS' ? 'Nome (max 11) o numero' : 'Numero WhatsApp +39…'} onChange={(e) => setNuovo({ ...nuovo, [k]: e.target.value })} style={{ maxWidth: 200 }} /><button className="btn sm" disabled={busy || nuovo[k].trim().length < 2} onClick={() => fai(async () => { await api.post('/mittenti', { canale: k, valore: nuovo[k] }); setNuovo({ ...nuovo, [k]: '' }); }, 'Mittente aggiunto')}>Aggiungi</button></div>}
          {k === 'SMS' && <div className="small muted" style={{ marginTop: 4 }}>Un mittente con il nome (per esempio TOSCANADIAG) va prima registrato presso il fornitore: in Italia è un obbligo AGCOM.</div>}
          {k === 'WHATSAPP' && <div className="small muted" style={{ marginTop: 4 }}>Il numero deve essere un mittente WhatsApp attivo sul conto Twilio.</div>}
          <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <button className="btn sm ghost" disabled={busy || !c.collegato} onClick={() => verifica(k)}>Verifica il collegamento</button>
            {k === 'SMS' && <button className="btn sm ghost" disabled={busy || !c.collegato} onClick={() => fai(() => api.post('/mittenti/sms/aggiorna', {}), 'Mittenti SMS aggiornati dal fornitore')}>Leggi i mittenti dal fornitore</button>}
          </div>
          {ver[k] && <div style={{ marginTop: 8 }}>{ver[k].passi.map((p, i) => <div key={i} className="small" style={{ color: p.ok ? 'var(--green)' : 'var(--red)' }}>{p.ok ? '✓' : '✕'} {p.testo}</div>)}</div>}
          {k === 'EMAIL' && rif.data.webhook_email && <div style={{ marginTop: 10 }}><div className="small strong">Indirizzo degli eventi (statistiche)</div><div className="small muted">Da inserire in Brevo, Transazionali › Impostazioni › Webhook, con tutti gli eventi attivi: senza, consegne, aperture, clic e rimbalzi non arrivano.</div>
            <div className="row" style={{ gap: 6, marginTop: 4 }}><code className="small" style={{ wordBreak: 'break-all' }}>{rif.data.webhook_email}</code><CopyButton text={rif.data.webhook_email} /></div></div>}
        </Card>))}</div>
      <Card title="Controlli" className="mb">
        <div className="row" style={{ gap: 24, flexWrap: 'wrap' }}>
          {num('soglia_approvazione', 'Approvazione oltre', 'destinatari; le promozionali la chiedono sempre')}
          {num('tetto_settimanale', 'Tetto promozionale', 'messaggi per persona in 7 giorni')}
          {num('ora_da', 'SMS e WhatsApp dalle', 'ora italiana')}
          {num('ora_a', 'fino alle', 'mai la domenica')}
          {num('costo_sms', 'Costo di un SMS', 'euro, per la stima', 0.001)}
          {num('costo_whatsapp', 'Costo di un WhatsApp', 'euro, per la stima', 0.001)}
        </div>
        <button className="btn" style={{ marginTop: 10 }} disabled={busy} onClick={() => fai(() => api.put('/impostazioni', Object.fromEntries(['soglia_approvazione', 'tetto_settimanale', 'ora_da', 'ora_a', 'costo_sms', 'costo_whatsapp'].map((k) => [k, Number(imp[k])]))), 'Controlli salvati')}>Salva</button>
      </Card>
      <Card title="Registro delle operazioni" flush>
        {!reg.data ? <Loading /> : <div className="table-wrap" style={{ maxHeight: 420, overflow: 'auto' }}><table className="t"><tbody>{reg.data.map((r) => <tr key={r.id}><td className="small muted" style={{ whiteSpace: 'nowrap' }}>{itDateTime(r.at)}</td><td className="small">{r.user_name || '–'}</td><td className="small mono">{r.action}</td><td className="small muted">{r.entity}{r.entity_id ? ` ${r.entity_id}` : ''}</td></tr>)}</tbody></table></div>}
      </Card>
    </div>
  );
}
