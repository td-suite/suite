// Finance Management · Oggi (v0.99.90, CEO 19/12/2026): la pagina d'apertura dice cosa c'è da fare adesso, non cosa è successo.
// Cinque riquadri: da firmare, da pagare, scadenze dei prossimi 30 giorni, movimenti bancari da riconoscere, conto economico incompleto.
import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth, canManage, isSigner } from '../auth.jsx';
import { useApi, Card, Kpi, Badge, Loading, ErrorBox } from '../components/ui.jsx';
import { eur, itDate } from '../format.js';
import { base } from '../paths.js';

export const TIPO = { ISTANZA: 'Pagamento autorizzato', AFFITTO: 'Affitto', UTENZA: 'Utenza', FORNITORE: 'Fornitore', COMPENSI_LP: 'Professionista', STIPENDI: 'Stipendi' };
const Fatto = ({ children }) => <div className="small muted" style={{ padding: '10px 0' }}>{children}</div>;

export default function Oggi() {
  const { user } = useAuth();
  const d = useApi('/oggi');
  const x = d.data;
  if (d.error) return <div className="page"><ErrorBox error={d.error} /></div>;
  if (!x) return <div className="page"><Loading /></div>;
  const nome = user.first_name || (user.full_name || '').split(' ')[0];
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Oggi{nome ? `, ${nome}` : ''}</h1><div className="sub">Cosa c'è da firmare, da pagare e da sistemare. Ogni riquadro porta alla pagina dove si fa il lavoro.</div></div>
        {canManage(user) && <Link className="btn" to={`${base}/istanze/nuova`}>+ Nuova istanza</Link>}
      </div>
      <div className="grid g4" style={{ marginBottom: 16 }} data-testid="oggi-kpi">
        <Link to={`${base}/${isSigner(user) ? 'da-firmare' : 'in-firma'}`} className="nolink"><Kpi accent={x.firma.mie.length > 0} label={isSigner(user) ? 'Attendono la tua firma' : 'In firma'} value={isSigner(user) ? x.firma.mie.length : x.firma.in_firma} foot={`${x.firma.in_firma} in firma in tutto · ${eur(x.firma.in_firma_importo)}`} /></Link>
        <Link to={`${base}/da-eseguire`} className="nolink"><Kpi label="Autorizzate, da pagare" value={x.esecuzione.n} foot={eur(x.esecuzione.importo)} /></Link>
        <Link to={`${base}/impegni`} className="nolink"><Kpi label="Da pagare entro 30 giorni" value={eur(x.scadenze.importo)} foot={`${x.scadenze.n} voci${x.scadenze.scadute ? ` · ${x.scadenze.scadute} già scadute` : ''}`} /></Link>
        {x.conti ? <Link to={`${base}/tesoreria`} className="nolink"><Kpi label="Saldo dei conti" value={x.conti.saldo == null ? 'n.d.' : eur(x.conti.saldo)} foot={x.conti.righe.length ? `${x.conti.righe.length} ${x.conti.righe.length === 1 ? 'conto collegato' : 'conti collegati'}` : 'nessun conto collegato'} /></Link>
          : <Kpi label="Bozze da completare" value={x.bozze} foot="istanze non ancora inviate in firma" />}
      </div>
      <div className="grid g2">
        <Card title={isSigner(user) ? 'Da firmare' : 'Da pagare'} actions={<Link className="btn ghost sm" to={`${base}/${isSigner(user) ? 'da-firmare' : 'da-eseguire'}`}>Apri</Link>}>
          {(isSigner(user) ? x.firma.mie : x.esecuzione.righe).length ? (
            <table className="t" data-testid="oggi-istanze"><tbody>
              {(isSigner(user) ? x.firma.mie : x.esecuzione.righe).map((r) => <tr key={r.id}><td><Link className="strong" to={`${base}/istanze/${r.id}`}>{r.protocol || `Istanza n. ${r.id}`}</Link><div className="small muted">{r.beneficiary_name} · {r.purpose}</div></td><td className="num strong">{eur(r.amount)}</td></tr>)}
            </tbody></table>
          ) : <Fatto>{isSigner(user) ? 'Nessuna istanza attende la tua firma.' : 'Nessun pagamento autorizzato da eseguire.'}</Fatto>}
          {isSigner(user) && x.firma.mie.length > 0 && <div className="small muted" style={{ marginTop: 8 }}>La firma si appone dal link personale ricevuto per email. Se non lo trovi, Finance Support lo reinvia dalla scheda dell'istanza.</div>}
          {isSigner(user) && x.esecuzione.n > 0 && <div className="small" style={{ marginTop: 8 }}>{x.esecuzione.n} {x.esecuzione.n === 1 ? 'pagamento autorizzato attende' : 'pagamenti autorizzati attendono'} l'esecuzione ({eur(x.esecuzione.importo)}): <Link to={`${base}/da-eseguire`}>apri</Link>.</div>}
        </Card>
        <Card title="Scadenze dei prossimi 30 giorni" actions={<Link className="btn ghost sm" to={`${base}/impegni`}>Tutte</Link>}>
          {x.scadenze.righe.length ? (
            <table className="t" data-testid="oggi-scadenze"><tbody>
              {x.scadenze.righe.map((r, i) => <tr key={i}><td className="small mono data">{r.scaduto ? <Badge tone="red">scaduta</Badge> : itDate(r.data)}</td><td className="small"><span className="strong">{TIPO[r.tipo]}</span> · {r.descrizione}</td><td className="num">{eur(r.importo)}{r.stima ? <div className="small muted">stima</div> : null}</td></tr>)}
            </tbody></table>
          ) : <Fatto>Nessun pagamento atteso nei prossimi 30 giorni.</Fatto>}
          {x.scadenze.n > x.scadenze.righe.length && <div className="small muted" style={{ marginTop: 6 }}>Altre {x.scadenze.n - x.scadenze.righe.length} voci nell'elenco completo.</div>}
        </Card>
        {x.movimenti && (
          <Card title="Movimenti bancari degli ultimi 30 giorni" actions={<Link className="btn ghost sm" to={`${base}/tesoreria`}>Riconcilia</Link>}>
            {x.movimenti.tutti.n ? (
              <div data-testid="oggi-movimenti">
                <div className="barra-ric" title={`${x.movimenti.chiusi.n} chiusi, ${x.movimenti.proposti.n} proposti, ${x.movimenti.aperti.n} aperti`}>
                  <i className="ok" style={{ flex: x.movimenti.chiusi.n }} /><i className="prop" style={{ flex: x.movimenti.proposti.n }} /><i className="aperti" style={{ flex: x.movimenti.aperti.n }} />
                </div>
                <table className="t"><tbody>
                  <tr><td>Spiegati da un documento della Suite o classificati</td><td className="num strong">{x.movimenti.chiusi.n}</td></tr>
                  <tr><td>Con una proposta da confermare</td><td className="num strong">{x.movimenti.proposti.n}</td></tr>
                  <tr><td>Senza spiegazione</td><td className="num strong">{x.movimenti.aperti.n}<div className="small muted">entrate {eur(x.movimenti.aperti.entrate)} · uscite {eur(x.movimenti.aperti.uscite)}</div></td></tr>
                </tbody></table>
              </div>
            ) : <Fatto>{x.conti.righe.length ? 'Nessun movimento contabilizzato negli ultimi 30 giorni.' : <>Nessun conto collegato. <Link to={`${base}/banca`}>Collega un conto</Link></>}</Fatto>}
          </Card>
        )}
        {x.conto && (
          <Card title={`Conto economico ${x.conto.anno || ''}`} actions={<Link className="btn ghost sm" to={`${base}/conto-economico?mese=`}>Apri</Link>}>
            {x.conto.errore ? <div className="alert warn small">Conto economico non calcolabile: {x.conto.errore}</div> : (
              <div data-testid="oggi-conto">
                <table className="t"><tbody>
                  <tr><td>Ricavi</td><td className="num">{eur(x.conto.ricavi)}</td></tr>
                  <tr><td>Costi diretti delle sedi{x.conto.personale_riservato ? ' (prima del personale)' : ''}</td><td className="num">{eur(x.conto.costi_diretti)}</td></tr>
                  <tr><td className="strong">Margine delle sedi</td><td className={`num strong ${x.conto.margine_diretto < 0 ? 'red' : ''}`}>{eur(x.conto.margine_diretto)}</td></tr>
                  <tr><td>Costi centrali</td><td className="num">{eur(x.conto.costi_centrali)}</td></tr>
                </tbody></table>
                {(x.conto.dipendenti_senza_sede > 0 || x.conto.pagamenti_senza_sede.n > 0 || x.conto.sedi_senza_ricavi.length > 0 || x.conto.fonti_mancanti.length > 0) && (
                  <div className="alert warn small" style={{ marginTop: 10, flexDirection: 'column', gap: 3 }}>
                    <b>Cosa lo rende incompleto</b>
                    {x.conto.dipendenti_senza_sede > 0 && <div>· {x.conto.dipendenti_senza_sede} dipendenti senza sede di lavoro: costo tra i centrali</div>}
                    {x.conto.pagamenti_senza_sede.n > 0 && <div>· {x.conto.pagamenti_senza_sede.n} pagamenti senza sede per {eur(x.conto.pagamenti_senza_sede.importo)}</div>}
                    {x.conto.sedi_senza_ricavi.length > 0 && <div>· {x.conto.sedi_senza_ricavi.length} sedi con costi e senza ricavi: {x.conto.sedi_senza_ricavi.slice(0, 6).join(', ')}{x.conto.sedi_senza_ricavi.length > 6 ? '…' : ''}</div>}
                    {x.conto.fonti_mancanti.map((f, i) => <div key={i}>· {f}</div>)}
                  </div>
                )}
              </div>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
