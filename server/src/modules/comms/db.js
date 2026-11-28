// Accesso al database del modulo Comunicazione: schema PostgreSQL "comms" della Suite (search_path = comms, public).
import { moduleDb } from '../../lib/modules.js';

const db = moduleDb('comms');
export const { pool, q, one, many, tx } = db;
export default db;
