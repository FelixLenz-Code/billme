// Electron side of the data folder feature: resolving the folder at startup
// (with a dialog when it is unreachable) and moving it at runtime.
import { app, dialog, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { backupSqlite } from '../db/backup';
import { logger } from '../utils/logger';
import {
  checkDataDirAvailability,
  cleanupOldDataDir,
  copyDataDir,
  ensureMarker,
  inspectTarget,
  readStorageConfig,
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

// Compares an open source database with a copied file: integrity check and the
// row count of every table must match.
const verifyCopiedDb = (source: Database.Database, copyPath: string): void => {
  const copy = new Database(copyPath, { readonly: true, fileMustExist: true });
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

export interface StorageController {
  getStatus(): StorageStatus;
  inspect(picked: string): InspectResult;
  keepCurrent(): void;
  relocate(picked: string, mode: 'move' | 'useExisting'): Promise<{ ok: boolean; restarting: boolean; error?: string }>;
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

  const inspect = (picked: string) =>
    inspectTarget(picked, { currentDir: deps.getDataDir(), dbFileName: deps.dbFileName });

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
          verifyDb: (copyPath) => verifyCopiedDb(db, copyPath),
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

    async openDataDir() {
      const result = await shell.openPath(path.resolve(deps.getDataDir()));
      if (result) throw new Error(result);
    },
  };
};
