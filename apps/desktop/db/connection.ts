import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { bootstrapSql } from './bootstrap';
import { runMigrations } from './migrate';
import { applyDatabaseKey } from '../electron/dataCrypto';

let db: Database.Database | null = null;
let dbPath: string | null = null;
export const DEFAULT_DB_FILE_NAME = 'billme.sqlite';

interface InitDbOptions {
  dbFileName?: string;
  // Password of an encrypted (SQLCipher) database; null/undefined = plaintext.
  key?: string | null;
}

// Thrown when the database cannot be opened with the given key.
export class DatabaseLockedError extends Error {
  constructor() {
    super('Die Datenbank ist verschlüsselt und konnte mit dem Passwort nicht geöffnet werden.');
    this.name = 'DatabaseLockedError';
  }
}

export const getDb = (): Database.Database => {
  if (!db) {
    throw new Error('DB not initialized. Call initDb() first.');
  }
  return db;
};

export const initDb = (userDataPath: string, options: InitDbOptions = {}): Database.Database => {
  if (db) return db;

  const dbFileName = options.dbFileName ?? DEFAULT_DB_FILE_NAME;
  fs.mkdirSync(userDataPath, { recursive: true });
  const file = path.join(userDataPath, dbFileName);
  const opened = new Database(file);
  if (options.key) {
    applyDatabaseKey(opened, options.key);
  }
  try {
    opened.prepare('SELECT COUNT(*) FROM sqlite_master').get();
  } catch {
    opened.close();
    throw new DatabaseLockedError();
  }
  db = opened;
  dbPath = file;
  db.exec(bootstrapSql);
  runMigrations(db);
  return db;
};

export const getDbPath = (): string => {
  if (!dbPath) {
    throw new Error('DB not initialized. Call initDb() first.');
  }
  return dbPath;
};

export const closeDb = (): void => {
  if (db) {
    db.close();
    db = null;
  }
};
