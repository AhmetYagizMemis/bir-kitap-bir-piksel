#!/usr/bin/env node
/**
 * Safe Online SQLite Backup Script (WAL-safe via VACUUM INTO)
 *
 * Usage:
 *   node scripts/backup-db.mjs [sourceDbPath] [backupDir]
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const sourcePath = path.resolve(
  process.argv[2] || process.env.DATABASE_PATH || './server/data/bir-kitap-bir-piksel.sqlite'
);
const backupDir = path.resolve(process.argv[3] || './server/backups');

if (!fs.existsSync(sourcePath)) {
  console.error(`Source SQLite database not found: ${sourcePath}`);
  process.exit(1);
}

fs.mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const targetPath = path.join(backupDir, `bir-kitap-bir-piksel-${stamp}.sqlite`);
const escapedTarget = targetPath.replace(/'/g, "''");

const db = new DatabaseSync(sourcePath, { readOnly: true });
try {
  db.exec(`VACUUM INTO '${escapedTarget}';`);
  console.log(`SQLite backup created successfully: ${targetPath}`);
} finally {
  db.close();
}
