// v0.99.61: in produzione (03/12/2026) la pagina "Modello 231 e documenti" dell'ODV si rompeva con l'errore React 310, perché un
// useState era stato aggiunto DOPO un'uscita anticipata del componente ("if (...) return <Loading />"). Gli hook vanno prima di ogni
// return. Questa prova guarda i componenti delle pagine: nessun hook al primo livello dopo un "if (...) return" al primo livello.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'src');
const tutti = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tutti(path.join(d, e.name)) : e.name.endsWith('.jsx') ? [path.join(d, e.name)] : []));
export function hookDopoReturn(src) {
  const trovati = [];
  const comp = [...src.matchAll(/\n(?:export default function|export function|function) ([A-Z]\w*)\([^\n]*\) \{\n/g)];
  comp.forEach((m, i) => {
    const corpo = src.slice(m.index + m[0].length, i + 1 < comp.length ? comp[i + 1].index : src.length);
    const uscita = corpo.match(/\n {2}if \([^\n]*\) return[^\n]*/) || (corpo.startsWith('  if (') && corpo.match(/^ {2}if \([^\n]*\) return[^\n]*/));
    if (!uscita) return;
    const dopo = corpo.slice(uscita.index + uscita[0].length);
    const fine = dopo.search(/\n\}/);   // chiusura del componente
    const h = (fine >= 0 ? dopo.slice(0, fine) : dopo).match(/\n {2}(?!\/\/)[^\n]*?\b(?:React\.)?(use(?:State|Effect|Memo|Ref|Callback|Api|Toast|Navigate|Params|Auth|Location|SearchParams))\(/);
    if (h) trovati.push(`${m[1]}: ${h[1]} dopo "${uscita[0].trim().slice(0, 60)}"`);
  });
  return trovati;
}

test('la prova riconosce il difetto', () => {
  assert.equal(hookDopoReturn('\nfunction Pagina({ u }) {\n  const d = useApi(1);\n  if (!d) return null;\n  const [a, b] = useState(0);\n  return a;\n}\n').length, 1);
  assert.equal(hookDopoReturn('\nfunction Pagina({ u }) {\n  const d = useApi(1);\n  const [a, b] = useState(0);\n  if (!d) return null;\n  return a;\n}\n').length, 0);
});

test('nessun hook dopo un\'uscita anticipata nei componenti della Suite', () => {
  const errori = tutti(WEB).flatMap((f) => hookDopoReturn(fs.readFileSync(f, 'utf8')).map((x) => `${path.relative(WEB, f)} · ${x}`));
  assert.deepEqual(errori, []);
});
