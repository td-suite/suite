// Finance Management · Conti e tesoreria · Riconciliazione (v0.99.90): ogni movimento del conto è chiuso (spiegato da un documento
// della Suite o classificato), proposto (la Suite suggerisce, si conferma) o aperto. Scrivono Finance Support e gli amministratori.
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApi, useToast, Card, Kpi, Badge, Modal, Field, Loading, ErrorBox } from '../components/ui.jsx';
import { eur, itDate, today } from '../format.js';
import { base } from '../paths.js';

const giorniFa = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const PERIODI = [[30, 'Ultimi 30 giorni'], [60, 'Ultimi 60 giorni'], [90, 'Ultimi 90 giorni'], [180, 'Ultimi 6 mesi']];
const LINK = { ISTANZA: (id) => `${base}/istanze/${id}`, SCADENZA: () => `${base}/scadenziario` };

function Chiudi({ m, categorie: tutte, crediti, onClose }) {
  const categorie = crediti ? tutte.filter((c) => c.chiave !== 'INCASSO_CLIENTI') : tutte;
  const toast = useToast();
  const sedi = useApi('/controllo/sedi');
  const entra = m.importo > 0;
  const adatte = categorie.filter((c) => c.segno === 0 || (c.segno > 0) === entra);
  const [f, setF] = useState({ categoria: (m.proposta && !m.proposta.in_crediti ? m.proposta.categoria : (m.altre || [])[0]?.categoria) || m.categoria || '', site_id: m.site_id || m.proposta?.site_id || '', nota: m.nota && m.come === 'MANUALE' ? m.nota : '' });
  const [busy, setBusy] = useState(false);
  const salva = async () => {
    setBusy(true);
    try {
      const usaProposta = m.proposta && m.proposta.categoria === f.categoria;
      await api.post(`/tesoreria/movimenti/${m.id}/chiudi`, { categoria: f.categoria, site_id: f.site_id ? Number(f.site_id) : null, nota: f.nota || null, rif_tipo: usaProposta ? m.proposta.rif_tipo : null, rif_id: usaProposta ? m.proposta.rif_id : null });
      toast('Movimento chiuso'); onClose(true);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={`${entra ? 'Entrata' : 'Uscita'} del ${itDate(m.data)} · ${eur(Math.abs(m.importo))}`} onClose={() => onClose(false)} footer={<><button className="btn ghost" onClick={() => onClose(false)}>Annulla</button><button className="btn" disabled={!f.categoria || busy} onClick={salva}>Chiudi il movimento</button></>}>
      <p className="small" style={{ marginTop: 0 }}><span className="strong">{m.controparte || 'Controparte non indicata'}</span><br /><span className="muted">{m.causale || 'Nessuna causale'}</span></p>
      {m.proposta && <div className="alert info small" style={{ marginBottom: 10 }}>Proposta della Suite: {m.proposta.per}</div>}
      {crediti && entra && <div className="small muted" style={{ marginBottom: 10 }}>Se è il pagamento di un cliente non classificarlo qui: abbinalo alle fatture nel <a href="/crediti/riconciliazione">Recupero Crediti</a>. Classificandolo qui esce dai bonifici da abbinare.</div>}
      <div className="form-grid">
        <Field label="Che cos'è"><select value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value })} aria-label="Categoria"><option value="">Scegli</option>{adatte.map((c) => <option key={c.chiave} value={c.chiave}>{c.label}</option>)}</select></Field>
        <Field label="Sede (facoltativa)"><select value={f.site_id} onChange={(e) => setF({ ...f, site_id: e.target.value })} aria-label="Sede"><option value="">Nessuna sede</option>{(sedi.data || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Nota" className="span2"><input value={f.nota} maxLength={500} onChange={(e) => setF({ ...f, nota: e.target.value })} placeholder="Facoltativa: a cosa si riferisce" /></Field>
      </div>
    </Modal>
  );
}

export default function Riconciliazione() {
  const toast = useToast();
  const [giorni, setGiorni] = useState(30);
  const [stato, setStato] = useState('DA_FARE');
  const [testo, setTesto] = useState('');
  const [sel, setSel] = useState(null);
  const da = giorniFa(giorni), a = today();
  const d = useApi(`/tesoreria/riconciliazione${qs({ da, a })}`, [giorni]);
  const x = d.data;
  const righe = useMemo(() => {
    if (!x) return [];
    const t = testo.trim().toLowerCase();
    return x.righe.filter((m) => (stato === 'TUTTI' || (stato === 'DA_FARE' ? m.stato !== 'CHIUSO' : m.stato === stato)) && (!t || `${m.controparte || ''} ${m.causale || ''} ${m.nota || ''}`.toLowerCase().includes(t)));
  }, [x, stato, testo]);
  const proposti = x ? x.righe.filter((m) => m.stato === 'PROPOSTO' && !m.proposta.in_crediti) : [];
  const confermaTutte = async () => {
    try { const r = await api.post('/tesoreria/conferma-proposte', { da, a, ids: proposti.map((m) => Number(m.id)) }); toast(`${r.confermati} proposte confermate`); d.reload(); } catch (e) { toast(e.message, 'err'); }
  };
  const conferma = async (m) => { try { await api.post('/tesoreria/conferma-proposte', { da, a, ids: [Number(m.id)] }); d.reload(); } catch (e) { toast(e.message, 'err'); } };
  const riapri = async (m) => { try { await api.post(`/tesoreria/movimenti/${m.id}/riapri`, {}); d.reload(); } catch (e) { toast(e.message, 'err'); } };
  const cat = (k) => x.categorie.find((c) => c.chiave === k)?.label || k;
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Riconciliazione dei conti</h1><div className="sub">Ogni movimento della banca deve avere una spiegazione: un'istanza, una scadenza, una fattura, un versamento di cassa, un incasso. Quello che resta aperto è il lavoro da fare.</div></div>
        <div className="row" style={{ flexWrap: 'nowrap', gap: 8 }}><select style={{ width: 'auto' }} value={giorni} onChange={(e) => setGiorni(Number(e.target.value))} aria-label="Periodo">{PERIODI.map(([g, l]) => <option key={g} value={g}>{l}</option>)}</select></div>
      </div>
      <ErrorBox error={d.error} />
      {!x && !d.error && <Loading />}
      {x && <>
        {!x.conti.length && <div className="alert warn" style={{ marginBottom: 16 }}><span>Nessun conto collegato: senza conti non ci sono movimenti da riconciliare. <Link to={`${base}/banca`}>Collega un conto</Link></span></div>}
        <div className="grid g4" style={{ marginBottom: 16 }} data-testid="ric-kpi">
          <Kpi accent label="Saldo dei conti oggi" value={x.conti.some((c) => c.saldo != null) ? eur(x.conti.reduce((s, c) => s + (c.saldo || 0), 0)) : 'n.d.'} foot={x.conti.map((c) => `${c.aspsp_name} ${c.iban}`).join(' · ') || 'nessun conto'} />
          <Kpi label="Chiusi" value={x.totali.chiusi.n} foot={`su ${x.totali.tutti.n} movimenti del periodo`} bar={x.totali.tutti.n ? x.totali.chiusi.n / x.totali.tutti.n : 0} />
          <Kpi label="Proposte da confermare" value={x.totali.proposti.n} foot={`entrate ${eur(x.totali.proposti.entrate)} · uscite ${eur(x.totali.proposti.uscite)}`} />
          <Kpi label="Senza spiegazione" value={x.totali.aperti.n} foot={`entrate ${eur(x.totali.aperti.entrate)} · uscite ${eur(x.totali.aperti.uscite)}`} />
        </div>
        <Card flush title="Movimenti" actions={<div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
          <div className="filtri-stato">{[['DA_FARE', 'Da fare'], ['PROPOSTO', 'Proposte'], ['APERTO', 'Aperti'], ['CHIUSO', 'Chiusi'], ['TUTTI', 'Tutti']].map(([k, l]) => <button key={k} className={stato === k ? 'on' : ''} onClick={() => setStato(k)}>{l}</button>)}</div>
          <input style={{ width: 200 }} value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="Cerca controparte o causale" aria-label="Cerca" />
          {x.puo_scrivere && proposti.length > 0 && <button className="btn sm" onClick={confermaTutte}>Conferma le {proposti.length} proposte</button>}
        </div>}>
          {righe.length ? (
            <table className="t" data-testid="ric-movimenti">
              <thead><tr><th className="data">Data</th><th>Controparte e causale</th><th className="num" style={{ width: 120 }}>Importo</th><th style={{ width: '30%' }}>Spiegazione</th><th style={{ width: 250 }} /></tr></thead>
              <tbody>{righe.slice(0, 400).map((m) => (
                <tr key={m.id}>
                  <td className="small mono data">{itDate(m.data)}</td>
                  <td className="small"><div className="strong">{m.controparte || <span className="muted">controparte non indicata</span>}</div><div className="muted" style={{ overflowWrap: 'anywhere' }}>{m.causale}</div></td>
                  <td className={`num strong ${m.importo < 0 ? '' : 'green'}`}>{eur(m.importo)}</td>
                  <td className="small">
                    {m.stato === 'CHIUSO' && <><Badge tone="green">{cat(m.categoria)}</Badge> {m.rif_tipo && LINK[m.rif_tipo] ? <Link to={LINK[m.rif_tipo](m.rif_id)}>{m.nota || 'apri'}</Link> : <span className="muted">{m.nota}</span>}{m.come === 'MANUALE' && m.da ? <div className="muted">chiuso da {m.da}</div> : null}</>}
                    {m.stato === 'PROPOSTO' && <><Badge tone="mauve">proposta</Badge> {cat(m.proposta.categoria)}<div className="muted">{m.proposta.per}</div></>}
                    {m.stato === 'APERTO' && <><Badge tone="red">senza spiegazione</Badge>{m.in_crediti ? <div className="muted">tra i bonifici da abbinare nel Recupero Crediti</div> : null}</>}
                  </td>
                  <td><div className="azioni-riga" style={{ justifyContent: 'flex-end' }}>
                    {m.in_crediti && <a className="btn sm" style={{ whiteSpace: 'nowrap' }} href="/crediti/riconciliazione" title="Gli incassi dei clienti si abbinano alle fatture nel Recupero Crediti">Abbina alle fatture</a>}
                    {x.puo_scrivere && m.stato === 'PROPOSTO' && !m.proposta.in_crediti && <button className="btn sm" onClick={() => conferma(m)}>Conferma</button>}
                    {x.puo_scrivere && m.stato !== 'CHIUSO' && <button className="btn sm ghost" onClick={() => setSel(m)}>{m.in_crediti ? 'Non è un cliente' : m.stato === 'PROPOSTO' ? 'Altro' : 'Classifica'}</button>}
                    {x.puo_scrivere && m.stato === 'CHIUSO' && m.come === 'MANUALE' && <button className="btn sm ghost" onClick={() => riapri(m)}>Riapri</button>}
                  </div></td>
                </tr>
              ))}</tbody>
            </table>
          ) : <div className="empty">{x.righe.length ? (stato === 'DA_FARE' ? 'Tutti i movimenti del periodo hanno una spiegazione.' : 'Nessun movimento con questo filtro.') : 'Nessun movimento contabilizzato nel periodo.'}</div>}
          {righe.length > 400 && <div className="small muted" style={{ padding: '8px 14px' }}>Mostrati i primi 400 movimenti su {righe.length}: restringi il periodo o cerca.</div>}
        </Card>
        {x.per_categoria.length > 0 && (
          <div style={{ marginTop: 16 }}><Card flush title="Dove sono andati e da dove sono venuti i soldi (movimenti chiusi)">
            <table className="t" data-testid="ric-categorie"><thead><tr><th>Categoria</th><th className="num">Movimenti</th><th className="num">Entrate</th><th className="num">Uscite</th></tr></thead>
              <tbody>{x.per_categoria.map((c) => <tr key={c.categoria}><td>{c.label}</td><td className="num">{c.n}</td><td className="num">{c.entrate ? eur(c.entrate) : ''}</td><td className="num">{c.uscite ? eur(c.uscite) : ''}</td></tr>)}</tbody></table>
          </Card></div>
        )}
        {x.crediti.attivo && <div className="alert info small" style={{ marginTop: 12 }}><span>Questa pagina e la <a href="/crediti/riconciliazione">Riconciliazione del Recupero Crediti</a> lavorano sugli stessi movimenti. Un'entrata abbinata alle fatture di un cliente lì è chiusa anche qui; un'entrata che qui classifichi come POS, versamento, giroconto o altro esce lì dai bonifici da abbinare.{x.crediti.da_abbinare ? ` Entrate ancora da abbinare alle fatture: ${x.crediti.da_abbinare}.` : ''}</span></div>}
        {(!x.fonti.ordini || !x.fonti.cash || !x.fonti.crediti) && <div className="small muted" style={{ marginTop: 10 }}>Fonti non attive, quindi non usate per le proposte: {[!x.fonti.ordini && 'fatture dei fornitori (Ordini e Magazzino)', !x.fonti.cash && 'versamenti di cassa (Cash Management)', !x.fonti.crediti && 'incassi dei clienti (Recupero Crediti)'].filter(Boolean).join(', ')}.</div>}
      </>}
      {sel && <Chiudi m={sel} categorie={x.categorie} crediti={x.crediti.attivo} onClose={(fatto) => { setSel(null); if (fatto) d.reload(); }} />}
    </div>
  );
}
