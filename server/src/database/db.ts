import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { COMPONENT_CATALOG } from '../config/componentsCatalog.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

export function openDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf-8');
  db.exec(schemaSql);

  syncAndLockComponents(db);
  return db;
}

export function syncAndLockComponents(db: DatabaseSync): void {
  withTransaction(db, () => {
    db.exec("UPDATE system_locks SET locked = 0 WHERE key = 'components_catalog';");

    const upsertStmt = db.prepare(`
      INSERT INTO components (id, name, width, height, token_cost, supported_features)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        width = excluded.width,
        height = excluded.height,
        token_cost = excluded.token_cost,
        supported_features = excluded.supported_features
    `);

    for (const comp of COMPONENT_CATALOG.components) {
      upsertStmt.run(
        comp.id,
        comp.name,
        comp.width,
        comp.height,
        comp.token_cost,
        JSON.stringify(comp.supported_features)
      );
    }

    // Remove any stale component IDs not in the frozen components.json (if unused)
    const placeholders = COMPONENT_CATALOG.components.map(() => '?').join(', ');
    const approvedIds = COMPONENT_CATALOG.components.map((c) => c.id);
    db.prepare(`DELETE FROM components WHERE id NOT IN (${placeholders})`).run(...approvedIds);

    // Lock the components table so runtime operations cannot mutate it
    db.exec("UPDATE system_locks SET locked = 1 WHERE key = 'components_catalog';");
  });
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback errors if transaction was already aborted
    }
    throw err;
  }
}
