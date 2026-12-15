import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyDatabaseKey,
  canOpenDatabase,
  decryptBuffer,
  deriveFileKey,
  encryptBuffer,
  encryptDatabaseFile,
  encryptFileInPlace,
  isEncryptedBuffer,
  isPlainSqliteFile,
  looksLikeEncryptedDatabase,
  newSalt,
  reencryptFile,
  rekeyDatabaseFile,
  snapshotDatabase,
  validatePassword,
} from './dataCrypto';

const tmpDirs: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'billme-crypto-'));
  tmpDirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const createPlainDb = (file: string, rows = 3) => {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.exec('CREATE TABLE t (x INTEGER)');
  const insert = db.prepare('INSERT INTO t VALUES (?)');
  for (let i = 0; i < rows; i += 1) insert.run(i);
  db.close();
};

const rowCount = (file: string, password: string | null) => {
  const db = new Database(file, { readonly: true });
  if (password !== null) applyDatabaseKey(db, password);
  try {
    return (db.prepare('SELECT COUNT(*) AS c FROM t').get() as { c: number }).c;
  } finally {
    db.close();
  }
};

describe('database encryption (SQLCipher 4)', () => {
  it('encrypts a plaintext WAL database in place', () => {
    const file = path.join(tmp(), 'billme.sqlite');
    createPlainDb(file, 5);
    expect(isPlainSqliteFile(file)).toBe(true);

    encryptDatabaseFile(Database, file, "geheimes 'Passwort'");

    expect(isPlainSqliteFile(file)).toBe(false);
    expect(looksLikeEncryptedDatabase(file)).toBe(true);
    expect(rowCount(file, "geheimes 'Passwort'")).toBe(5);
    expect(canOpenDatabase(Database, file, null)).toBe(false);
    expect(canOpenDatabase(Database, file, 'falsch!!')).toBe(false);
  });

  it('snapshots an encrypted database into an encrypted copy', () => {
    const dir = tmp();
    const file = path.join(dir, 'billme.sqlite');
    createPlainDb(file, 4);
    encryptDatabaseFile(Database, file, 'passwort1');
    const db = new Database(file);
    applyDatabaseKey(db, 'passwort1');
    const copy = path.join(dir, 'backup.sqlite');
    snapshotDatabase(db, copy);
    db.close();
    expect(isPlainSqliteFile(copy)).toBe(false);
    expect(rowCount(copy, 'passwort1')).toBe(4);
  });

  it('snapshots a plaintext database into a plaintext copy', () => {
    const dir = tmp();
    const file = path.join(dir, 'billme.sqlite');
    createPlainDb(file, 2);
    const db = new Database(file);
    snapshotDatabase(db, path.join(dir, 'copy.sqlite'));
    db.close();
    expect(isPlainSqliteFile(path.join(dir, 'copy.sqlite'))).toBe(true);
  });

  it('changes the password and can decrypt again', () => {
    const file = path.join(tmp(), 'b.sqlite');
    createPlainDb(file);
    encryptDatabaseFile(Database, file, 'passwort1');
    rekeyDatabaseFile(Database, file, 'passwort1', 'passwort2');
    expect(canOpenDatabase(Database, file, 'passwort1')).toBe(false);
    expect(rowCount(file, 'passwort2')).toBe(3);
    rekeyDatabaseFile(Database, file, 'passwort2', null);
    expect(isPlainSqliteFile(file)).toBe(true);
    expect(rowCount(file, null)).toBe(3);
  });

  it('refuses a wrong old password', () => {
    const file = path.join(tmp(), 'b.sqlite');
    createPlainDb(file);
    encryptDatabaseFile(Database, file, 'passwort1');
    expect(() => rekeyDatabaseFile(Database, file, 'falsch!!', 'passwort2')).toThrow();
    expect(rowCount(file, 'passwort1')).toBe(3);
  });

  it('requires a minimum password length', () => {
    expect(() => validatePassword('kurz')).toThrow(/mindestens 8/);
    expect(() => validatePassword('lang genug')).not.toThrow();
  });
});

describe('file encryption (AES-256-GCM)', () => {
  const key = deriveFileKey('passwort1', newSalt());

  it('round-trips and detects tampering and wrong keys', () => {
    const plain = Buffer.from('%PDF-1.7 Rechnung');
    const enc = encryptBuffer(key, plain);
    expect(isEncryptedBuffer(enc)).toBe(true);
    expect(enc.includes(Buffer.from('Rechnung'))).toBe(false);
    expect(decryptBuffer(key, enc).toString()).toBe('%PDF-1.7 Rechnung');

    const tampered = Buffer.from(enc);
    tampered[tampered.length - 1]! ^= 0xff;
    expect(() => decryptBuffer(key, tampered)).toThrow(/entschlüsselt/);
    expect(() => decryptBuffer(deriveFileKey('passwort2', newSalt()), enc)).toThrow();
  });

  it('encrypts files in place and re-encrypts on password change', () => {
    const dir = tmp();
    const pdf = path.join(dir, 'RE-1.pdf');
    fs.writeFileSync(pdf, '%PDF-1.7 Inhalt');
    const encPath = encryptFileInPlace(key, pdf);
    expect(encPath).toBe(`${pdf}.enc`);
    expect(fs.existsSync(pdf)).toBe(false);

    const newKey = deriveFileKey('passwort2', newSalt());
    reencryptFile(key, newKey, encPath);
    expect(decryptBuffer(newKey, fs.readFileSync(encPath)).toString()).toBe('%PDF-1.7 Inhalt');
  });
});

describe('wrapped data key', () => {
  it('unwraps with the password only and survives a password change', async () => {
    const { createWrappedDataKey, unwrapDataKey, rewrapDataKey } = await import('./dataCrypto');
    const { info, dataKey } = createWrappedDataKey('passwort1');
    expect(unwrapDataKey('passwort1', info).equals(dataKey)).toBe(true);
    expect(() => unwrapDataKey('passwort2', info)).toThrow();
    const rewrapped = rewrapDataKey(dataKey, 'passwort2');
    expect(unwrapDataKey('passwort2', rewrapped).equals(dataKey)).toBe(true);
    expect(() => unwrapDataKey('passwort1', rewrapped)).toThrow();
  });
});
