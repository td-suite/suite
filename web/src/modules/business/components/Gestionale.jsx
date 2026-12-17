// Business Hub v0.99.85 · scheda "Gestionale" dell'account Service e Medicina del Lavoro: tutto ciò che StudioLab/Synclab sa del
// cliente, dai cinque insiemi della Data API (clienti, esami, listini, accettazioni, documenti), letto dalla copia della Suite.
// Anagrafica nel gestionale e differenze con quella della Suite, andamento di 24 mesi, tempi di refertazione, esami più richiesti,
// documenti emessi, quando è stato aggiornato ogni insieme. "Aggiorna adesso" chiede subito le novità al gestionale; "Scarica XLSX"
// porta tutto in un file. Nessun numero ricalcolato a mano: le regole sono quelle della produzione erogata (lib/synclab/letture.js).
import React, { useState } from 'react';
import { api, API_BASE } from '../api.js';
import { useApi, Card, Badge, Loading, ErrorBox, Empty, Kpi, useToast } from './ui.jsx';
import { eur, eurK, num, itDate, itDateTime } from '../format.js';

const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const meseBreve = (mk) => `${MESI[Number(mk.slice(5, 7)) - 1]} ${mk.slice(2, 4)}`;
const ore = (h) => (h == null ? '–' : h < 48 ? `${num(h)} ore` : `${num(Math.round((h / 24) * 10) / 10)} giorni`);

export default function Gestionale({ a }) {
  const toast = useToast();
  const q = useApi(`/hub/accounts/${a.id}/gestionale`, [a.id]);
  const [busy, setBusy] = useState(false);
  const d = q.data;
  if (q.error) return <div style={{ marginTop: 14 }}><ErrorBox error={q.error} /></div>;
  if (!d) return <Loading text="Lettura dei dati del gestionale…" />;
  if (!d.disponibile || !d.abbinato) return <Card title="Gestionale di laboratorio" className="mt"><Empty>{d.motivo}</Empty></Card>;
  const aggiorna = async () => {
    setBusy(true);
    try { const r = await api.post(`/hub/accounts/${a.id}/gestionale/aggiorna`, {}); toast(r.avviato ? 'Aggiornamento avviato: ricarico tra poco' : 'Un aggiornamento è già in corso'); setTimeout(() => { q.reload(); setBusy(false); }, 12000); }
    catch (e) { toast(e.message, 'err'); setBusy(false); }
  };
  const and = d.andamento;
  const max = Math.max(1, ...and.map((m) => Number(m.valore || 0)));
  const ultimoTempo = [...d.tempi].reverse().find((t) => t.ore_mediana != null) || null;
  const agg = d.aggiornamento;
  return (
    <div style={{ marginTop: 14 }}>
      {d.avvisi.map((x, i) => <div key={i} className={`alert small ${x.tono === 'red' ? 'err' : x.tono === 'amber' ? 'warn' : 'info'}`} style={{ marginBottom: 8 }}>{x.testo}</div>)}
      <div className="row" style={{ justifyContent: 'space-between', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <div className="small muted" data-testid="gestionale-aggiornato">
          Dati aggiornati: {['requests', 'invoices', 'clients', 'price-lists', 'exams'].filter((k) => agg[k]).map((k) => `${agg[k].nome.toLowerCase()} ${agg[k].alle ? itDateTime(agg[k].alle) : 'mai'}`).join(' · ')}
          {d.intraday_minuti ? `. Di giorno le accettazioni si aggiornano ogni ${d.intraday_minuti} minuti, gli altri dati ogni ${Math.max(d.intraday_minuti * 3, 180) / 60} ore.` : '.'}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn sm ghost" disabled={busy || d.in_corso} onClick={aggiorna}>{busy || d.in_corso ? 'Aggiornamento in corso…' : 'Aggiorna adesso'}</button>
          <a className="btn sm" href={`${API_BASE}/hub/accounts/${a.id}/gestionale.xlsx`}>Scarica XLSX</a>
        </div>
      </div>

      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi accent label="Produzione del periodo" value={eurK(d.totale?.valore)} foot={`${num(d.totale?.accettazioni || 0)} accettazioni · ${num(d.totale?.esami || 0)} esami in ${and.length} mesi`} />
        <Kpi label="Accettazioni, ultimi 30 giorni" value={num(d.mix?.ultimi_30 || 0)} foot={d.mix?.variazione_30 == null ? 'nessun confronto' : `${d.mix.variazione_30 > 0 ? '+' : ''}${d.mix.variazione_30}% sui 30 giorni precedenti (${d.mix.precedenti_30})`} />
        <Kpi label="Ultima accettazione" value={d.mix?.ultima ? itDate(d.mix.ultima) : '–'} foot={d.mix?.giorni_senza != null ? `${d.mix.giorni_senza} giorni fa · prima il ${itDate(d.mix.prima)}` : 'nessuna accettazione'} />
        <Kpi label="Tempo di refertazione" value={ultimoTempo ? ore(ultimoTempo.ore_mediana) : '–'} foot={ultimoTempo ? `mediana di ${meseBreve(ultimoTempo.mese)} · 9 su 10 entro ${ore(ultimoTempo.ore_p90)}` : 'nessun referto nel periodo'} />
      </div>

      <Card title={`Produzione mensile (${meseBreve(and[0].mese)} – ${meseBreve(and[and.length - 1].mese)})`} className="mb">
        <div className="barre" role="img" aria-label="Produzione mensile">{and.map((m) => <div key={m.mese} title={`${meseBreve(m.mese)}: ${eur(m.valore)} · ${m.accettazioni || 0} accettazioni · ${m.esami || 0} esami`}><i style={{ height: `${Math.round((Number(m.valore || 0) / max) * 100)}%` }} /><span>{meseBreve(m.mese).slice(0, 3)}</span></div>)}</div>
        <div className="small muted" style={{ marginTop: 8 }}>{d.fonte}</div>
      </Card>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="Anagrafica nel gestionale" flush>
          <table className="t"><tbody>
            {d.clients.map((c) => (<React.Fragment key={c.client_id}>
              <tr><td className="muted" style={{ width: 170 }}>Cliente</td><td><span className="mono strong">{c.client_code}</span> {c.legal_name} {c.active === false ? <Badge tone="amber">non attivo</Badge> : <Badge tone="green">attivo</Badge>}</td></tr>
              <tr><td className="muted">Partita IVA · codice fiscale</td><td>{[c.vat_number, c.fiscal_code].filter(Boolean).join(' · ') || '–'}</td></tr>
              <tr><td className="muted">Indirizzo</td><td>{[c.address, c.postal_code, c.city, c.province && `(${c.province})`].filter(Boolean).join(' ') || '–'}</td></tr>
              <tr><td className="muted">Telefoni</td><td>{[c.phone1, c.phone2].filter(Boolean).join(' · ') || '–'}</td></tr>
              <tr><td className="muted">Email</td><td>{c.email || '–'}</td></tr>
              <tr><td className="muted">Email per le fatture</td><td>{c.invoice_email || <span className="muted">non indicata</span>}</td></tr>
              <tr><td className="muted">Email per le non conformità</td><td>{c.non_conformity_email || <span className="muted">non indicata</span>}</td></tr>
              <tr><td className="muted">Listino</td><td>{c.listino_base ? `${c.listino_base} (${num(c.listino_righe)} righe)` : <Badge tone="amber">nessuno</Badge>}{c.listino_extra ? <div className="small muted">extra: {c.listino_extra}</div> : null}</td></tr>
              {c.site_description && <tr><td className="muted">Sede nel gestionale</td><td>{[c.site_description, c.site_address, c.site_city].filter(Boolean).join(' · ')}</td></tr>}
            </React.Fragment>))}
          </tbody></table>
          {d.anagrafica.differenze.length > 0 && <>
            <div className="small strong" style={{ padding: '10px 12px 4px' }}>Diverso dall'anagrafica della Suite</div>
            <table className="t"><thead><tr><th>Dato</th><th>Suite</th><th>Gestionale</th></tr></thead><tbody>
              {d.anagrafica.differenze.map((x) => <tr key={x.campo}><td>{x.campo}</td><td>{x.suite || <Badge tone="amber">manca</Badge>}</td><td>{x.gestionale}</td></tr>)}
            </tbody></table>
            <div className="small muted" style={{ padding: '8px 12px' }}>L'anagrafica della Suite si corregge in Amministrazione › Legal entity; quella del gestionale in StudioLab.</div>
          </>}
        </Card>

        <Card title="Tempi di refertazione (ultimi 12 mesi)" flush>
          {d.tempi.length ? <table className="t"><thead><tr><th>Mese</th><th className="num">Accettazioni</th><th className="num">Refertate</th><th className="num">Mediana</th><th className="num">9 su 10 entro</th></tr></thead><tbody>
            {d.tempi.map((t) => <tr key={t.mese}><td>{meseBreve(t.mese)}</td><td className="num">{num(t.accettazioni)}</td><td className="num">{num(t.refertate)}</td><td className="num strong">{ore(t.ore_mediana)}</td><td className="num">{ore(t.ore_p90)}</td></tr>)}
          </tbody></table> : <Empty>Nessuna accettazione negli ultimi 12 mesi</Empty>}
          <div className="small muted" style={{ padding: '8px 12px' }}>Dalla registrazione dell'accettazione al referto, ore di calendario.{d.mix?.medicina_lavoro ? ` ${num(d.mix.medicina_lavoro)} accettazioni di medicina del lavoro sul totale.` : ''}</div>
        </Card>
      </div>

      <div className="grid g2" style={{ alignItems: 'start', marginTop: 16 }}>
        <Card title="Esami più richiesti" flush>
          {d.esami.length ? <table className="t"><thead><tr><th>Esame</th><th className="num">Esami</th><th className="num">Valore</th><th className="num">Prezzo medio</th></tr></thead><tbody>
            {d.esami.map((e) => <tr key={e.codice}><td><span className="mono">{e.codice}</span> {e.descrizione}</td><td className="num">{num(e.esami)}</td><td className="num">{eur(e.valore)}</td><td className="num">{eur(e.prezzo_medio)}</td></tr>)}
          </tbody></table> : <Empty>Nessun esame nel periodo</Empty>}
        </Card>
        <Card title={`Documenti emessi (${d.documenti.length})`} flush>
          {d.documenti.length ? <div className="table-wrap" style={{ maxHeight: 420 }}><table className="t"><thead><tr><th>Numero</th><th>Data</th><th>Tipo</th><th className="num">Netto</th><th className="num">Totale</th></tr></thead><tbody>
            {d.documenti.map((x) => <tr key={x.id}><td className="mono">{x.invoice_number}</td><td>{itDate(String(x.date).slice(0, 10))}</td><td className="small">{x.classe || x.document_type}</td><td className="num">{eur(x.contributo)}</td><td className="num">{eur(x.total)}</td></tr>)}
          </tbody></table></div> : <Empty>Nessun documento nel periodo</Empty>}
        </Card>
      </div>
    </div>
  );
}
