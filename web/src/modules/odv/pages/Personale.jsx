// Organismo di Vigilanza per tutto il personale (v0.99.56, CEO 03/12/2026): sola consultazione. Cruscotto, componenti, Modello 231 e
// documenti in vigore, date delle riunioni (elenco, non si apre nulla), canale di segnalazione. Il server manda solo questi dati.
import React from 'react';
import { Link } from 'react-router-dom';
import { useApi, base, apiBase } from '../api.js';
import { Card, Loading, ErrorBox, PageHead, Badge } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { itData, MESI, STATO_R, KIND_DOC, CARICA, nomeM, apri } from '../util.js';

const TRE = ['MODELLO_231', 'CODICE_ETICO', 'REGOLAMENTO_ODV'];
const dataDoc = (x) => `${x.revisione ? `rev. ${x.revisione}` : 'in vigore'}${x.data_doc ? ` del ${itData(x.data_doc)}` : ''}`;

export function HomeP({ u }) {
  const { data: d, error } = useApi('/home');
  if (error) return <ErrorBox error={error} />; if (!d) return <Loading />;
  return (
    <div>
      <PageHead title="Organismo di Vigilanza" icon="shield" sub="D.Lgs. 231/2001 · chi sono i componenti, il Modello 231 e il Codice etico in vigore, quando si riunisce l'Organismo e come fare una segnalazione"
        actions={<a className="btn" href={u.segnalazioniUrl} target="_blank" rel="noopener noreferrer"><Icon name="external" />Fai una segnalazione</a>} />
      <div className="odv-doc">
        <Card title="Componenti" icon="users" actions={<Link className="btn sm ghost" to={`${base}/membri`}>Apri</Link>}>
          {d.membri.map((m) => <div key={m.id} style={{ marginBottom: 8 }}><b>{m.nome}</b><div className="small muted">{CARICA(m)}</div></div>)}
        </Card>
        <Card title="Documenti in vigore" icon="folder" actions={<Link className="btn sm ghost" to={`${base}/documenti`}>Apri</Link>}>
          {TRE.map((k) => { const x = d.documenti.find((y) => y.kind === k); return <div key={k} style={{ marginBottom: 8 }}><b>{KIND_DOC[k]}</b><div className="small muted">{x ? dataDoc(x) : 'non ancora pubblicato'}</div></div>; })}
        </Card>
        <Card title="Prossime riunioni" icon="calendar" actions={<Link className="btn sm ghost" to={`${base}/calendario`}>Calendario</Link>}>
          {!d.prossime.length ? <div className="small muted">Nessuna riunione in programma.</div> : d.prossime.map((r) => <div key={r.id} style={{ marginBottom: 8 }}><b>{itData(r.data)} ore {r.ora_inizio}</b></div>)}
          <div className="small muted" style={{ marginTop: 6 }}>Riunioni {d.anno}: {d.k.svolte} svolte su {d.k.previste} programmate.</div>
        </Card>
      </div>
    </div>
  );
}

export function MembriP() {
  const { data, error } = useApi('/membri');
  if (error) return <ErrorBox error={error} />; if (!data) return <Loading />;
  return (
    <div>
      <PageHead title="Componenti dell'Organismo di Vigilanza" icon="users" sub="Chi compone l'Organismo. Per contattarlo si usa il canale di segnalazione." />
      <div className="odv-membri">
        {data.map((m) => <Card key={m.id} title={nomeM(m)} icon="user">
          <div style={{ marginBottom: 8 }}><Badge tone={m.carica === 'PRESIDENTE' ? 'teal' : 'grey'}>{CARICA(m)}</Badge></div>
          {m.qualifica && <div className="strong">{m.qualifica}</div>}
          {m.profilo && <p className="small" style={{ whiteSpace: 'pre-wrap', marginTop: 6 }}>{m.profilo}</p>}
        </Card>)}
      </div>
    </div>
  );
}

export function DocumentiP() {
  const { data, error } = useApi('/documenti');
  if (error) return <ErrorBox error={error} />; if (!data) return <Loading />;
  return (
    <div>
      <PageHead title="Modello 231 e documenti" icon="folder" sub="La revisione in vigore del Modello di Organizzazione, Gestione e Controllo, del Codice etico e del Regolamento dell'Organismo" />
      <div className="odv-doc">
        {TRE.map((k) => { const c = data.find((d) => d.kind === k);
          return <Card key={k} title={KIND_DOC[k]} icon="doc">
            {c ? <><div className="strong">{c.titolo}</div><div className="small muted">{dataDoc(c)}</div>
              <button className="btn sm" style={{ marginTop: 10 }} onClick={() => apri(`${apiBase}/documenti/${c.id}/file`)}><Icon name="file" />Apri</button></> : <div className="small muted">Non ancora pubblicato.</div>}
          </Card>; })}
      </div>
    </div>
  );
}

export function CalendarioP() {
  const anno = new Date().getFullYear();
  const { data, error } = useApi(`/riunioni?anno=${anno}`);
  if (error) return <ErrorBox error={error} />; if (!data) return <Loading />;
  const righe = data.filter((r) => Number(String(r.data).slice(0, 4)) === anno);
  return (
    <div>
      <PageHead title="Calendario delle riunioni" icon="calendar" sub={`Le date delle riunioni dell'Organismo nel ${anno}. Ordine del giorno, partecipanti e verbali sono riservati all'Organismo.`} />
      <Card title={`Riunioni ${anno}`} icon="calendar" flush>
        {!righe.length ? <div className="small muted" style={{ padding: 16 }}>Nessuna riunione in calendario.</div> : <div className="table-wrap"><table className="t"><thead><tr><th>N.</th><th>Data</th><th>Mese</th><th>Orario</th><th>Stato</th></tr></thead><tbody>
          {righe.map((r) => <tr key={r.id}><td className="strong">{r.numero}/{r.anno}</td><td>{itData(r.data)}</td><td>{MESI[Number(String(r.data).slice(5, 7)) - 1]}</td><td>{r.ora_inizio}{r.ora_fine ? ` - ${r.ora_fine}` : ''}</td><td><Badge tone={STATO_R[r.stato]?.[1]}>{STATO_R[r.stato]?.[0] || r.stato}</Badge></td></tr>)}
        </tbody></table></div>}
      </Card>
    </div>
  );
}
