// Electron side of the data folder feature: resolving the folder at startup
// (with a dialog when it is unreachable) and moving it at runtime.
import { app, dialog, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { backupSqlite } from '../db/backup';
import {
  applyDatabaseKey,
  canOpenDatabase,
  encryptDatabaseFile,
  isPlainSqliteFile,
  looksLikeEncryptedDatabase,
  rekeyDatabaseFile,
} from './dataCrypto';
import { logger } from '../utils/logger';
import {
  checkDataDirAvailability,
  cleanupOldDataDir,
  copyDataDir,
  ensureMarker,
  inspectTarget,
  isSqliteFile,
  readMarker,
  readStorageConfig,
  restoreDatabaseFile,
  writeMarker,
  samePath,
  writeStorageConfig,
  type InspectResult,
  type StorageConfig,
} from './storage';

const errMsg = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export interface StorageStatus {
  supported: boolean;
  dataDir: string;
  defaultDir: string;
  configured: boolean;
  isDefault: boolean;
}

// Restart the app. Inside an AppImage the running binary lives in a temporary
// mount that disappears on exit, so relaunch the AppImage file itself.
export const relaunchApp = (): void => {
  // E2E runs restart the app themselves; a relaunched copy would be orphaned.
  if (process.env.BILLME_E2E && !app.isPackaged) {
    app.exit(0);
    return;
  }
  const appImage = process.env.APPIMAGE;
  if (appImage) {
    app.relaunch({ execPath: appImage, args: process.argv.slice(1) });
  } else {
    app.relaunch();
  }
  app.exit(0);
};

// Resolve the data folder before the database is opened. Returns null if the
// user chose to quit. Never falls back to an empty database silently.
export const resolveDataDirAtStartup = (opts: {
  configDir: string;
  dbFileName: string;
}): { dataDir: string; config: StorageConfig } | null => {
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { config, corrupt } = readStorageConfig(opts.configDir);
    const isDefault = samePath(config.dataDir, opts.configDir);
    const availability = corrupt
      ? 'missing'
      : checkDataDirAvailability(config.dataDir, { isDefault, dbFileName: opts.dbFileName });

    if (availability === 'ok') {
      ensureMarker(config.dataDir);
      return { dataDir: config.dataDir, config };
    }

    logger.warn('Storage', 'Data folder not available', { dataDir: config.dataDir, availability, corrupt });

    const detail = corrupt
      ? 'Die Datei mit dem Speicherort (storage.json) ist beschädigt. Bitte den Billme-Datenordner auswählen.'
      : availability === 'not-writable'
        ? `${config.dataDir}\n\nIn den Ordner kann nicht geschrieben werden. Ist das Laufwerk schreibgeschützt eingehängt?`
        : `${config.dataDir}\n\nIst die externe Festplatte angeschlossen bzw. die verschlüsselte Partition entsperrt?`;

    const choice = dialog.showMessageBoxSync({
      type: 'warning',
      title: 'Datenordner nicht erreichbar',
      message: 'Der Billme-Datenordner ist nicht erreichbar.',
      detail,
      buttons: ['Erneut versuchen', 'Anderen Ordner wählen…', 'Beenden'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });

    if (choice === 2) return null;
    if (choice === 0) continue;

    const picked = dialog.showOpenDialogSync({
      title: 'Billme-Datenordner wählen',
      properties: ['openDirectory', 'createDirectory'],
    });
    const pickedDir = picked?.[0];
    if (!pickedDir) continue;

    const inspection = inspectTarget(pickedDir, { currentDir: null, dbFileName: opts.dbFileName });
    if (inspection.error) {
      dialog.showMessageBoxSync({
        type: 'error',
        title: 'Ordner nicht verwendbar',
        message: inspection.error,
        detail: inspection.targetDir,
        buttons: ['OK'],
        noLink: true,
      });
      continue;
    }

    if (!inspection.hasDatabase) {
      const confirm = dialog.showMessageBoxSync({
        type: 'question',
        title: 'Keine Billme-Daten gefunden',
        message: 'In diesem Ordner gibt es noch keine Billme-Daten.',
        detail: `${inspection.targetDir}\n\nMit einer leeren Datenbank neu beginnen?`,
        buttons: ['Leer beginnen', 'Abbrechen'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      });
      if (confirm !== 0) continue;
    }

    try {
      fs.mkdirSync(inspection.targetDir, { recursive: true });
      ensureMarker(inspection.targetDir);
      writeStorageConfig(opts.configDir, {
        version: 1,
        dataDir: inspection.targetDir,
        configured: true,
        pendingCleanup: null,
      });
    } catch (error) {
      dialog.showMessageBoxSync({
        type: 'error',
        title: 'Speicherort konnte nicht gesetzt werden',
        message: errMsg(error),
        buttons: ['OK'],
        noLink: true,
      });
    }
  }
};

// After a successful start from the new folder, delete the Billme files left in
// the previous one. Retried on the next start if the old folder is unreachable.
export const finishPendingCleanup = (opts: {
  configDir: string;
  dataDir: string;
  dbFileName: string;
}): void => {
  const { config } = readStorageConfig(opts.configDir);
  const oldDir = config.pendingCleanup;
  if (!oldDir) return;
  if (samePath(oldDir, opts.dataDir)) {
    writeStorageConfig(opts.configDir, { ...config, pendingCleanup: null });
    return;
  }
  if (!fs.existsSync(oldDir)) {
    logger.info('Storage', 'Old data folder not reachable, cleanup postponed', { oldDir });
    return;
  }
  try {
    cleanupOldDataDir(oldDir, { dbFileName: opts.dbFileName, configDir: opts.configDir });
    writeStorageConfig(opts.configDir, { ...config, pendingCleanup: null });
    logger.info('Storage', 'Old data folder cleaned up', { oldDir });
  } catch (error) {
    logger.warn('Storage', 'Cleanup of old data folder failed', { oldDir, error: errMsg(error) });
  }
};

// Opens a database file read-only, with `key` if the file is encrypted.
const openReadonly = (file: string, key: string | null): Database.Database => {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  if (key && !isPlainSqliteFile(file)) applyDatabaseKey(db, key);
  return db;
};

// Compares an open source database with a copied file: integrity check and the
// row count of every table must match.
const verifyCopiedDb = (source: Database.Database, copyPath: string, key: string | null): void => {
  const copy = openReadonly(copyPath, key);
  try {
    const integrity = copy.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') throw new Error(`Integritätsprüfung fehlgeschlagen: ${String(integrity)}`);
    const tables = source
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as Array<{ name: string }>;
    for (const { name } of tables) {
      const quoted = `"${name.replace(/"/g, '""')}"`;
      const a = (source.prepare(`SELECT COUNT(*) AS c FROM ${quoted}`).get() as { c: number }).c;
      const b = (copy.prepare(`SELECT COUNT(*) AS c FROM ${quoted}`).get() as { c: number }).c;
      if (a !== b) throw new Error(`Tabelle ${name}: ${a} Zeilen im Original, ${b} in der Kopie`);
    }
  } finally {
    copy.close();
  }
};

export interface DatabaseSummary {
  path: string;
  sizeBytes: number;
  modifiedAt: string;
  isBillme: boolean;
  companyName: string | null;
  clients: number;
  invoices: number;
  offers: number;
  lastActivity: string | null;
  // Encrypted and not readable with the given/current password.
  encrypted: boolean;
  error?: string;
}

// Read-only look into a database file: is it Billme, and what does it hold?
// Never throws; problems are reported in `error`.
export const summarizeDatabase = (file: string, key: string | null = null): DatabaseSummary => {
  const summary: DatabaseSummary = {
    path: file,
    sizeBytes: 0,
    modifiedAt: '',
    isBillme: false,
    companyName: null,
    clients: 0,
    invoices: 0,
    offers: 0,
    lastActivity: null,
    encrypted: false,
  };
  try {
    const stat = fs.statSync(file);
    summary.sizeBytes = stat.size;
    summary.modifiedAt = stat.mtime.toISOString();
  } catch (error) {
    return { ...summary, error: `Datei nicht lesbar: ${errMsg(error)}` };
  }
  const plain = isSqliteFile(file);
  if (!plain && !looksLikeEncryptedDatabase(file)) return { ...summary, error: 'Keine SQLite-Datenbank.' };
  if (!plain && !(key && canOpenDatabase(Database, file, key))) {
    return {
      ...summary,
      encrypted: true,
      error: 'Verschlüsselt mit einem anderen Passwort – bitte das Passwort dieser Datenbank eingeben.',
    };
  }

  let db: Database.Database | null = null;
  try {
    db = openReadonly(file, key);
    const tables = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map(
        (r) => r.name,
      ),
    );
    if (!tables.has('invoices') || !tables.has('settings') || !tables.has('clients')) {
      return { ...summary, error: 'Die Datei ist keine Billme-Datenbank.' };
    }
    const count = (table: string) =>
      tables.has(table) ? (db!.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c : 0;
    summary.isBillme = true;
    summary.clients = count('clients');
    summary.invoices = count('invoices');
    summary.offers = count('offers');
    const settingsRow = db.prepare('SELECT settings_json FROM settings WHERE id = 1').get() as
      | { settings_json: string }
      | undefined;
    if (settingsRow) {
      try {
        const name = JSON.parse(settingsRow.settings_json)?.company?.name;
        summary.companyName = typeof name === 'string' && name.trim() ? name.trim() : null;
      } catch {
        // ignore broken settings JSON
      }
    }
    if (tables.has('audit_log')) {
      const row = db.prepare('SELECT MAX(ts) AS ts FROM audit_log').get() as { ts: string | null };
      summary.lastActivity = row.ts ?? null;
    }
    return summary;
  } catch (error) {
    return { ...summary, isBillme: false, error: `Datenbank nicht lesbar: ${errMsg(error)}` };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
};

// Throws unless `file` is an intact Billme database (readable with `key`).
const verifyRestorableDb = (file: string, key: string | null): void => {
  const copy = openReadonly(file, key);
  try {
    const integrity = copy.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') throw new Error(`Integritätsprüfung fehlgeschlagen: ${String(integrity)}`);
  } finally {
    copy.close();
  }
  const summary = summarizeDatabase(file, key);
  if (!summary.isBillme) throw new Error(summary.error ?? 'Die Datei ist keine Billme-Datenbank.');
};

class BackupPasswordRequiredError extends Error {}

// Brings a restored copy to the current encryption state: plaintext backups
// are encrypted with the current password, backups with another password are
// re-keyed (needs `backupPassword`), and in an unencrypted folder encrypted
// backups are decrypted.
const prepareRestoredCopy = (copy: string, currentKey: string | null, backupPassword?: string): void => {
  if (isPlainSqliteFile(copy)) {
    if (currentKey) encryptDatabaseFile(Database, copy, currentKey);
  } else if (!(currentKey && canOpenDatabase(Database, copy, currentKey))) {
    if (!backupPassword) {
      throw new BackupPasswordRequiredError('Das Backup ist mit einem anderen Passwort verschlüsselt.');
    }
    if (!canOpenDatabase(Database, copy, backupPassword)) throw new Error('Das Backup-Passwort ist falsch.');
    rekeyDatabaseFile(Database, copy, backupPassword, currentKey);
  }
  verifyRestorableDb(copy, currentKey);
};

export type StorageInspectResult = InspectResult & { database?: DatabaseSummary };

export interface StorageController {
  getStatus(): StorageStatus;
  inspect(picked: string): StorageInspectResult;
  keepCurrent(): void;
  relocate(picked: string, mode: 'move' | 'useExisting'): Promise<{ ok: boolean; restarting: boolean; error?: string }>;
  inspectBackup(file: string, password?: string): DatabaseSummary;
  restoreBackup(
    backupPath: string,
    targetPath?: string,
    backupPassword?: string,
  ): Promise<{ ok: boolean; restarting: boolean; error?: string; needsPassword?: boolean }>;
  openDataDir(): Promise<void>;
}

export const createStorageController = (deps: {
  configDir: string;
  dbFileName: string;
  getDataDir: () => string;
  // Treat the location as confirmed (E2E runs must not see the setup step).
  forceConfigured: boolean;
  getDb: () => Database.Database;
  closeDb: () => void;
  // Password of the encrypted data folder (null = unencrypted).
  getDbKey: () => string | null;
  // Block new DB access and stop background jobs; `release` undoes it.
  lock: () => void;
  release: () => void;
}): StorageController => {
  const currentConfig = (): StorageConfig => readStorageConfig(deps.configDir).config;

  const scheduleRestart = () => {
    // Give the IPC reply time to reach the renderer before exiting.
    setTimeout(() => {
      try {
        deps.closeDb();
      } catch (error) {
        logger.warn('Storage', 'Failed to close DB before restart', { error: errMsg(error) });
      }
      relaunchApp();
    }, 400);
  };

  const inspect = (picked: string): StorageInspectResult => {
    const result = inspectTarget(picked, { currentDir: deps.getDataDir(), dbFileName: deps.dbFileName });
    if (!result.hasDatabase) return result;
    return { ...result, database: summarizeDatabase(path.join(result.targetDir, deps.dbFileName), deps.getDbKey()) };
  };

  const keepCurrent = () => {
    writeStorageConfig(deps.configDir, {
      ...currentConfig(),
      dataDir: deps.getDataDir(),
      configured: true,
    });
  };

  return {
    getStatus() {
      const dataDir = deps.getDataDir();
      return {
        supported: true,
        dataDir,
        defaultDir: deps.configDir,
        configured: deps.forceConfigured || currentConfig().configured,
        isDefault: samePath(dataDir, deps.configDir),
      };
    },

    inspect,

    keepCurrent,

    async relocate(picked, mode) {
      const inspection = inspect(picked);
      if (inspection.error) return { ok: false, restarting: false, error: inspection.error };
      if (inspection.isCurrent) {
        keepCurrent();
        return { ok: true, restarting: false };
      }

      const fromDir = deps.getDataDir();
      const toDir = inspection.targetDir;

      if (mode === 'useExisting') {
        if (!inspection.hasDatabase) {
          return { ok: false, restarting: false, error: 'Im gewählten Ordner gibt es keine Billme-Datenbank.' };
        }
        try {
          ensureMarker(toDir);
          writeStorageConfig(deps.configDir, { version: 1, dataDir: toDir, configured: true, pendingCleanup: null });
        } catch (error) {
          return { ok: false, restarting: false, error: errMsg(error) };
        }
        logger.info('Storage', 'Switching to existing data folder', { fromDir, toDir });
        scheduleRestart();
        return { ok: true, restarting: true };
      }

      if (inspection.hasDatabase) {
        return {
          ok: false,
          restarting: false,
          error: 'Im Zielordner liegt bereits eine Billme-Datenbank. Diese öffnen oder einen anderen Ordner wählen.',
        };
      }

      deps.lock();
      try {
        const db = deps.getDb();
        await copyDataDir({
          fromDir,
          toDir,
          dbFileName: deps.dbFileName,
          snapshotDb: (dest) => backupSqlite(db, dest),
          verifyDb: (copyPath) => verifyCopiedDb(db, copyPath, deps.getDbKey()),
        });
        writeStorageConfig(deps.configDir, {
          version: 1,
          dataDir: toDir,
          configured: true,
          pendingCleanup: fromDir,
        });
      } catch (error) {
        deps.release();
        logger.warn('Storage', 'Moving data folder failed', { fromDir, toDir, error: errMsg(error) });
        return { ok: false, restarting: false, error: errMsg(error) };
      }

      logger.info('Storage', 'Data folder copied, restarting', { fromDir, toDir });
      scheduleRestart();
      return { ok: true, restarting: true };
    },

    inspectBackup(file, password) {
      return summarizeDatabase(path.resolve(file), password ?? deps.getDbKey());
    },

    async restoreBackup(backupPath, targetPath, backupPassword) {
      const backupFile = path.resolve(backupPath);
      const currentKey = deps.getDbKey();
      const backupSummary = summarizeDatabase(backupFile, backupPassword ?? currentKey);
      if (backupSummary.encrypted) {
        return {
          ok: false,
          restarting: false,
          needsPassword: true,
          error: backupPassword ? 'Das Backup-Passwort ist falsch.' : backupSummary.error,
        };
      }
      if (!backupSummary.isBillme) {
        return { ok: false, restarting: false, error: backupSummary.error ?? 'Keine Billme-Datenbank.' };
      }
      const prepareCopy = (copy: string) => prepareRestoredCopy(copy, currentKey, backupPassword);
      const passwordResult = (error: unknown) =>
        error instanceof BackupPasswordRequiredError
          ? { ok: false, restarting: false, needsPassword: true, error: error.message }
          : { ok: false, restarting: false, error: errMsg(error) };

      const currentDir = deps.getDataDir();
      let targetDir = currentDir;
      if (targetPath) {
        const inspection = inspect(targetPath);
        if (inspection.error) return { ok: false, restarting: false, error: inspection.error };
        if (inspection.hasDatabase && !inspection.isCurrent) {
          return {
            ok: false,
            restarting: false,
            error: 'Im Zielordner liegt bereits eine Billme-Datenbank. Bitte einen leeren Ordner wählen oder diese Datenbank öffnen.',
          };
        }
        targetDir = inspection.targetDir;
      }
      const intoCurrent = samePath(targetDir, currentDir);

      if (intoCurrent) {
        // Replace the open database: block access, close it, swap the file.
        deps.lock();
        try {
          deps.closeDb();
          const safetyCopy = restoreDatabaseFile({
            backupPath: backupFile,
            targetDir,
            dbFileName: deps.dbFileName,
            verifyDb: prepareCopy,
            safetyCopyDir: path.join(targetDir, 'backups'),
          });
          logger.info('Storage', 'Backup restored into current data folder', { safetyCopy: Boolean(safetyCopy) });
        } catch (error) {
          deps.release();
          logger.warn('Storage', 'Restore failed', { error: errMsg(error) });
          return passwordResult(error);
        }
      } else {
        // New, empty data folder: the current data stays untouched where it is.
        try {
          restoreDatabaseFile({
            backupPath: backupFile,
            targetDir,
            dbFileName: deps.dbFileName,
            verifyDb: prepareCopy,
            safetyCopyDir: path.join(targetDir, 'backups'),
          });
          // Same encryption as the current folder: copy its marker (folder id
          // for the keyring entry, wrapped data key).
          const currentMarker = readMarker(currentDir);
          if (currentKey && currentMarker?.encryption) writeMarker(targetDir, currentMarker);
        } catch (error) {
          logger.warn('Storage', 'Restore into new folder failed', { error: errMsg(error) });
          return passwordResult(error);
        }
        logger.info('Storage', 'Backup restored into new data folder', { backupFile, targetDir });
      }

      try {
        writeStorageConfig(deps.configDir, { version: 1, dataDir: targetDir, configured: true, pendingCleanup: null });
      } catch (error) {
        logger.warn('Storage', 'Writing storage config after restore failed', { error: errMsg(error) });
        // The current database is already replaced (and locked): restart anyway.
        if (!intoCurrent) return { ok: false, restarting: false, error: errMsg(error) };
      }
      scheduleRestart();
      return { ok: true, restarting: true };
    },

    async openDataDir() {
      const result = await shell.openPath(path.resolve(deps.getDataDir()));
      if (result) throw new Error(result);
    },
  };
};
