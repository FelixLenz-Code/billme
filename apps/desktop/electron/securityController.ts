// Encryption of the data folder at runtime: unlock (keyring or password),
// first-time encryption of an existing folder, password change.
import fs from 'fs';
import path from 'path';
import type DatabaseType from 'better-sqlite3';
import { logger } from '../utils/logger';
import { dataPasswordStore } from './secrets';
import {
  ENCRYPTED_FILE_SUFFIX,
  canOpenDatabase,
  createWrappedDataKey,
  encryptDatabaseFile,
  encryptFileInPlace,
  isPlainSqliteFile,
  looksLikeEncryptedDatabase,
  rekeyDatabaseFile,
  rewrapDataKey,
  unwrapDataKey,
  validatePassword,
} from './dataCrypto';
import { ensureMarker, readMarker, writeMarker } from './storage';

type DatabaseCtor = new (file: string, options?: DatabaseType.Options) => DatabaseType.Database;

const errMsg = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export interface SecurityStatus {
  supported: boolean;
  encrypted: boolean;
  locked: boolean;
  // Password is asked at every start (not kept in the keyring).
  askOnStart: boolean;
}

export interface SecurityController {
  getStatus(): SecurityStatus;
  // Keyring unlock at startup. true = database can be opened now.
  tryAutoUnlock(): Promise<boolean>;
  unlock(password: string, remember: boolean): Promise<{ ok: boolean; error?: string }>;
  enable(password: string, askOnStart?: boolean): Promise<{ ok: boolean; restarting: boolean; error?: string }>;
  setAskOnStart(enabled: boolean): Promise<{ ok: boolean; error?: string }>;
  changePassword(current: string, next: string): Promise<{ ok: boolean; error?: string }>;
  // Encrypts plaintext backups/exports left behind (e.g. after an interruption).
  sweepPlaintext(): void;
  dbKey(): string | null;
  fileKey(): Buffer | null;
}

const listFilesRecursive = (dir: string): string[] => {
  const out: string[] = [];
  const walk = (d: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) out.push(full);
    }
  };
  walk(dir);
  return out;
};

export const createSecurityController = (deps: {
  getDataDir: () => string;
  dbFileName: string;
  Database: DatabaseCtor;
  getDb: () => DatabaseType.Database;
  isDbOpen: () => boolean;
  closeDb: () => void;
  lock: () => void;
  release: () => void;
  // Called after a successful manual unlock (open DB, start services, reload UI).
  onUnlocked: () => Promise<void> | void;
  restart: () => void;
}): SecurityController => {
  let password: string | null = null;
  let dataKey: Buffer | null = null;
  let locked = false;

  const dbFile = () => path.join(deps.getDataDir(), deps.dbFileName);
  const marker = () => readMarker(deps.getDataDir());

  // Verifies `pw` against the folder: database (if present) and data key.
  const checkPassword = (pw: string): Buffer | null => {
    const info = marker()?.encryption;
    if (!info) return null;
    let key: Buffer;
    try {
      key = unwrapDataKey(pw, info);
    } catch {
      return null;
    }
    if (fs.existsSync(dbFile()) && !canOpenDatabase(deps.Database, dbFile(), pw)) return null;
    return key;
  };

  const sweepPlaintext = () => {
    if (!password || !dataKey) return;
    const dir = deps.getDataDir();
    for (const file of listFilesRecursive(path.join(dir, 'backups'))) {
      if (!/\.(sqlite|sqlite3|db)$/i.test(file) || !isPlainSqliteFile(file)) continue;
      try {
        encryptDatabaseFile(deps.Database, file, password);
      } catch (error) {
        logger.warn('Security', 'Could not encrypt backup', { file: path.basename(file), error: errMsg(error) });
      }
    }
    for (const file of listFilesRecursive(path.join(dir, 'exports'))) {
      if (file.endsWith(ENCRYPTED_FILE_SUFFIX) || /\.tmp-\d+$/.test(file)) continue;
      try {
        encryptFileInPlace(dataKey, file);
      } catch (error) {
        logger.warn('Security', 'Could not encrypt export', { file: path.basename(file), error: errMsg(error) });
      }
    }
  };

  return {
    getStatus: () => {
      const m = marker();
      return { supported: true, encrypted: Boolean(m?.encryption), locked, askOnStart: Boolean(m?.encryption && m.askPassword) };
    },

    async tryAutoUnlock() {
      const m = marker();
      if (!m?.encryption) {
        locked = false;
        return true;
      }
      if (m.askPassword) {
        // App password: never unlock from the keyring, even if an old entry exists.
        await dataPasswordStore.delete(m.id).catch(() => undefined);
        locked = true;
        return false;
      }
      try {
        const stored = await dataPasswordStore.get(m.id);
        const key = stored ? checkPassword(stored) : null;
        if (stored && key) {
          password = stored;
          dataKey = key;
          locked = false;
          return true;
        }
      } catch (error) {
        logger.warn('Security', 'Keyring not available', { error: errMsg(error) });
      }
      locked = true;
      return false;
    },

    async unlock(pw, remember) {
      if (!locked) return { ok: true };
      const key = checkPassword(pw);
      if (!key) return { ok: false, error: 'Das Passwort ist falsch.' };
      password = pw;
      dataKey = key;
      locked = false;
      if (remember && !marker()?.askPassword) {
        try {
          await dataPasswordStore.set(marker()!.id, pw);
        } catch (error) {
          logger.warn('Security', 'Could not store password in keyring', { error: errMsg(error) });
        }
      }
      await deps.onUnlocked();
      return { ok: true };
    },

    async enable(pw, askOnStart = false) {
      try {
        validatePassword(pw);
      } catch (error) {
        return { ok: false, restarting: false, error: errMsg(error) };
      }
      if (marker()?.encryption) return { ok: false, restarting: false, error: 'Der Datenordner ist bereits verschlüsselt.' };
      const dir = deps.getDataDir();
      ensureMarker(dir);
      const current = marker()!;

      // The password goes to the keyring first: if that fails nothing changes.
      // With an app password it is asked at every start instead.
      if (!askOnStart) {
        try {
          await dataPasswordStore.set(current.id, pw);
        } catch (error) {
          return {
            ok: false,
            restarting: false,
            error: `Das Passwort konnte nicht im Schlüsselbund gespeichert werden: ${errMsg(error)}`,
          };
        }
      }

      deps.lock();
      try {
        deps.closeDb();
        encryptDatabaseFile(deps.Database, dbFile(), pw);
      } catch (error) {
        deps.release();
        logger.warn('Security', 'Enabling encryption failed', { error: errMsg(error) });
        return { ok: false, restarting: false, error: `Verschlüsselung fehlgeschlagen: ${errMsg(error)}` };
      }
      const { info, dataKey: newKey } = createWrappedDataKey(pw);
      writeMarker(dir, { ...current, encryption: info, ...(askOnStart ? { askPassword: true } : {}) });
      password = pw;
      dataKey = newKey;
      sweepPlaintext();
      logger.info('Security', 'Data folder encrypted');
      deps.restart();
      return { ok: true, restarting: true };
    },

    async changePassword(currentPw, nextPw) {
      try {
        validatePassword(nextPw);
      } catch (error) {
        return { ok: false, error: errMsg(error) };
      }
      const m = marker();
      if (!m?.encryption || !password || !dataKey) return { ok: false, error: 'Der Datenordner ist nicht verschlüsselt.' };
      if (currentPw !== password) return { ok: false, error: 'Das aktuelle Passwort ist falsch.' };

      deps.lock();
      try {
        // Live database: re-key in place (atomic inside SQLite).
        const db = deps.getDb();
        db.pragma(`rekey='${nextPw.replace(/'/g, "''")}'`);
        // Files: only the data key is re-wrapped.
        writeMarker(deps.getDataDir(), { ...m, encryption: rewrapDataKey(dataKey, nextPw) });
        password = nextPw;
        if (!m.askPassword) {
          await dataPasswordStore.set(m.id, nextPw).catch((error) =>
            logger.warn('Security', 'Could not update keyring', { error: errMsg(error) }),
          );
        }
        // Backups: re-key those encrypted with the old password; older ones keep theirs.
        let kept = 0;
        for (const file of listFilesRecursive(path.join(deps.getDataDir(), 'backups'))) {
          if (!looksLikeEncryptedDatabase(file)) continue;
          try {
            rekeyDatabaseFile(deps.Database, file, currentPw, nextPw);
          } catch {
            kept += 1;
          }
        }
        if (kept) logger.info('Security', 'Some backups keep an older password', { count: kept });
        return { ok: true };
      } catch (error) {
        return { ok: false, error: `Passwortänderung fehlgeschlagen: ${errMsg(error)}` };
      } finally {
        deps.release();
      }
    },

    async setAskOnStart(enabled) {
      const m = marker();
      if (!m?.encryption || !password) {
        return { ok: false, error: 'Zuerst die Verschlüsselung einschalten.' };
      }
      if (Boolean(m.askPassword) === enabled) return { ok: true };
      if (enabled) {
        writeMarker(deps.getDataDir(), { ...m, askPassword: true });
        try {
          await dataPasswordStore.delete(m.id);
        } catch (error) {
          logger.warn('Security', 'Could not remove password from keyring', { error: errMsg(error) });
        }
        logger.info('Security', 'App password at start enabled');
        return { ok: true };
      }
      try {
        await dataPasswordStore.set(m.id, password);
      } catch (error) {
        return { ok: false, error: `Das Passwort konnte nicht im Schlüsselbund gespeichert werden: ${errMsg(error)}` };
      }
      const { askPassword: _removed, ...rest } = m;
      writeMarker(deps.getDataDir(), rest);
      logger.info('Security', 'App password at start disabled');
      return { ok: true };
    },

    sweepPlaintext,
    dbKey: () => password,
    fileKey: () => dataKey,
  };
};
