// Retail · Andamento · Incassi B2C (v0.99.87, CEO 17/12/2026: "Per ora da Cash Management e TuoTempo, che sono già nella Suite").
// Consuntivo B2C per sede dagli incassi dei rendiconti di cassa chiusi (netto bolli), con il budget di sede sul mese e, accanto, ciò che
// TuoTempo dà per sede (prima disponibilità, prestazioni prenotabili). Fonte: GET /api/retail/incassi. Non sostituisce le vendite: le anticipa.
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi, Card, Loading, ErrorBox, Empty, Badge } from '../components/ui.jsx';
import { PeriodoSelect, periodoQuery, periodoIniziale, intervallo, VarPct } from '../components/fonte.jsx';
import { SiteSelect } from '../components/filters.jsx';
import { qs, base } from '../api.js';
import { eur0, num, itDate, today, monthLabel } from '../format.js';

const p1 = (v) => (v == null ? '–' : `${Number(v).toLocaleString('it-IT', { maximumFractionDigits: 1 })}%`);
const gg = (v) => (v == null ? '–' : `${Number(v).toLocaleString('it-IT', { maximumFractionDigits: 1 })} gg`);

function Barre({ righe, chiave, valore, etichetta, altezza = 96 }) {
  const max = Math.max(1, ...righe.map((x) => Number(x[valore]) || 0));
  return (
    <div style={{ padding: '12px 12px 8px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: altezza }}>
        {righe.map((x) => <span key={x[chiave]} title={`${etichetta(x)}: ${eur0(x[valore])}`} style={{ flex: 1, minWidth: 0, height: `${Math.max(x[valore] ? 3 : 1, (Number(x[valore] || 0) / max) * 100)}%`, borderRadius: '2px 2px 0 0', background: 'color-mix(in srgb, var(--blue) 65%, transparent)' }} />)}
      </div>
      <div className="small muted" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}><span>{etichetta(righe[0])}</span><span>massimo {eur0(max)}</span><span>{etichetta(righe[righe.length - 1])}</span></div>
    </div>
  );
}

export default function Incassi() {
  const oggi = today();
  const [p, setP] = useState(periodoIniziale(oggi, 'mese'));
  const [site, setSite] = useState('');
  const q = useApi(`/incassi${qs({ periodo: periodoQuery(p), site_id: site })}`, [p.tipo, p.mese, p.trimestre, p.anno, site]);
  const d = q.data; const t = d?.totale;
  const conBudget = Boolean(d?.budget_mese && d.per_sede.some((s) => s.budget));
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Incassi B2C</h1><div className="sub">Quanto incassa ogni sede, giorno per giorno: rendiconti di cassa chiusi in Cash Management, al netto dei bolli. È il consuntivo B2C della rete finché le vendite del gestionale non sono collegate. Accanto, per sede, la prima disponibilità e le prestazioni prenotabili di TuoTempo.</div></div>
        <div className="row"><Link className="btn ghost" to="/cash">Cash Management</Link><Link className="btn ghost" to={`${base}/b2c/prenotazioni`}>TuoTempo</Link></div>
      </div>
      <div className="filters"><PeriodoSelect value={p} onChange={setP} oggi={oggi} /><SiteSelect value={site} onChange={setSite} /><div className="spacer" />{d && <div className="small muted" style={{ alignSelf: 'center' }}>{intervallo(d.periodo)}{d.periodo.troncato ? ' (fino a oggi)' : ''} · periodo prima {intervallo(d.periodo.prima)}</div>}</div>
      <ErrorBox error={q.error} />
      {!d ? <Loading /> : !d.disponibile ? <Card><Empty>Incassi non disponibili. {d.nota}</Empty></Card> : <>
        <div className="grid g4" style={{ marginBottom: 16 }}>
          <div className="card kpi accent" data-testid="kpi-incassi"><div className="lbl">Incassi netti</div><div className="val">{eur0(t.netto)}</div><div className="delta"><VarPct v={t.var_prima} /> <span className="muted">vs periodo prima ({eur0(d.prima.netto)})</span></div></div>
          <div className="card kpi"><div className="lbl">{conBudget ? `Budget${d.budget_pro_rata ? ' pro rata' : ''}` : 'Anno prima'}</div><div className="val">{conBudget ? eur0(t.budget) : d.anno_prima.rendiconti ? eur0(d.anno_prima.netto) : '–'}</div><div className="delta">{conBudget ? <><VarPct v={t.var_budget} /> <span className="muted">incassi sul budget di sede{d.budget_pro_rata ? ` (${p1(d.budget_pro_rata)} del mese)` : ''}</span></> : d.anno_prima.rendiconti ? <><VarPct v={t.var_anno_prima} /> <span className="muted">stesso periodo</span></> : <span className="muted">nessun rendiconto nello stesso periodo</span>}</div></div>
          <div className="card kpi"><div className="lbl">Media per giorno di apertura</div><div className="val">{t.media_giorno == null ? '–' : eur0(t.media_giorno)}</div><div className="delta"><span className="muted">{num(t.giorni)} giorni con incasso · {num(t.rendiconti)} rendiconti</span></div></div>
          <div className="card kpi"><div className="lbl">Forma di pagamento</div><div className="val">{t.quota_pos == null ? '–' : `POS ${p1(t.quota_pos)}`}</div><div className="delta"><span className="muted">contanti {p1(t.quota_contanti)} · bonifici {p1(t.quota_bonifici)} · bolli tolti {eur0(t.bolli)}</span></div></div>
        </div>
        <Card title="Per sede" flush actions={<span className="small muted">TuoTempo al {d.tuotempo.ultimo_giorno ? itDate(d.tuotempo.ultimo_giorno) : '–'}: mediana di rete {gg(d.tuotempo.attesa_mediana)}</span>}>
          <table className="t" data-testid="incassi-sede">
            <thead><tr><th>Sede</th><th className="num">Incassi netti</th><th className="num">Quota</th><th className="num">Δ periodo prima</th>{conBudget && <><th className="num">Budget</th><th className="num">Δ budget</th></>}<th className="num">Giorni</th><th className="num">Media giorno</th><th className="num">POS</th><th className="num">Contanti</th><th className="num">Bonifici</th><th className="num">Prima disp.</th><th className="num">Prenotabili</th></tr></thead>
            <tbody>
              {d.per_sede.map((s) => <tr key={s.site_id} className={s.rendiconti ? '' : 'muted'}>
                <td><Link className="strong" to={`${base}/b2c/sedi/${s.site_id}`}>{s.sede}</Link>{!s.rendiconti && <div className="small muted">nessun rendiconto chiuso</div>}</td>
                <td className="num strong">{eur0(s.netto)}</td><td className="num">{p1(s.quota)}</td><td className="num"><VarPct v={s.var_prima} /></td>
                {conBudget && <><td className="num">{s.budget ? eur0(s.budget) : '–'}</td><td className="num"><VarPct v={s.var_budget} /></td></>}
                <td className="num">{num(s.giorni)}</td><td className="num">{s.media_giorno == null ? '–' : eur0(s.media_giorno)}</td>
                <td className="num">{eur0(s.pos)}</td><td className="num">{eur0(s.contanti)}</td><td className="num">{eur0(s.bonifici)}</td>
                <td className="num">{gg(s.tt_attesa)}</td><td className="num">{s.tt_prestazioni == null ? '–' : num(s.tt_prestazioni)}</td></tr>)}
              <tr style={{ borderTop: '2px solid var(--line, #d8dee6)', fontWeight: 600 }}><td className="strong">Totale</td><td className="num strong">{eur0(t.netto)}</td><td className="num">100%</td><td className="num"><VarPct v={t.var_prima} /></td>{conBudget && <><td className="num">{eur0(t.budget)}</td><td className="num"><VarPct v={t.var_budget} /></td></>}<td className="num">{num(t.giorni)}</td><td className="num">{t.media_giorno == null ? '–' : eur0(t.media_giorno)}</td><td className="num">{eur0(t.pos)}</td><td className="num">{eur0(t.contanti)}</td><td className="num">{eur0(t.bonifici)}</td><td className="num">{gg(d.tuotempo.attesa_mediana)}</td><td className="num">{num(d.tuotempo.prestazioni)}</td></tr>
            </tbody>
          </table>
          <div className="small muted" style={{ padding: 12 }}>Prima disp. = mediana dei giorni alla prima disponibilità delle prestazioni che TuoTempo attribuisce alla sede; Prenotabili = prestazioni con una disponibilità. {d.tuotempo.nota}.{d.sedi_senza_rendiconti.length ? ` Sedi senza rendiconti chiusi nel periodo: ${d.sedi_senza_rendiconti.join(', ')}.` : ''}</div>
        </Card>
        <div className="grid g2" style={{ marginTop: 16 }}>
          <Card title="Andamento giornaliero" flush>{d.giornaliero.length ? <Barre righe={d.giornaliero} chiave="giorno" valore="netto" etichetta={(x) => `${x.giorno.slice(8, 10)}/${x.giorno.slice(5, 7)}`} /> : <Empty>Nessun incasso nel periodo</Empty>}</Card>
          <Card title="Ultimi mesi" flush>
            {d.mensile.length ? <table className="t" data-testid="incassi-mesi"><thead><tr><th>Mese</th><th className="num">Incassi netti</th><th className="num">Giorni</th><th className="num">Media giorno</th><th className="num">Sedi</th></tr></thead>
              <tbody>{[...d.mensile].reverse().slice(0, 13).map((m) => <tr key={m.mese}><td>{monthLabel(m.mese)}</td><td className="num strong">{eur0(m.netto)}</td><td className="num">{num(m.giorni)}</td><td className="num">{m.media_giorno == null ? '–' : eur0(m.media_giorno)}</td><td className="num">{num(m.sedi)}</td></tr>)}</tbody></table> : <Empty>Nessun rendiconto chiuso</Empty>}
          </Card>
        </div>
        <div className="grid g2" style={{ marginTop: 16 }}>
          <Card title="Per giorno della settimana" flush>
            <table className="t"><thead><tr><th>Giorno</th><th className="num">Giorni</th><th className="num">Incassi netti</th><th className="num">Media</th></tr></thead>
              <tbody>{d.settimana.filter((x) => x.giorni).map((x) => <tr key={x.giorno}><td>{x.giorno}</td><td className="num">{num(x.giorni)}</td><td className="num">{eur0(x.netto)}</td><td className="num strong">{eur0(x.media)}</td></tr>)}</tbody></table>
          </Card>
          <Card title="Cosa c'è e cosa manca">
            {d.canali.length > 0 && <div style={{ marginBottom: 10 }}><div className="strong">Canali digitali registrati in Cash (fuori dai rendiconti, non sommati)</div>{d.canali.map((c) => <div key={c.canale} className="small">{c.canale}: {eur0(c.lordo)} · {num(c.movimenti)} movimenti</div>)}</div>}
            <div className="small"><Badge tone="green">c'è</Badge> incassi per sede, giorno e forma di pagamento; budget di sede; prima disponibilità e prestazioni prenotabili di TuoTempo.</div>
            <div className="small" style={{ marginTop: 6 }}><Badge tone="grey">manca</Badge> prestazioni vendute, clienti, scontrino medio, margine per prestazione; numero delle prenotazioni online.</div>
            <ul className="small muted" style={{ margin: '10px 0 0', paddingLeft: 18 }}>{d.limiti.map((x) => <li key={x}>{x}</li>)}</ul>
          </Card>
        </div>
      </>}
    </div>
  );
}
