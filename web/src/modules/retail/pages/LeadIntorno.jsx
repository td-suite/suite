// Retail v0.99.86 · Sviluppo › Lead intorno a me. Per una sede: chi, nel raggio, può portare pazienti (B2C: medici che prescrivono,
// farmacie, RSA, case di cura) e chi può diventare cliente (B2B: strutture per il service, aziende per la medicina del lavoro).
// Il B2C si legge dall'ultima rilevazione del territorio della sede; il B2B si cerca nel Business Hub, che è l'unico posto dove un
// lead diventa account: qui c'è il collegamento con la sede già scelta. Nessun elenco di aziende viene duplicato in Retail.
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, base } from '../api.js';
import { useApi, Loading, ErrorBox, Card, Badge, Empty, Kpi, Field } from '../components/ui.jsx';
import { itDate, num } from '../format.js';

const B2C = [['PRESCRITTORE', 'Chi prescrive', 'Medici e studi medici: il primo canale verso il paziente privato'], ['ATTRATTORE', 'Chi porta persone', 'Farmacie, RSA, case di cura, ospedali, distretti']];
const km = (m) => (m == null ? '–' : m < 1000 ? `${m} m` : `${(Math.round(m / 100) / 10).toLocaleString('it-IT')} km`);

export default function LeadIntorno() {
  const sedi = useApi('/intorno/confronto');
  const [sid, setSid] = useState('');
  const d = useApi(sid ? `/sedi/${sid}/intorno` : null, [sid]);
  if (sedi.error) return <div className="page"><ErrorBox error={sedi.error} /></div>;
  if (!sedi.data) return <div className="page"><Loading /></div>;
  const [viva, setViva] = useState(null); const [leggo, setLeggo] = useState(false); const [errDett, setErrDett] = useState(null);
  const ultima = d.data?.ultima || null;
  const u = viva && ultima && viva.id === ultima.id ? viva : ultima;
  const leggi = async () => { setLeggo(true); setErrDett(null); try { setViva(await api.post(`/intorno/rilevazioni/${ultima.id}/dettagli`, {})); } catch (e) { setErrDett(e.message); } finally { setLeggo(false); } };
  const luoghi = (u?.luoghi || []).filter((l) => l.presente !== false);
  const entro = (c, m) => luoghi.filter((l) => l.categoria === c && l.distanza_m != null && l.distanza_m <= m).length;
  const letta = (c) => (u?.sottocategorie_ok || []).some((k) => (d.data.config.sottocategorie || []).find((s) => s.chiave === k)?.categoria === c);
  return (
    <div className="page">
      <div className="page-head"><div><h1>Lead intorno a me</h1><div className="sub">Scegli una sede: chi può mandarci pazienti e chi può diventare cliente, per distanza. Serve a decidere dove investire prima di muoversi.</div></div></div>
      <Card className="mb">
        <div className="row" style={{ gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <Field label="Sede"><select style={{ minWidth: 300 }} value={sid} onChange={(e) => setSid(e.target.value)}><option value="">Scegli una sede</option>{sedi.data.sedi.map((s) => <option key={s.site_id} value={s.site_id}>{s.name}{s.city ? ` · ${s.city}` : ''}</option>)}</select></Field>
          {sid && <>
            <Link className="btn" to={`/business/lead?linea=SRV&scheda=intorno&sede=${sid}`}>Cerca lead B2B · Service</Link>
            <Link className="btn ghost" to={`/business/lead?linea=MDL&scheda=intorno&sede=${sid}`}>Cerca lead B2B · Medicina del Lavoro</Link>
            <Link className="btn ghost" to={`/business/lead?linea=PP&scheda=intorno&sede=${sid}`}>Cerca partner · Punti Prelievo</Link>
          </>}
        </div>
        <div className="small muted" style={{ marginTop: 8 }}>I lead B2B si cercano e si lavorano nel Business Hub, con la sede già scelta: lì un lead diventa account con un clic.</div>
      </Card>
      {sid && d.error && <ErrorBox error={d.error} />}
      {sid && !d.data && !d.error && <Loading />}
      {sid && d.data && !u && <Card><Empty>Questa sede non ha ancora una rilevazione del territorio: avviala da Mercato intorno alle sedi.</Empty></Card>}
      {u && <>
        {u.stato === 'PARZIALE' && <div className="alert warn" style={{ marginBottom: 14 }}>La rilevazione del {itDate(String(u.data).slice(0, 10))} è parziale: alcune categorie non sono state lette. Rileva di nuovo la sede prima di decidere.</div>}
        <div className="grid g4" style={{ marginBottom: 16 }}>
          <Kpi accent label="Attrattività" value={u.punteggio?.totale ?? '–'} foot={`rilevazione del ${itDate(String(u.data).slice(0, 10))}`} />
          <Kpi label="Prescrittori" value={letta('PRESCRITTORE') ? num(entro('PRESCRITTORE', 1000)) : '–'} foot={letta('PRESCRITTORE') ? `entro 1 km · ${entro('PRESCRITTORE', 3000)} entro 3 km` : 'categoria non letta'} />
          <Kpi label="Attrattori" value={num(entro('ATTRATTORE', 1000))} foot={`entro 1 km · ${entro('ATTRATTORE', 3000)} entro 3 km`} />
          <Kpi label="Concorrenti" value={num(entro('CONCORRENTE', 1000))} foot={`entro 1 km · ${entro('CONCORRENTE', 3000)} entro 3 km`} />
        </div>
        {u.dettagli && !u.dettagli.completa && u.dettagli.luoghi > 0 && <div className="alert info" style={{ marginBottom: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ flex: 1, minWidth: 260 }}>Conteggi e distanze sono in archivio. Nomi e contatti sono di Google: si leggono al momento e non si conservano.</span>
          <button className="btn sm" disabled={leggo} onClick={leggi}>{leggo ? 'Leggo da Google…' : `Leggi nomi e contatti da Google (circa ${num(u.n_chiamate || 0)} chiamate)`}</button>{errDett && <span className="small">{errDett}</span>}
        </div>}
        <div className="grid g2" style={{ alignItems: 'start' }}>
          {B2C.map(([c, titolo, sotto]) => { const l = luoghi.filter((x) => x.categoria === c).slice(0, 40); return (
            <Card key={c} title={`${titolo} (${luoghi.filter((x) => x.categoria === c).length})`} flush>
              {!l.length ? <Empty>{letta(c) ? 'Nessuno nel raggio' : 'Categoria non letta nell\'ultima rilevazione'}</Empty> : <div className="table-wrap" style={{ maxHeight: 460 }}><table className="t">
                <thead><tr><th>Nome</th><th className="num">Distanza</th><th>Contatti</th></tr></thead>
                <tbody>{l.map((x) => <tr key={x.id}><td><div className="strong">{x.nome || <span className="muted" style={{ fontWeight: 400 }}>{String(x.sottocategoria).replace(/_/g, ' ')} · da leggere</span>}</div><div className="small muted">{x.indirizzo}</div></td><td className="num">{km(x.distanza_m)}</td>
                  <td className="small">{x.telefono && <div>{x.telefono}</div>}{x.sito && <div><a href={x.sito} target="_blank" rel="noreferrer">sito</a></div>}{x.novita === 'NUOVO' && <Badge tone="green">nuovo</Badge>}</td></tr>)}</tbody>
              </table></div>}
              <div className="small muted" style={{ padding: '8px 12px' }}>{sotto}.</div>
            </Card>); })}
        </div>
        <div className="row" style={{ marginTop: 14, gap: 8 }}><Link className="btn ghost" to={`${base}/intorno/${u.id}`}>Apri la rilevazione completa con la mappa</Link><Link className="btn ghost" to={`${base}/rete/valuta`}>Valuta un indirizzo vicino</Link></div>
      </>}
    </div>
  );
}
