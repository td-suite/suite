// Business Hub v0.99.86 · Analisi › Previsioni e conversione: quanti account passano da una fase alla successiva e in quanto tempo,
// e quanto vale la pipeline pesata per la probabilità di firma, per fase, per mese di firma attesa e per owner. Le probabilità vengono
// dallo storico delle fasi; dove i casi sono meno di cinque vale la probabilità di riferimento, e la pagina lo dichiara.
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { BASE } from '../api.js';
import { useLinea } from '../components/Hubbar.jsx';
import { useApi, Loading, ErrorBox, Card, Badge, Empty, Kpi } from '../components/ui.jsx';
import { LINEE, FASI, eurK, itDate, num } from '../format.js';

const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const mese = (mk) => `${MESI[Number(mk.slice(5, 7)) - 1]} ${mk.slice(0, 4)}`;
const pct = (p) => (p == null ? '–' : `${num(Math.round(p * 1000) / 10)}%`);
const FONTE = { STORICO: ['green', 'dallo storico'], MISTA: ['amber', 'storico e riferimento'], RIFERIMENTO: ['grey', 'di riferimento'] };

export default function Previsioni() {
  const nav = useNavigate();
  const linea = useLinea() || 'SRV';
  const q = useApi(`/hub/analisi?linea=${linea}`, [linea]);
  const d = q.data;
  if (q.error) return <div className="page"><ErrorBox error={q.error} /></div>;
  if (!d) return <div className="page"><Loading /></div>;
  const maxMese = Math.max(1, ...d.per_mese.map((m) => m.pesato), d.oltre.pesato);
  return (
    <div className="page">
      <div className="page-head"><div><h1>Previsioni e conversione · {LINEE[linea].label}</h1><div className="sub">La pipeline pesata per la probabilità di arrivare alla firma, e i passaggi tra le fasi con i loro tempi. I valori sono il fatturato FY atteso delle schede.</div></div></div>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi accent label="Pipeline pesata" value={eurK(d.totale.pesato)} foot={`${d.totale.n} account aperti · ${eurK(d.totale.valore)} dichiarati`} />
        <Kpi label="Firmati, in avvio" value={eurK(d.totale.firmati_in_avvio)} foot="contratto firmato, cliente non ancora attivo" />
        <Kpi label="Clienti attivi" value={eurK(d.attivi.valore)} foot={`${d.attivi.n} clienti · fatturato FY atteso`} />
        <Kpi label="Senza valore" value={d.totale.senza_valore} foot="account aperti senza fatturato atteso: non entrano nella previsione" />
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="Conversione tra le fasi" flush>
          <table className="t"><thead><tr><th>Passaggio</th><th className="num">Entrati</th><th className="num">Passati</th><th className="num">In corso</th><th className="num">Fermi</th><th className="num">Conversione</th><th className="num">Tempo mediano</th></tr></thead><tbody>
            {d.conversione.map((c) => <tr key={c.da}><td>{FASI[c.da].label} → {FASI[c.a].label}</td><td className="num">{c.raggiunta}</td><td className="num">{c.passati}</td><td className="num">{c.in_corso}</td><td className="num">{c.fermi}</td>
              <td className="num strong">{pct(c.tasso)}{!c.affidabile && c.tasso != null && <div className="small muted">pochi casi</div>}</td><td className="num">{c.giorni_mediana != null ? `${c.giorni_mediana} giorni` : '–'}</td></tr>)}
          </tbody></table>
          <div className="small muted" style={{ padding: '8px 12px' }}>Entrati = account che hanno raggiunto la fase. In corso = ancora nella fase da meno del tempo mediano: non contano contro. Con meno di {d.casi_minimi} casi la conversione non si usa per la previsione.</div>
        </Card>
        <Card title="Pipeline per fase" flush>
          <table className="t"><thead><tr><th>Fase</th><th className="num">Account</th><th className="num">Dichiarato</th><th className="num">Probabilità di firma</th><th className="num">Pesato</th></tr></thead><tbody>
            {d.per_fase.map((f) => <tr key={f.fase} className="click" onClick={() => nav(`${BASE}/account?linea=${linea}&fase=${f.fase}`)}><td>{FASI[f.fase].label}</td><td className="num">{f.n}</td><td className="num">{eurK(f.valore)}</td>
              <td className="num">{pct(f.probabilita)} <Badge tone={FONTE[f.fonte][0]}>{FONTE[f.fonte][1]}</Badge></td><td className="num strong">{eurK(f.pesato)}</td></tr>)}
          </tbody></table>
          <div className="small muted" style={{ padding: '8px 12px' }}>Probabilità di riferimento, usate dove lo storico non basta: {Object.entries(d.riferimento).filter(([k]) => Number(k) < 6).map(([k, v]) => `${FASI[k].short || FASI[k].label} ${Math.round(v * 100)}%`).join(' · ')}.</div>
        </Card>
      </div>

      <div className="grid g2" style={{ alignItems: 'start', marginTop: 16 }}>
        <Card title="Firme attese nei prossimi sei mesi (valore pesato)">
          <div className="barre" style={{ height: 130 }}>{[...d.per_mese, { mese: null, ...d.oltre }].map((m) => <div key={m.mese || 'oltre'} title={`${m.mese ? mese(m.mese) : 'oltre'}: ${eurK(m.pesato)} pesati su ${eurK(m.valore)} · ${m.n} account`}>
            <span className="strong" style={{ marginBottom: 3 }}>{m.pesato ? eurK(m.pesato) : ''}</span><i style={{ height: `${Math.round((m.pesato / maxMese) * 100)}%`, opacity: m.mese ? 1 : 0.45 }} /><span>{m.mese ? mese(m.mese).slice(0, 3) : 'oltre'}</span></div>)}</div>
          <div className="small muted" style={{ marginTop: 8 }}>Il mese è quello in cui la firma è attesa: oggi più i tempi mediani dei passaggi che mancano, tolti i giorni già passati nella fase.</div>
        </Card>
        <Card title="Per owner" flush>
          {d.per_owner.length ? <table className="t"><thead><tr><th>Owner</th><th className="num">Account</th><th className="num">Dichiarato</th><th className="num">Pesato</th></tr></thead><tbody>
            {d.per_owner.map((o) => <tr key={o.owner}><td>{o.owner}</td><td className="num">{o.n}</td><td className="num">{eurK(o.valore)}</td><td className="num strong">{eurK(o.pesato)}</td></tr>)}
          </tbody></table> : <Empty>Nessun account aperto</Empty>}
        </Card>
      </div>

      <Card title={`Account aperti (${d.righe.length})`} flush className="mt">
        {d.righe.length ? <div className="table-wrap" style={{ maxHeight: 460 }}><table className="t"><thead><tr><th>Account</th><th>Fase</th><th>Owner</th><th className="num">Dichiarato</th><th className="num">Probabilità</th><th className="num">Pesato</th><th>Firma attesa</th></tr></thead><tbody>
          {d.righe.map((r) => <tr key={r.id} className="click" onClick={() => nav(`${BASE}/account/${r.id}`)}><td className="strong">{r.org_name}</td><td><Badge tone={FASI[r.fase].tone}>{FASI[r.fase].label}</Badge></td><td className="small">{r.owner_name || <span className="muted">da assegnare</span>}</td>
            <td className="num">{r.senza_valore ? <Badge tone="amber">manca</Badge> : eurK(r.valore)}</td><td className="num">{pct(r.probabilita)}</td><td className="num strong">{eurK(r.valore_pesato)}</td><td className="small">{r.fase === 6 ? 'firmato' : itDate(r.firma_attesa)}</td></tr>)}
        </tbody></table></div> : <Empty>Nessun account in pipeline su questa linea</Empty>}
      </Card>
    </div>
  );
}
