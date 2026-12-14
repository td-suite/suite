import React from 'react';

// v0.99.79 · Il processo non ha più fasi numerate: il menu segue il ciclo (Da fare, Fabbisogni e ordini, Entrate merci, Giacenze,
// Inventari). Dove la pagina non ha un titolo proprio (testa) questa è l'intestazione; dove lo ha, non mostra nulla.
export function PhaseBanner({ title, desc, testa }) {
  if (!testa) return null;
  return <div className="page-head"><div><h1>{title}</h1><div className="sub">{desc}</div></div></div>;
}
