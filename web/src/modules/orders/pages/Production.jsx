import React, { useMemo, useRef, useState } from 'react';
import { api, qs, API_BASE } from '../api.js';
import { useAuth, isOps } from '../auth.jsx';
import { useApi, Field, Loading, Empty, Card, ErrorBox, Modal, Icon, Badge, useToast, StrutturaOptions } from '../components/ui.jsx';
import { monthLabel, currentMonth, dec, itDateTime } from '../format.js';

// Produzione mensile per struttura (StudioLab). v0.68.4: vista principale = pivot per ARTICOLO di magazzino dai campioni Synclab (etichetta
// → articolo, un campione = un contenitore); seconda scheda "Per esame" (esami × mesi, correlati ai materiali) com'era prima.
export default function Production() {
  const { user } = useAuth();
  const ops = isOps(user);
  const toast = useToast();
  const [sid, setSid] = useState('');
  const [scheda, setScheda] = useState('articoli');
  const [err, setErr] = useState(null);
  const [manual, setManual] = useState(null);
  const menu = useRef(null);
  const strutture = useApi(ops ? '/strutture' : null);
  const settings = useApi(ops ? '/settings' : null);
  const syn = useApi(ops ? '/production/synclab' : null);
  const [synBusy, setSynBusy] = useState(false);
  const aggiornaSynclab = async () => {
    setErr(null); setSynBusy(true);
    try { const r = await api.post('/production/synclab/aggiorna'); toast(`Produzione da Synclab: ${r.nuove} righe nuove, ${r.aggiornate} aggiornate, ${r.invariate} invariate${r.manuali_mantenute ? `, ${r.manuali_mantenute} lasciate alle righe manuali o importate` : ''}`); syn.reload(); reload(); piv.reload(); }
    catch (e) { setErr(e); } finally { setSynBusy(false); }
  };
  const target = ops ? sid : user.struttura_id;
  const { data, reload } = useApi(target ? `/production${qs({ struttura_id: ops ? sid : undefined, months: 6 })}` : null, [sid]);
  const cons = useApi(target ? `/stock/consumption${qs({ struttura_id: ops ? sid : undefined })}` : null, [sid, data]);
  const piv = useApi(target ? `/production/articoli${qs({ struttura_id: ops ? sid : undefined, months: 6 })}` : null, [sid, data]);
  const months = useMemo(() => [...new Set((data || []).map((r) => r.month.slice(0, 7)))].sort().reverse(), [data]);
  const exams = useMemo(() => { const m = new Map(); for (const r of data || []) { const e = m.get(r.exam_code) || { code: r.exam_code, name: r.exam_name, materials: r.materials, by: {} }; e.by[r.month.slice(0, 7)] = r; m.set(r.exam_code, e); } return [...m.values()].sort((a, b) => a.code.localeCompare(b.code)); }, [data]);
  const importFile = async (f) => {
    setErr(null);
    const fd = new FormData(); fd.append('file', f);
    try { const r = await api.upload('/production/import', fd); toast(`Importate ${r.rows} righe su ${r.months} mesi`); reload(); } catch (e) { setErr(e); }
  };
  const testSl = async () => { setErr(null); try { const r = await api.get('/production/studiolab/test'); toast(`ServiceNET risponde: ${JSON.stringify(r.whoami).slice(0, 120)}`); } catch (e) { setErr(e); } };
  const syncExams = async () => { setErr(null); try { const r = await api.post('/production/studiolab/sync-exams'); toast(`Catalogo esami sincronizzato: ${r.exams} esami`); } catch (e) { setErr(e); } };
  const sl = settings.data?.studiolab;
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Produzione{ops ? ' StudioLab' : ''}</h1><div className="sub">Campioni ed esami per mese, e il consumo di materiale che ne deriva</div></div>
        <div className="row">
          {ops && <Field label="Struttura"><select value={sid} onChange={(e) => setSid(e.target.value)} style={{ minWidth: 260 }}><option value="">Scegli…</option><StrutturaOptions strutture={strutture.data} filter={(s) => s.kind !== 'LAB'} /></select></Field>}
          {ops && <button className="btn" disabled={!syn.data?.disponibile || synBusy} title={syn.data && !syn.data.disponibile ? syn.data.motivo : 'Ricalcola la produzione di tutti i mesi presenti nella copia Synclab'} onClick={aggiornaSynclab}><Icon name="flask" size={16} />{synBusy ? 'Aggiornamento…' : 'Aggiorna da Synclab'}</button>}
          {ops && <details className="pr-menu" ref={menu}>
            <summary className="btn ghost">Altre azioni</summary>
            <div className="pr-menu-voci" onClick={() => menu.current?.removeAttribute('open')}>
              {sid && <button onClick={() => setManual({ month: currentMonth(), items: [{ examCode: '', examName: '', qty: '' }] })}><Icon name="plus" size={16} />Inserisci un mese a mano</button>}
              <label><Icon name="upload" size={16} />Importa da file<input type="file" accept=".csv,.xlsx" style={{ display: 'none' }} onChange={(e) => e.target.files[0] && importFile(e.target.files[0])} /></label>
              <a href={`${API_BASE}/production/import/template.xlsx`}><Icon name="download" size={16} />Scarica il modello del file</a>
              <button disabled={!sl?.configured} title={!sl?.configured ? 'STUDIOLAB_API_KEY non impostata nella Suite' : ''} onClick={testSl}><Icon name="link" size={16} />Prova ServiceNET</button>
              <button disabled={!sl?.configured} title={!sl?.configured ? 'STUDIOLAB_API_KEY non impostata nella Suite' : ''} onClick={syncExams}><Icon name="link" size={16} />Sincronizza catalogo esami</button>
            </div>
          </details>}
        </div>
      </div>
      <ErrorBox error={err} />
      {ops && <div className="pr-stato">
        <div className="pr-fonte"><div className="lbl">Copia Synclab</div><div className="val">{syn.data?.ultimo?.at ? itDateTime(syn.data.ultimo.at) : 'mai aggiornata'}</div><div className="foot">{syn.data?.ultimo?.at ? `${syn.data.ultimo.strutture} strutture${syn.data.ultimo.dal ? ` · ${monthLabel(syn.data.ultimo.dal)} – ${monthLabel(syn.data.ultimo.al)}` : ''}` : 'ricalcolo ogni ora'}</div></div>
        <div className="pr-fonte"><div className="lbl">Messaggi HL7</div><div className="val">{sl?.last_hl7_at ? itDateTime(sl.last_hl7_at) : 'nessuno'}</div><div className="foot">ultimo ricevuto</div></div>
        <div className="pr-fonte"><div className="lbl">File e inserimenti a mano</div><div className="val">prevalgono</div><div className="foot">Synclab non li sovrascrive</div></div>
        {syn.data?.client_senza_struttura > 0 && <div className="pr-fonte avviso"><div className="lbl">Client non abbinati</div><div className="val">{syn.data.client_senza_struttura}</div><div className="foot">produzione non contata</div></div>}
        {syn.data && !syn.data.disponibile && <div className="pr-fonte avviso"><div className="lbl">Synclab</div><div className="val">non disponibile</div><div className="foot">{syn.data.motivo}</div></div>}
        <details className="pr-regola"><summary>Come si calcola</summary><p>Per lo stesso mese ed esame una riga inserita a mano o importata da file vince sul conteggio di Synclab, che non la sovrascrive. Synclab conta le righe d'esame non cancellate delle accettazioni attive dei client abbinati a una struttura e ricalcola tutti i mesi, il mese in corso compreso, ogni ora e con "Aggiorna da Synclab".{syn.data?.client_senza_struttura ? ` I client Synclab con accettazioni non abbinati a una sede o Legal entity si abbinano in Amministrazione > Connettori > StudioLAB > Dati Synclab.` : ''}</p></details>
      </div>}
      {target && <div className="tabs" role="tablist">{[['articoli', 'Per articolo di magazzino'], ['esami', 'Per esame']].map(([k, l]) => <button key={k} role="tab" aria-selected={scheda === k} className={scheda === k ? 'on' : ''} onClick={() => setScheda(k)}>{l}</button>)}</div>}
      {!target ? <Card><Empty>Scegli una struttura</Empty></Card> : scheda === 'articoli' ? <PivotArticoli piv={piv.data} exportHref={`${API_BASE}/production/articoli.xlsx${qs({ struttura_id: ops ? sid : undefined, months: 6 })}`} ops={ops} /> : !data ? <Loading /> : (
        <div className="pr-due">
          <Esami exams={exams} months={months} />
          <Consumo cons={cons.data} />
        </div>
      )}
      {target && scheda === 'articoli' && <div style={{ marginTop: 14 }}><Consumo cons={cons.data} /></div>}
      {manual && (
        <Modal title="Inserimento manuale della produzione" onClose={() => setManual(null)} wide footer={<><button className="btn ghost" onClick={() => setManual(null)}>Annulla</button><button className="btn" onClick={async () => { setErr(null); try { await api.post('/production', { struttura_id: Number(sid), month: manual.month, items: manual.items.filter((i) => i.examCode).map((i) => ({ ...i, qty: Number(i.qty) || 0 })) }); toast('Produzione salvata'); setManual(null); reload(); } catch (e) { setErr(e); } }}>Salva</button></>}>
          <Field label="Mese"><input type="month" value={manual.month} onChange={(e) => setManual({ ...manual, month: e.target.value })} style={{ width: 200 }} /></Field>
          <div style={{ marginTop: 10 }}>{manual.items.map((it, i) => (
            <div key={i} className="row" style={{ marginBottom: 6 }}>
              <input placeholder="codice esame" value={it.examCode} onChange={(e) => setManual({ ...manual, items: manual.items.map((x, j) => (j === i ? { ...x, examCode: e.target.value } : x)) })} style={{ width: 140 }} />
              <input placeholder="descrizione" value={it.examName} onChange={(e) => setManual({ ...manual, items: manual.items.map((x, j) => (j === i ? { ...x, examName: e.target.value } : x)) })} style={{ flex: 1 }} />
              <input type="number" min="0" placeholder="n." value={it.qty} onChange={(e) => setManual({ ...manual, items: manual.items.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)) })} style={{ width: 100 }} />
            </div>))}
            <button className="btn sm ghost" onClick={() => setManual({ ...manual, items: [...manual.items, { examCode: '', examName: '', qty: '' }] })}>+ Esame</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// Esami per mese: codice e descrizione, materiale correlato in piccolo, ricerca e conteggio dei non correlati
function Esami({ exams, months }) {
  const [cerca, setCerca] = useState('');
  const [soloNc, setSoloNc] = useState(false);
  const nc = exams.filter((e) => !e.materials).length;
  const t = cerca.trim().toLowerCase();
  const righe = exams.filter((e) => (!soloNc || !e.materials) && (!t || `${e.code} ${e.name || ''} ${(e.materials || []).map((m) => m.article).join(' ')}`.toLowerCase().includes(t)));
  const tot = (m) => righe.reduce((s, e) => s + (e.by[m]?.qty || 0), 0);
  return (
    <Card title="Esami per mese" flush actions={exams.length > 0 && <div className="row" style={{ gap: 8 }}>{nc > 0 && <button className={`btn sm ${soloNc ? '' : 'ghost'}`} onClick={() => setSoloNc(!soloNc)}>{nc} non correlati</button>}<input className="pr-cerca" placeholder="Cerca esame o materiale" value={cerca} onChange={(e) => setCerca(e.target.value)} /></div>}>
      {!exams.length ? <Empty>Nessuna produzione registrata</Empty> : (
        <div className="table-wrap pr-scorri"><table className="t pr-esami">
          <thead><tr><th>Esame</th>{months.map((m) => <th key={m} className="num">{monthLabel(m)}</th>)}</tr></thead>
          <tbody>
            {righe.map((e) => <tr key={e.code}>
              <td><div className="pr-esame"><span className="pr-codice">{e.code}</span><span className="strong">{e.name || <span className="muted">descrizione non disponibile</span>}</span></div>
                <div className="small muted pr-mat">{e.materials ? e.materials.map((m) => `${m.article}${Number(m.qty_per_exam) !== 1 ? ` ×${m.qty_per_exam}` : ''}`).join(' · ') : <Badge tone="red">non correlato a un materiale</Badge>}</div></td>
              {months.map((m) => <td key={m} className="num">{e.by[m]?.qty?.toLocaleString('it-IT') ?? <span className="muted">–</span>}</td>)}</tr>)}
            {!righe.length && <tr><td colSpan={months.length + 1}><Empty>Nessun esame con questi filtri</Empty></td></tr>}
          </tbody>
          {righe.length > 0 && <tfoot><tr><td className="strong">{righe.length} esami</td>{months.map((m) => <td key={m} className="num strong">{tot(m).toLocaleString('it-IT')}</td>)}</tr></tfoot>}
        </table></div>
      )}
    </Card>
  );
}

function ArticleName({ id }) {
  const { data } = useApi('/articles');
  const a = (data || []).find((x) => x.id === id);
  return a ? <>{a.name}<div className="small muted">{a.pack_label}</div></> : <span className="muted">#{id}</span>;
}

// Consumo medio mensile usato dalla verifica degli ordini: per articolo, con la fonte (campioni Synclab o esami × correlazione)
function Consumo({ cons }) {
  const n = cons?.months || 0;
  const fonte = (f) => (f === 'CAMPIONI' ? 'da campioni' : f === 'CAMPIONI+ESAMI' ? 'da campioni ed esami' : 'da esami × correlazione');
  return (
    <Card title="Consumo medio mensile" flush actions={n > 0 && <span className="small muted">media su {n === 1 ? '1 mese' : `${n} mesi`}</span>}>
      {!cons?.items?.length ? <Empty>Nessun consumo calcolabile: servono campioni Synclab con etichette abbinate, oppure produzione e correlazioni</Empty> : (
        <table className="t pr-consumo">
          <thead><tr><th>Articolo</th><th className="num">Pezzi al mese</th><th className="num">Confezioni al mese</th></tr></thead>
          <tbody>{cons.items.map((it) => <tr key={it.article_id}>
            <td>{it.article_name ? <div className="strong">{it.article_name}</div> : <ArticleName id={it.article_id} />}
              <div className="small muted">{fonte(it.fonte)} · {it.pezzi_da_indicare ? <span className="pr-manca">pezzi per confezione non indicati: calcolo su 1</span> : `confezione da ${Number(it.pezzi_confezione || 1).toLocaleString('it-IT')} ${it.pezzi_confezione === 1 ? 'pezzo' : 'pezzi'}`}</div>
              {it.magazzino === false && <div className="small"><Badge tone="red">contenitore generico, non a magazzino</Badge> <span className="muted">conferma la transcodifica in Correlazione esami e materiali</span></div>}</td>
            <td className="num">{dec(it.units, 0)}</td><td className="num strong">{dec(it.packs, 1)}</td></tr>)}</tbody>
        </table>
      )}
      {cons?.provvisorio && <div className="alert warn" style={{ margin: 12 }}><div>Consumo provvisorio da esami × correlazione: nessuna etichetta dei campioni di questa struttura è ancora abbinata a un articolo. Abbina le etichette in Correlazione esami e materiali: da quel momento provette e contenitori si contano dalle etichette.</div></div>}
      {cons?.non_contati?.length > 0 && <div className="small" style={{ padding: '8px 12px', borderTop: '1px solid var(--line)' }}><b>Non contati</b> <span className="muted">(correlazioni segnate come contenitore: per provette e contenitori vale l'etichetta; se sono materiali in più, segnali così in Correlazione esami e materiali):</span> {cons.non_contati.map((x) => `${x.article_name || `#${x.article_id}`} (${dec(x.units, 0)}/mese da esami)`).join(' · ')}</div>}
      <div className="small muted" style={{ padding: '8px 12px' }}>Con i campioni Synclab della struttura, provette e contenitori si contano solo dalle etichette (stessi numeri della tabella qui sopra); esami × correlazione conta i soli materiali in più a ogni esame (tappi, sigilli, kit) e, per le strutture senza campioni, tutto.</div>
    </Card>
  );
}

// Pivot per articolo di magazzino: colonne mesi, riga per articolo con i campioni, totale e media mensile; etichette non abbinate a parte
function PivotArticoli({ piv, exportHref, ops }) {
  const [aperte, setAperte] = useState(false);
  if (!piv) return <Loading />;
  if (!piv.disponibile) return <Card><Empty>Pivot per articolo non disponibile: {piv.motivo}. Usa la scheda "Per esame".</Empty></Card>;
  const mesi = piv.mesi || [];
  const N = (v) => (v ? Number(v).toLocaleString('it-IT') : <span className="muted">–</span>);
  const totMese = (m) => piv.articoli.reduce((t, a) => t + (a.mesi[m] || 0), 0) + (piv.non_abbinate.mesi[m] || 0);
  const parziali = new Set(piv.parziali || []);
  const Media = (v) => (v == null ? <span className="muted">–</span> : dec(v, 1));
  const dalIt = piv.campioni_dal ? piv.campioni_dal.split('-').reverse().join('/') : null;
  return (<>
    {parziali.size > 0 && <div className="alert warn" style={{ marginBottom: 10 }}><div><strong>Conteggio incompleto nei mesi segnati "parziale".</strong> Il gestionale toglie i campioni quando l'accettazione viene chiusa e fino {dalIt ? `al ${dalIt}` : 'a oggi'} la copia li perdeva: in quei mesi restano solo i campioni delle accettazioni ancora aperte. {dalIt ? `Dal ${dalIt} i campioni si conservano e il conteggio è completo.` : ''} La media mensile e il consumo usano solo il periodo completo; nel frattempo il consumo resta calcolato da esami × correlazione.</div></div>}
    {piv.unita_con?.length > 0 && <div className="alert info" style={{ marginBottom: 10 }}><div>Stesso cliente con più codici: la produzione è sommata con {piv.unita_con.map((g) => `${g.code} ${g.name}`).join(', ')}.</div></div>}
    <Card flush title={`Campioni per articolo di magazzino (${mesi.length} mesi con dati)`} actions={<a className="btn sm ghost" href={exportHref}><Icon name="download" size={16} />Excel</a>}>
      {!piv.campioni ? <Empty>Nessun campione Synclab per questa struttura negli ultimi mesi: la produzione per esame resta nella scheda "Per esame"</Empty> : (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Articolo di magazzino</th>{mesi.map((m) => <th key={m} className="num">{monthLabel(m)}{parziali.has(m) && <div className="small muted">parziale</div>}</th>)}<th className="num">Totale</th><th className="num">Media mensile</th></tr></thead>
          <tbody>
            {piv.articoli.map((a) => <tr key={a.article_id}>
              <td><div className="strong">{a.name}</div><div className="small muted">{a.etichette.map((e) => `${e.etichetta || 'etichetta non indicata'} (${e.totale.toLocaleString('it-IT')})`).join(' · ')}{a.pack_label ? ` · ${a.pack_label}` : ''}</div></td>
              {mesi.map((m) => <td key={m} className="num">{N(a.mesi[m])}</td>)}
              <td className="num strong">{N(a.totale)}</td><td className="num">{Media(a.media)}{a.confezioni_mese != null && <div className="small muted">{dec(a.confezioni_mese, 2)} conf.</div>}</td></tr>)}
            {piv.non_abbinate.totale > 0 && <tr className="warnrow">
              <td><button className="btn sm link" style={{ padding: 0 }} onClick={() => setAperte(!aperte)}>{aperte ? '▾' : '▸'} Campioni senza articolo ({piv.non_abbinate.etichette.length} voci)</button>{ops && <div className="small muted">Etichette da abbinare a un articolo (Correlazione esami e materiali › Etichette) oppure materiali senza etichetta: manca la riga nella tabella delle provette (Lab Control › Impostazioni)</div>}</td>
              {mesi.map((m) => <td key={m} className="num">{N(piv.non_abbinate.mesi[m])}</td>)}
              <td className="num strong">{N(piv.non_abbinate.totale)}</td><td className="num">{Media(piv.non_abbinate.media)}</td></tr>}
            {aperte && piv.non_abbinate.etichette.map((e) => <tr key={`n-${e.chiave}`} className="small">
              <td style={{ paddingLeft: 28 }}>{e.etichetta || <span className="muted">{e.derivato ? 'materiale non indicato' : 'etichetta non indicata'}</span>}{e.derivato && <span className="muted"> · materiale senza etichetta: aggiungi la riga nella tabella delle provette</span>}</td>
              {mesi.map((m) => <td key={m} className="num">{N(e.mesi[m])}</td>)}
              <td className="num">{N(e.totale)}</td><td className="num">{Media(e.media)}</td></tr>)}
            <tr><td className="strong">Totale campioni</td>{mesi.map((m) => <td key={m} className="num strong">{N(totMese(m))}</td>)}<td className="num strong">{N(piv.campioni)}</td><td /></tr>
          </tbody>
        </table></div>
      )}
      <div className="small muted" style={{ padding: '8px 12px' }}>Quantità = numero di campioni (provette e contenitori) con quell'etichetta nel mese, dalle accettazioni attive della copia Synclab dei client abbinati alla struttura: un campione conta una volta anche quando serve più esami. Media mensile = media dei mesi interi con conteggio completo. Sotto ogni articolo le etichette che lo compongono (più etichette portano allo stesso articolo: T.Giallo, T.Giallo Alinity, T.Giallo Elettroforesi). Il gestionale oggi non passa il testo dell'etichetta: il nome viene dalla tabella delle provette di Lab Control (materiale ed esami), la stessa che stampa le etichette.</div>
    </Card>
  </>);
}

