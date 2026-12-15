import fs from 'fs';
import path from 'path';
import type Database from 'better-sqlite3';

export const ensureDir = (dirPath: string) => {
  fs.mkdirSync(dirPath, { recursive: true });
};

// Consistent snapshot via VACUUM INTO. Unlike db.backup(), this also works
// for encrypted (SQLCipher) databases: the copy is encrypted with the same
// key. Written to a temp file first, so an existing target is only replaced
// by a complete copy.
export const backupSqlite = async (db: Database.Database, destPath: string) => {
  ensureDir(path.dirname(destPath));
  const tmp = `${destPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    fs.renameSync(tmp, destPath);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
};

