import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { base, useApi } from '../api.js';
import { Card, Loading, Empty, Badge, PageHead, Tabs } from '../../../components/ui.jsx';
import { Icon } from '../../../components/Icons.jsx';
import { useAuth } from '../auth.jsx';
import { CANALE, FINALITA, STATO, itDateTime, n } from '../format.js';

const FILTRI = [['aperte', 'In lavorazione', ['BOZZA', 'IN_APPROVAZIONE', 'APPROVATA', 'IN_INVIO']], ['inviate', 'Inviate', ['INVIATA']], ['annullate', 'Annullate', ['ANNULLATA']]];
export default function Campagne() {
  const { user } = useAuth();
  const { data } = useApi('/campagne');
  const [f, setF] = useState('aperte');
  const righe = (data || []).filter((c) => FILTRI.find(([k]) => k === f)[2].includes(c.stato));
  return (
    <div className="page">
      <PageHead title="Campagne" icon="send" sub="Ogni campagna passa dall'invio di prova e, quando serve, dall'approvazione di un amministratore"
        actions={user.role !== 'VIEWER' && <Link className="btn" to={`${base}/campagne/nuova`}><Icon name="plus" />Nuova campagna</Link>} />
      <Tabs value={f} onChange={setF} items={FILTRI.map(([value, label, st]) => ({ value, label, count: data ? data.filter((c) => st.includes(c.stato)).length : null }))} />
      <Card flush>
        {!data ? <Loading /> : !righe.length ? <Empty icon="send" title="Nessuna campagna" compact /> : (
          <div className="table-wrap"><table className="t"><thead><tr><th>Campagna</th><th>Canale</th><th>Finalità</th><th>Stato</th><th className="num">Destinatari</th><th className="num">Inviati</th><th>Aggiornata</th></tr></thead>
            <tbody>{righe.map((c) => (<tr key={c.id}><td><Link className="strong" to={`${base}/campagne/${c.id}`}>{c.nome}</Link><div className="small muted">{c.creata_da}</div></td><td>{CANALE[c.canale].label}</td>
              <td><Badge tone={FINALITA[c.finalita].tone}>{FINALITA[c.finalita].label}</Badge></td>
              <td><Badge tone={STATO[c.stato].tone}>{STATO[c.stato].label}</Badge>{c.stato === 'APPROVATA' && c.programmata_il && <div className="small muted">parte il {itDateTime(c.programmata_il)}</div>}</td>
              <td className="num">{c.destinatari_n != null ? n(c.destinatari_n) : <span className="muted">–</span>}</td><td className="num">{c.inviati ? n(c.inviati) : <span className="muted">–</span>}</td><td className="small muted">{itDateTime(c.updated_at)}</td></tr>))}</tbody></table></div>
        )}
      </Card>
    </div>
  );
}
