// Encryption of the data folder:
// - database and backups: SQLCipher 4 compatible (better-sqlite3-multiple-ciphers),
//   so a database can be opened with standard SQLCipher tools in an emergency
// - exported PDFs: AES-256-GCM with a key derived (scrypt) from the same password
// Pure Node; the SQLite driver is passed in so this can be unit-tested.
import crypto from 'crypto';
import fs from 'fs';
import type DatabaseType from 'better-sqlite3';

type DatabaseCtor = new (file: string, options?: DatabaseType.Options) => DatabaseType.Database;

const SQLITE_HEADER = 'SQLite format 3';
const FILE_MAGIC = Buffer.from('BMENC1', 'latin1');
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
export const ENCRYPTED_FILE_SUFFIX = '.enc';
export const MIN_PASSWORD_LENGTH = 8;

const errMsg = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const isPlainSqliteFile = (file: string): boolean => {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(15);
      fs.readSync(fd, buf, 0, 15, 0);
      return buf.toString('latin1') === SQLITE_HEADER;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
};

// An encrypted SQLCipher file has no readable header; its size is a whole
// number of pages (≥ 1 KiB). Used to find encrypted backups.
export const looksLikeEncryptedDatabase = (file: string): boolean => {
  try {
    const stat = fs.lstatSync(file);
    return stat.isFile() && stat.size >= 1024 && stat.size % 1024 === 0 && !isPlainSqliteFile(file);
  } catch {
    return false;
  }
};

const quote = (value: string): string => `'${value.replace(/'/g, "''")}'`;

// Must run right after opening, before any other statement.
export const applyDatabaseKey = (db: DatabaseType.Database, password: string): void => {
  db.pragma("cipher='sqlcipher'");
  db.pragma('legacy=4');
  db.pragma(`key=${quote(password)}`);
};

export const validatePassword = (password: string): void => {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Das Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen lang sein.`);
  }
};

// Opens `file` (with `password` if given) and runs a trivial query.
export const canOpenDatabase = (Database: DatabaseCtor, file: string, password: string | null): boolean => {
  let db: DatabaseType.Database | null = null;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
    if (password !== null) applyDatabaseKey(db, password);
    db.prepare('SELECT COUNT(*) FROM sqlite_master').get();
    return true;
  } catch {
    return false;
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
};

// Encrypts a plaintext database file in place. The database must not be open
// elsewhere. Re-keying is silently ignored in WAL mode, so the journal mode
// is switched to DELETE first and the result is verified.
export const encryptDatabaseFile = (Database: DatabaseCtor, file: string, password: string): void => {
  if (!isPlainSqliteFile(file)) throw new Error(`Datei ist nicht unverschlüsselt: ${file}`);
  const db = new Database(file, { fileMustExist: true });
  try {
    db.pragma('journal_mode = DELETE');
    db.pragma("cipher='sqlcipher'");
    db.pragma('legacy=4');
    db.pragma(`rekey=${quote(password)}`);
  } finally {
    db.close();
  }
  if (isPlainSqliteFile(file) || !canOpenDatabase(Database, file, password)) {
    throw new Error(`Verschlüsselung fehlgeschlagen: ${file}`);
  }
};

// Changes the password of an encrypted database file (or decrypts it when
// `newPassword` is null).
export const rekeyDatabaseFile = (
  Database: DatabaseCtor,
  file: string,
  oldPassword: string,
  newPassword: string | null,
): void => {
  const db = new Database(file, { fileMustExist: true });
  try {
    applyDatabaseKey(db, oldPassword);
    db.prepare('SELECT COUNT(*) FROM sqlite_master').get();
    db.pragma('journal_mode = DELETE');
    db.pragma(`rekey=${quote(newPassword ?? '')}`);
  } finally {
    db.close();
  }
  const ok = newPassword === null ? isPlainSqliteFile(file) : canOpenDatabase(Database, file, newPassword);
  if (!ok) throw new Error(`Passwortänderung fehlgeschlagen: ${file}`);
};

// Consistent copy of an open database; an encrypted database yields an
// encrypted copy with the same key (db.backup() does not support that).
export const snapshotDatabase = (db: DatabaseType.Database, dest: string): void => {
  if (fs.existsSync(dest)) throw new Error(`Ziel existiert bereits: ${dest}`);
  db.exec(`VACUUM INTO ${quote(dest)}`);
};

// --- File encryption (PDFs) ---

export const newSalt = (): string => crypto.randomBytes(16).toString('base64');

export const deriveFileKey = (password: string, saltBase64: string): Buffer =>
  crypto.scryptSync(password, Buffer.from(saltBase64, 'base64'), 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

export const isEncryptedBuffer = (data: Uint8Array): boolean =>
  data.length >= FILE_MAGIC.length + IV_LENGTH + TAG_LENGTH && Buffer.from(data.subarray(0, FILE_MAGIC.length)).equals(FILE_MAGIC);

export const encryptBuffer = (key: Buffer, plain: Uint8Array): Buffer => {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(FILE_MAGIC);
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([FILE_MAGIC, iv, cipher.getAuthTag(), ct]);
};

export const decryptBuffer = (key: Buffer, data: Uint8Array): Buffer => {
  if (!isEncryptedBuffer(data)) throw new Error('Keine verschlüsselte Billme-Datei.');
  const buf = Buffer.from(data);
  const iv = buf.subarray(FILE_MAGIC.length, FILE_MAGIC.length + IV_LENGTH);
  const tag = buf.subarray(FILE_MAGIC.length + IV_LENGTH, FILE_MAGIC.length + IV_LENGTH + TAG_LENGTH);
  const ct = buf.subarray(FILE_MAGIC.length + IV_LENGTH + TAG_LENGTH);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(FILE_MAGIC);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(ct), decipher.final()]);
  } catch (error) {
    throw new Error(`Datei kann nicht entschlüsselt werden (falsches Passwort oder beschädigt): ${errMsg(error)}`);
  }
};

// Encrypts `file` in place to `file + .enc` and removes the plaintext.
export const encryptFileInPlace = (key: Buffer, file: string): string => {
  const target = file + ENCRYPTED_FILE_SUFFIX;
  const tmp = `${target}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, encryptBuffer(key, fs.readFileSync(file)), { mode: 0o600 });
  fs.renameSync(tmp, target);
  fs.rmSync(file, { force: true });
  return target;
};

// Re-encrypts an encrypted file with a new key (password change).
export const reencryptFile = (oldKey: Buffer, newKey: Buffer, file: string): void => {
  const plain = decryptBuffer(oldKey, fs.readFileSync(file));
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, encryptBuffer(newKey, plain), { mode: 0o600 });
  fs.renameSync(tmp, file);
};

// --- Data key for files ---
// Files are encrypted with a random 256-bit data key. The data key is stored
// in the folder's marker, encrypted ("wrapped") with a key derived from the
// password. Changing the password only re-wraps the data key.

export interface WrappedDataKey {
  version: 1;
  salt: string; // base64, scrypt salt for the password-derived key
  wrappedKey: string; // base64, encryptBuffer(passwordKey, dataKey)
}

export const createWrappedDataKey = (password: string): { info: WrappedDataKey; dataKey: Buffer } => {
  const dataKey = crypto.randomBytes(32);
  const salt = newSalt();
  const wrapped = encryptBuffer(deriveFileKey(password, salt), dataKey);
  return { info: { version: 1, salt, wrappedKey: wrapped.toString('base64') }, dataKey };
};

// Throws on a wrong password.
export const unwrapDataKey = (password: string, info: WrappedDataKey): Buffer =>
  decryptBuffer(deriveFileKey(password, info.salt), Buffer.from(info.wrappedKey, 'base64'));

export const rewrapDataKey = (dataKey: Buffer, newPassword: string): WrappedDataKey => {
  const salt = newSalt();
  return { version: 1, salt, wrappedKey: encryptBuffer(deriveFileKey(newPassword, salt), dataKey).toString('base64') };
};
