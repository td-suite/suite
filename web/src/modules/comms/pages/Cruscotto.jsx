import React from 'react';
import { Link } from 'react-router-dom';
import { base, useApi } from '../api.js';
import { Card, Kpi, Loading, Empty, Badge, PageHead } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { useAuth } from '../auth.jsx';
import { CANALE, FINALITA, STATO, itDateTime, n } from '../format.js';

export default function Cruscotto() {
  const { user } = useAuth();
  const { data } = useApi('/cruscotto');
  if (!data) return <div className="page"><Loading /></div>;
  const x = data.numeri; const scrive = user.role !== 'VIEWER';
  return (
    <div className="page">
      <PageHead title="Comunicazione" icon="megaphone" sub="Liste di distribuzione uniche per la Suite e campagne email, SMS e WhatsApp, con i controlli prima di ogni invio"
        actions={scrive && <Link className="btn" to={`${base}/campagne/nuova`}><Icon name="plus" />Nuova campagna</Link>} />
      <div className="grid cols-4 mb">
        <Kpi label="Inviati nel mese" value={n(x.inviati_mese)} accent />
        <Kpi label="Liste di distribuzione" value={n(x.liste)} foot={`${n(x.contatti)} contatti esterni`} />
        <Kpi label="Da approvare" value={n(x.da_approvare)} foot={x.in_invio ? `${x.in_invio} in invio adesso` : 'nessuna campagna in invio'} />
        <Kpi label="Indirizzi esclusi" value={n(x.esclusioni)} foot="non ricevono più nulla" />
      </div>
      <div className="grid cols-3 mb">
        {Object.entries(data.canali).map(([k, c]) => (
          <Card key={k} title={CANALE[k].label} icon={CANALE[k].icon}>
            <div><Badge tone={c.collegato ? 'green' : 'amber'}>{c.collegato ? 'collegato' : 'non collegato'}</Badge> {c.fornitore && <span className="small muted">{c.fornitore}</span>}</div>
            <div className="small muted" style={{ marginTop: 6 }}>{c.collegato ? (k === 'EMAIL' ? `Mittente ${data.mittente_email}` : 'Mittenti in Canali e controlli') : c.manca}</div>
          </Card>
        ))}
      </div>
      <Card title="Ultime campagne" flush>
        {!data.recenti.length ? <Empty icon="send" title="Nessuna campagna" compact>Parti da una lista di distribuzione e da un modello.</Empty> : (
          <div className="table-wrap"><table className="t"><thead><tr><th>Campagna</th><th>Canale</th><th>Finalità</th><th>Stato</th><th className="num">Destinatari</th><th>Quando</th></tr></thead>
            <tbody>{data.recenti.map((c) => (<tr key={c.id}><td><Link className="strong" to={`${base}/campagne/${c.id}`}>{c.nome}</Link></td><td>{CANALE[c.canale].label}</td>
              <td><Badge tone={FINALITA[c.finalita].tone}>{FINALITA[c.finalita].label}</Badge></td><td><Badge tone={STATO[c.stato].tone}>{STATO[c.stato].label}</Badge></td>
              <td className="num">{c.destinatari_n != null ? n(c.destinatari_n) : <span className="muted">–</span>}</td><td className="small muted">{itDateTime(c.avviata_il || c.programmata_il || c.updated_at)}</td></tr>))}</tbody></table></div>
        )}
      </Card>
    </div>
  );
}
