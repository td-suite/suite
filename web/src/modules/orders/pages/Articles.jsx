import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useApi, Field, Loading, ErrorBox, Badge, Modal, Card, useToast } from '../components/ui.jsx';
import { ProductArt } from '../components/art.jsx';

// Visibilità a quattro tipologie di struttura più "Tutti" (stesse colonne del Magazzino Esterno)
const VIS = [['visible_all', 'Tutti'], ['visible_sedi', 'Punti Prelievo'], ['visible_poli', 'Centro Polidiagnostico'], ['visible_lab', 'Laboratorio di Analisi'], ['visible_service', 'Service']];

// Magazzino Esterno · scheda "Articoli ordinabili" (v0.68.4, l'ex Catalogo articoli): visibilità, confezione, categoria, codice Silva ed
// etichetta del gestionale abbinata (Correlazione esami e materiali). evidenzia = id dell'articolo da mostrare (link dalle giacenze).
export default function Articles({ tabs = null, evidenzia = null }) {
  const { user } = useAuth();
  const sup = user.role === 'SUPERADMIN';
  const toast = useToast();
  const { data, reload } = useApi('/articles?all=1');
  const categories = useApi('/categories');
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState(null);
  const save = async () => {
    setErr(null);
    const b = { name: edit.name, unit: edit.unit, pack_size: Number(edit.pack_size), pack_label: edit.pack_label, unit_pieces: edit.unit_pieces ? Number(edit.unit_pieces) : null, color: edit.color || null, gtin: edit.gtin || null, silva_code: edit.silva_code || null, coverage_factor: Number(edit.coverage_factor), min_stock_packs: Number(edit.min_stock_packs || 0), lab_only: !!edit.lab_only, active: !!edit.active, category_code: edit.category_code, ...Object.fromEntries(VIS.map(([k]) => [k, !!edit[k]])) };
    try { if (edit.id) await api.put(`/articles/${edit.id}`, b); else await api.post('/articles', { code: edit.code, ...b }); toast('Articolo salvato'); setEdit(null); reload(); } catch (e) { setErr(e); }
  };
  const reinterpreta = async () => { setErr(null); try { const r = await api.post('/warehouse/silva/reinterpreta', {}); toast(`Icone interpretate: ${r.cambiati} articoli ricollocati su ${r.esaminati}`); reload(); } catch (e) { setErr(e); } };
  // riga evidenziata dal link "ordinabile" della scheda Giacenze Silva
  useEffect(() => { if (evidenzia && data) document.getElementById(`art-${evidenzia}`)?.scrollIntoView({ block: 'center' }); }, [evidenzia, data]);
  let lastCat = null;
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Magazzino Esterno</h1><div className="sub">Articoli ordinabili: gli articoli del Magazzino Esterno (letti dall'API Silva, con categoria e icona per interpretazione della descrizione). Visibilità, confezionamento, codice a barre, fattore di copertura e soglia di scorta si gestiscono qui; l'etichetta è quella del gestionale abbinata in Correlazione esami e materiali.</div></div>
        {sup && <button className="btn ghost" title="Categoria, icona e colore dalla descrizione degli articoli Silva ancora in Altri articoli" onClick={reinterpreta}>Icone per interpretazione</button>}
        {sup && <button className="btn" onClick={() => setEdit({ code: '', category_code: 'PROVETTE', name: '', unit: 'n.', pack_size: 1, pack_label: '', color: '#71B1BD', gtin: '', silva_code: '', coverage_factor: 1.5, min_stock_packs: 0, lab_only: false, active: true, visible_all: true })}>+ Nuovo articolo</button>}
      </div>
      {tabs}
      <div className="alert info" style={{ marginBottom: 14 }}>Le quantità arrivano dall'API Silva come giacenza fisica, senza conversione in confezioni; il confezionamento si imposta qui per articolo. Lotti, scadenze e GTIN non sono ancora valorizzati da Silva.</div>
      <ErrorBox error={err} />
      <Card flush>
        {!data ? <Loading /> : (
          <div className="table-wrap"><table className="t">
            <thead><tr><th /><th>Articolo</th><th>Etichetta abbinata</th><th>Confezione</th><th>Visibile a</th><th className="num">Copertura</th><th className="num">Scorta minima</th><th className="num">Correlazioni</th><th>Stato</th><th /></tr></thead>
            <tbody>{data.map((a) => { const catRow = a.category_code !== lastCat ? (lastCat = a.category_code, true) : false; const vis = VIS.filter(([k]) => a[k]); return [
              catRow && <tr key={`c${a.category_code}`}><td colSpan={10} style={{ background: 'var(--teal-050)', color: 'var(--teal)', fontWeight: 700, fontSize: 12, textTransform: 'uppercase', letterSpacing: '.05em' }}>{a.category_name}</td></tr>,
              <tr key={a.id} id={`art-${a.id}`} style={evidenzia === a.id ? { background: 'var(--teal-050)', outline: '2px solid var(--teal)' } : undefined}>
                <td style={{ width: 46 }}><ProductArt icon={a.icon} color={a.color} size={34} /></td>
                <td><div className="strong">{a.name}</div><div className="small muted"><span className="mono">{a.code}</span>{a.silva_code && a.silva_code !== a.code ? <> · Silva <span className="mono">{a.silva_code}</span></> : null}{a.gtin ? <> · GTIN <span className="mono">{a.gtin}</span></> : null} · {a.source === 'SILVA' ? 'dal feed Silva' : 'creato a mano'}</div></td>
                <td className="small">{a.etichette || <span className="muted">–</span>}</td>
                <td className="small">{a.pack_label}<div className="muted">{a.pack_size} {a.unit}</div></td>
                <td className="small">{a.visible_all ? 'Tutti' : vis.length ? vis.map(([, l]) => l).join(', ') : <span className="muted">Nessuno</span>}</td>
                <td className="num">{Number(a.coverage_factor).toLocaleString('it-IT')}</td><td className="num">{a.min_stock_packs || '–'}</td><td className="num">{a.mappings_count}</td>
                <td>{a.active ? <Badge tone="green">Attivo</Badge> : <Badge tone="red">Disattivo</Badge>}</td>
                <td className="num"><button className="btn sm ghost" onClick={() => setEdit({ ...a, gtin: a.gtin || '', color: a.color || '' })}>Modifica</button></td>
              </tr>]; })}</tbody>
          </table></div>
        )}
      </Card>
      {edit && (
        <Modal title={edit.id ? `Modifica ${edit.name}` : 'Nuovo articolo'} onClose={() => setEdit(null)} footer={<><button className="btn ghost" onClick={() => setEdit(null)}>Annulla</button><button className="btn" disabled={!edit.name || !edit.pack_label || !(edit.id || edit.code)} onClick={save}>Salva</button></>}>
          <ErrorBox error={err} />
          <div className="row" style={{ marginBottom: 12 }}><ProductArt icon={(categories.data || []).find((c) => c.code === edit.category_code)?.icon} color={edit.color} size={72} /><div className="small muted">Anteprima della grafica nel catalogo</div></div>
          <div className="form-grid">
            {!edit.id && <Field label="Codice"><input value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase() })} /></Field>}
            <Field label="Categoria"><select value={edit.category_code} onChange={(e) => setEdit({ ...edit, category_code: e.target.value })}>{(categories.data || []).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></Field>
            <Field label="Nome" className="span2"><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Unità del modulo" help="es. n. provette"><input value={edit.unit} onChange={(e) => setEdit({ ...edit, unit: e.target.value })} /></Field>
            <Field label="Unità per confezione"><input type="number" min="1" value={edit.pack_size} onChange={(e) => setEdit({ ...edit, pack_size: e.target.value })} /></Field>
            <Field label="Pezzi per unità" help="Pezzi contenuti in una unità di catalogo (es. 100 per una scatola 1x100pz.). Serve a calcolare le confezioni al mese dal consumo. Vuoto = 1"><input type="number" min="1" value={edit.unit_pieces ?? ''} onChange={(e) => setEdit({ ...edit, unit_pieces: e.target.value })} /></Field>
            <Field label="Descrizione confezione" help="es. confezione da 100 provette"><input value={edit.pack_label} onChange={(e) => setEdit({ ...edit, pack_label: e.target.value })} /></Field>
            <Field label="Codice a barre GTIN"><input value={edit.gtin} onChange={(e) => setEdit({ ...edit, gtin: e.target.value.replace(/\s/g, '') })} /></Field>
            <Field label="Codice articolo Silva" help="Come compare nel feed del magazzino"><input value={edit.silva_code || ''} onChange={(e) => setEdit({ ...edit, silva_code: e.target.value })} /></Field>
            <Field label="Colore"><input type="color" value={edit.color || '#71B1BD'} onChange={(e) => setEdit({ ...edit, color: e.target.value })} style={{ height: 38, padding: 2 }} /></Field>
            <Field label="Fattore di copertura" help="Moltiplicatore della formula di riordino"><input type="number" step="0.1" min="0" value={edit.coverage_factor} onChange={(e) => setEdit({ ...edit, coverage_factor: e.target.value })} /></Field>
            <Field label="Soglia di scorta (conf.)" help="Sotto questa giacenza compare l'avviso"><input type="number" min="0" value={edit.min_stock_packs} onChange={(e) => setEdit({ ...edit, min_stock_packs: e.target.value })} /></Field>
          </div>
          <div className="small strong muted" style={{ marginTop: 12 }}>Visibilità nel catalogo</div>
          <div className="row">{VIS.map(([k, l]) => <label key={k} className="f inline"><input type="checkbox" checked={!!edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.checked })} />{l}</label>)}</div>
          <label className="f inline" style={{ marginTop: 6 }}><input type="checkbox" checked={!!edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />Articolo attivo</label>
        </Modal>
      )}
    </div>
  );
}
