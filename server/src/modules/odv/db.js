// Accesso al database del modulo Organismo di Vigilanza: schema PostgreSQL "odv" della Suite (search_path = odv, public).
import { moduleDb } from '../../lib/modules.js';

const db = moduleDb('odv');
export const { pool, q, one, many, tx } = db;
export default db;
