import React from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { BASE } from '../api.js';
import { useApi, Loading, Card, Badge, StatusBadge, Icon } from '../components/ui.jsx';
import { itDate, itDateTime, monthLabel, ISSUE_KIND } from '../format.js';

// v0.99.76 · Da fare (CEO, 14/12/2026): la pagina di apertura dell'Area Operations. Non un cruscotto di numeri ma l'elenco di lavoro,
// nell'ordine del processo: approvare, evadere, ricevere, controllare. In testa lo stato dei collegamenti con Silva e con Amazon.
const tempo = (d) => (d ? itDateTime(d) : 'mai');

function Sezione({ titolo, n, vai, children, vuoto }) {
  const nav = useNavigate();
  return (
    <Card title={titolo} actions={<span className={`numero ${n ? '' : 'zero'}`} style={{ fontSize: 22 }}>{n}</span>}>
      {n === 0 ? <div className="small muted">{vuoto}</div> : children}
      {n > 0 && vai && <div style={{ marginTop: 10 }}><button className="btn sm ghost" onClick={() => nav(`${BASE}/${vai[0]}`)}>{vai[1]}</button></div>}
    </Card>
  );
}
function Ordini({ righe, extra }) {
  const nav = useNavigate();
  return righe.map((o) => (
    <div key={o.id} className="voce" onClick={() => nav(`${BASE}/ordini/${o.id}`)}>
      <div><span className="mono strong">{o.number}</span>{o.urgent && <> <Badge tone="red">Urgente</Badge></>}<div className="small muted">{o.struttura} · {o.confezioni} conf.</div>{extra?.(o)}</div>
      <div><StatusBadge status={o.status} /></div>
    </div>
  ));
}

export default function DaFare() {
  const nav = useNavigate();
  const { data: d } = useApi('/unico/da-fare');
  if (!d) return <div className="page"><Loading /></div>;
  const s = d.sezioni; const c = d.collegamenti;
  const errore = (o) => (o.silva_last_error && ['ERRORE', 'BLOCCATO', 'IN_CODA'].includes(o.silva_send_status) ? <div className="small" style={{ color: 'var(--red, #b42318)' }}>{o.silva_last_error}</div> : o.amazon_last_error ? <div className="small" style={{ color: 'var(--red, #b42318)' }}>{o.amazon_last_error}</div> : null);
  const evadere = s.evadere_esterno.n + s.evadere_td.n + s.inviare_amazon.n; const ricevere = s.ricevere.n + s.ricevere_amazon.n;
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Da fare</h1><div className="sub">Il lavoro di oggi nell'ordine del processo: approvare, evadere, ricevere, controllare</div></div>
        <div className="row"><button className="btn" onClick={() => nav(`${BASE}/catalogo`)}><Icon name="cart" size={16} />Nuovo ordine</button></div>
      </div>
      <div className="grid g2" style={{ marginBottom: 16 }}>
        <Card title="Silva · Magazzino Esterno" actions={<Badge tone={!c.silva.attivo || !c.silva.chiave ? 'red' : c.silva.ordini_in_errore ? 'amber' : 'green'}>{!c.silva.attivo ? 'Collegamento spento' : !c.silva.chiave ? 'Chiave mancante' : c.silva.ordini_in_errore ? `${c.silva.ordini_in_errore} ordini fermi` : 'Collegato'}</Badge>}>
          <div className="small">Giacenze lette il {tempo(c.silva.ultima_lettura_giacenze)} · invio degli ordini all'approvazione {c.silva.invio_automatico ? 'acceso' : 'spento'} · ultima prova del collegamento {tempo(c.silva.ultimo_test)}{c.silva.esito_test ? ` (${c.silva.esito_test})` : ''}</div>
        </Card>
        <Card title="Amazon Business" actions={<Badge tone={!c.amazon.pronto ? 'grey' : c.amazon.ordini_in_errore ? 'amber' : c.amazon.prova ? 'amber' : 'green'}>{!c.amazon.pronto ? 'Da configurare' : c.amazon.ordini_in_errore ? `${c.amazon.ordini_in_errore} ordini fermi` : c.amazon.prova ? 'Modalità di prova' : 'Collegato'}</Badge>}>
          <div className="small">{c.amazon.pronto ? `Invio degli ordini all'approvazione ${c.amazon.invio_automatico ? 'acceso' : 'spento'} · ultima prova del collegamento ${tempo(c.amazon.ultimo_test)}${c.amazon.esito_test ? ` (${c.amazon.esito_test})` : ''}` : `Manca: ${c.amazon.mancanze.join('; ')}`}</div>
        </Card>
      </div>
      <div className="dafare">
        <Sezione titolo="1 · Da approvare" n={s.approvare.n} vai={['verifica', 'Apri le richieste']} vuoto="Nessuna richiesta in attesa">
          <Ordini righe={s.approvare.ordini} />
          {d.ordine_lab.map((l) => <div key={l.id} className="voce" onClick={() => nav(`${BASE}/ordine-laboratorio`)}><div><span className="strong">Ordine del laboratorio {monthLabel(l.month)}</span><div className="small muted">in attesa dell'approvazione del COO</div></div></div>)}
        </Sezione>
        <Sezione titolo="2 · Da evadere" n={evadere + d.acquisti.bozze.length} vuoto="Nessun ordine approvato in attesa">
          {d.acquisti.bozze.length > 0 && <><div className="small strong" style={{ marginTop: 4 }}>Ordini d'acquisto da inviare ai fornitori ({d.acquisti.bozze.length}) · <Link to={`${BASE}/acquisti`}>apri</Link></div>{d.acquisti.bozze.map((o) => <div key={o.id} className="voce" onClick={() => nav(`${BASE}/acquisti?ordine=${o.id}`)}><div><span className="mono strong">{o.number}</span><div className="small muted">{o.fornitore} · {o.confezioni} conf.</div></div></div>)}</>}
          {s.evadere_esterno.n > 0 && <><div className="small strong" style={{ marginTop: 4 }}>Magazzino Esterno, via Silva ({s.evadere_esterno.n}) · <Link to={`${BASE}/fornitore`}>apri</Link></div><Ordini righe={s.evadere_esterno.ordini} extra={errore} /></>}
          {s.evadere_td.n > 0 && <><div className="small strong" style={{ marginTop: 8 }}>Magazzino TD ({s.evadere_td.n}) · <Link to={`${BASE}/magazzino-td`}>apri</Link></div><Ordini righe={s.evadere_td.ordini} /></>}
          {s.inviare_amazon.n > 0 && <><div className="small strong" style={{ marginTop: 8 }}>Amazon Business, da inviare ({s.inviare_amazon.n}) · <Link to={`${BASE}/amazon-business`}>apri</Link></div><Ordini righe={s.inviare_amazon.ordini} extra={errore} /></>}
        </Sezione>
        <Sezione titolo="3 · Da ricevere" n={ricevere + d.acquisti.attesi.length} vuoto="Nessuna merce in arrivo">
          {d.acquisti.attesi.length > 0 && <><div className="small strong" style={{ marginTop: 4 }}>Dai fornitori ({d.acquisti.attesi.length}) · <Link to={`${BASE}/acquisti`}>apri</Link></div>{d.acquisti.attesi.map((o) => <div key={o.id} className="voce" onClick={() => nav(`${BASE}/acquisti?ordine=${o.id}`)}><div><span className="mono strong">{o.number}</span><div className="small muted">{o.fornitore} · {o.confezioni - o.ricevute} conf. da ricevere</div></div><div className="small">{o.in_ritardo ? <Badge tone="red">in ritardo</Badge> : o.expected_at ? <span className="muted">{itDate(o.expected_at)}</span> : null}</div></div>)}</>}
          {s.ricevere.n > 0 && <><div className="small strong" style={{ marginTop: 4 }}>In consegna alle strutture ({s.ricevere.n}) · <Link to={`${BASE}/consegne`}>apri</Link></div><Ordini righe={s.ricevere.ordini} /></>}
          {s.ricevere_amazon.n > 0 && <><div className="small strong" style={{ marginTop: 8 }}>Da Amazon Business ({s.ricevere_amazon.n}) · <Link to={`${BASE}/amazon-business`}>apri</Link></div><Ordini righe={s.ricevere_amazon.ordini} /></>}
        </Sezione>
        <Sezione titolo="4 · Da riordinare" n={d.riordino.n} vai={['fabbisogni', 'Apri le proposte di riordino']} vuoto="Nessuna giacenza sotto la scorta minima">
          {d.riordino.righe.map((x, i) => <div key={i} className="voce" onClick={() => nav(`${BASE}/fabbisogni`)}><div><span className="strong">{x.name}</span><div className="small muted">{x.ubicazione_nome} · {x.fonte}</div></div><div className="small"><Badge tone={x.giacenza === 0 ? 'red' : 'amber'}>{x.giacenza} di {x.min}</Badge><div className="muted">ordinare {x.da_ordinare}</div></div></div>)}
        </Sezione>
        <Sezione titolo="5 · In scadenza entro 60 giorni" n={d.scadenze.n} vai={['giacenze-uniche?solo=in_scadenza', 'Apri le giacenze in scadenza']} vuoto="Nessun lotto in scadenza">
          {d.scadenze.righe.map((x, i) => <div key={i} className="voce" onClick={() => nav(`${BASE}/giacenze-uniche?solo=in_scadenza`)}><div><span className="strong">{x.name}</span><div className="small muted">{x.ubicazione_nome}</div></div><div className="small"><Badge tone={String(x.next_expiry).slice(0, 10) < d.oggi ? 'red' : 'amber'}>{itDate(x.next_expiry)}</Badge></div></div>)}
        </Sezione>
        <Sezione titolo="6 · Controlli aperti" n={d.difformita.n + d.inventari.n + d.quadratura.differenze + d.fuori_budget.length + d.documenti.bolle + d.documenti.fatture_difformi + d.documenti.offerte_amazon} vuoto="Nessuna difformità, nessun inventario in sospeso, registro in pari">
          {d.documenti.bolle > 0 && <div className="voce" onClick={() => nav(`${BASE}/bolle`)}><div><span className="strong">Bolle di consegna da verificare</span><div className="small muted">{d.documenti.bolle_senza_ordine ? `${d.documenti.bolle_senza_ordine} senza ordine d'acquisto` : 'lette dalla casella'}</div></div><Badge tone={d.documenti.bolle_senza_ordine ? 'red' : 'amber'}>{d.documenti.bolle}</Badge></div>}
          {d.documenti.fatture_difformi > 0 && <div className="voce" onClick={() => nav(`${BASE}/fatture`)}><div><span className="strong">Fatture che non coincidono</span><div className="small muted">con ordine d'acquisto ed entrata merci</div></div><Badge tone="red">{d.documenti.fatture_difformi}</Badge></div>}
          {d.documenti.offerte_amazon > 0 && <div className="voce" onClick={() => nav(`${BASE}/amazon-business?scheda=articoli`)}><div><span className="strong">Articoli in offerta su Amazon Business</span><div className="small muted">prezzo più basso di quello atteso</div></div><Badge tone="green">{d.documenti.offerte_amazon}</Badge></div>}
          {d.quadratura.differenze > 0 && <div className="voce" onClick={() => nav(`${BASE}/movimenti`)}><div><span className="strong">Registro non in pari</span><div className="small muted">{d.quadratura.differenze} giacenze diverse dal registro dei movimenti</div></div><Badge tone="red">controlla</Badge></div>}
          {d.fuori_budget.map((x) => <div key={x.struttura_id} className="voce" onClick={() => nav(`${BASE}/budget`)}><div><span className="strong">{x.name}</span><div className="small muted">spese minute del mese sopra il budget</div></div><Badge tone="red">{Math.round(x.speso)} su {Math.round(x.budget)} €</Badge></div>)}
          {d.difformita.n > 0 && <><div className="small strong" style={{ marginTop: 4 }}>Difformità ({d.difformita.n}) · <Link to={`${BASE}/difformita`}>apri</Link></div>{d.difformita.righe.map((i) => <div key={i.id} className="voce" onClick={() => nav(`${BASE}/ordini/${i.order_id}`)}><div><span className="strong">{ISSUE_KIND[i.kind] || i.kind}</span><div className="small muted">{i.number} · {i.struttura}</div></div><div className="small muted">{itDate(i.opened_at)}</div></div>)}</>}
          {d.inventari.n > 0 && <><div className="small strong" style={{ marginTop: 8 }}>Giacenze di {monthLabel(d.inventari.mese)} non confermate ({d.inventari.n}) · <Link to={`${BASE}/giacenze`}>apri</Link></div><div className="row" style={{ marginTop: 6, gap: 6 }}>{d.inventari.sedi.map((x) => <span key={x.id} className="chip">{x.name}{x.in_ritardo ? ' · in ritardo' : ''}{x.bozza ? ' · bozza' : ''}</span>)}</div></>}
        </Sezione>
      </div>
    </div>
  );
}
