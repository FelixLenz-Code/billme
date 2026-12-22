import { app, BrowserWindow, dialog, ipcMain, screen, session } from 'electron';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  Invoice,
  InvoiceElement,
} from '../types';
import { initDb, getDb, closeDb } from '../db/connection';
import { upsertInvoice } from '../db/invoicesRepo';
import {
  MOCK_ARTICLES,
  MOCK_CLIENTS,
  MOCK_INVOICES,
  MOCK_RECURRING_PROFILES,
  MOCK_SETTINGS,
} from '../data/mockData';
import { upsertClient } from '../db/clientsRepo';
import { upsertArticle } from '../db/articlesRepo';
import { upsertRecurringProfile } from '../db/recurringRepo';
import { setSettings, getSettings, setBackupStatus } from '../db/settingsRepo';
import { runBackup, retryOffsite, withinMinInterval } from './backupRunner';
import { secrets } from './secrets';
import {
  getActiveTemplate,
  listTemplates,
  setActiveTemplateId,
  upsertTemplate,
} from '../db/templatesRepo';
import { INITIAL_INVOICE_TEMPLATE, INITIAL_OFFER_TEMPLATE } from '../constants';
import { registerIpcHandlers } from './ipcHandlers';
import { computeInitialBounds, createDisplayZoom } from './displayZoom';
import { startPortalDecisionPolling } from './portalDecisionPolling';
import { startDunningScheduler, stopDunningScheduler } from './dunningScheduler';
import { startRecurringScheduler, stopRecurringScheduler } from './recurringScheduler';
import { initAutoUpdater } from './updater';
import { initNotificationPush } from './notifications';
import { logger } from '../utils/logger';
import { PRODUCT_PROFILE } from '../productProfile';
import {
  createStorageController,
  finishPendingCleanup,
  relaunchApp,
  resolveDataDirAtStartup,
  type StorageController,
} from './storageController';
import { createSecurityController, type SecurityController } from './securityController';
import { cleanupViewerCopies } from './exportStore';
import Database from 'better-sqlite3';

const appDir = path.dirname(fileURLToPath(import.meta.url));
// Never treat a packaged build (e.g. the AppImage) as dev, even if stray
// VITE_DEV_SERVER_URL / ELECTRON_RENDERER_URL env vars leak in. This guards the
// mock/example data seeding below so it can only ever run in real development.
const isDev =
  !app.isPackaged &&
  Boolean(process.env.VITE_DEV_SERVER_URL || process.env.ELECTRON_RENDERER_URL);

app.setName(PRODUCT_PROFILE.appName);

// Electron's userData folder: Chromium profile + storage.json (where the data lives).
let configDir: string | null = null;
// User-selectable data folder: database, backups, exports, logs.
let dataDir: string | null = null;
let storageController: StorageController | null = null;
let securityController: SecurityController | null = null;
// false until the database is open (stays false while an encrypted folder is locked).
let dbReady = false;
// Set while the data folder is being moved: no new database access.
let storageLocked = false;
let portalSyncStop: (() => void) | null = null;
let mainWindow: BrowserWindow | null = null;
// Set once the app is quitting: unsaved edits no longer hold the window open.
let isQuitting = false;

initNotificationPush(() => mainWindow);

const displayZoom = createDisplayZoom(() => configDir);

const createWindow = async () => {
  // Fit the window to the screen: with display scaling (e.g. 150 % on a
  // 1920×1080 screen) a fixed 1280×800 window would not fit.
  const bounds = computeInitialBounds(
    screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea,
  );
  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: bounds.minWidth,
    minHeight: bounds.minHeight,
    show: false,
    frame: false,
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: path.join(appDir, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // The renderer sandbox may only be relaxed for unpackaged E2E runs.
      sandbox: app.isPackaged || !process.env.BILLME_E2E,
    },
  });
  mainWindow = win;
  displayZoom.attach(win);
  let shown = false;
  const showWindow = () => {
    if (shown || win.isDestroyed()) return;
    shown = true;
    if (bounds.maximize) win.maximize();
    win.show();
  };
  win.once('ready-to-show', showWindow);
  // Never stay invisible if the page fails to paint.
  setTimeout(showWindow, 5000);

  const emitWindowState = () => {
    if (!win.isDestroyed()) {
      win.webContents.send('window:maximize-changed', { isMaximized: win.isMaximized() });
    }
  };
  win.on('maximize', emitWindowState);
  win.on('unmaximize', emitWindowState);
  win.webContents.on('did-finish-load', emitWindowState);
  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  // The renderer reports unsaved changes through beforeunload; without this
  // handler Electron would silently ignore the close button.
  win.webContents.on('will-prevent-unload', (event) => {
    const leave =
      isQuitting ||
      dialog.showMessageBoxSync(win, {
        type: 'warning',
        title: 'Ungespeicherte Änderungen',
        message: 'Es gibt ungespeicherte Änderungen.',
        detail: 'Beim Schließen gehen sie verloren.',
        buttons: ['Zurück', 'Verwerfen und schließen'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      }) === 1;
    if (leave) event.preventDefault();
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL || process.env.ELECTRON_RENDERER_URL;
  const isAllowedNavigation = (targetUrl: string): boolean => {
    try {
      const parsed = new URL(targetUrl);
      if (devServerUrl) {
        const allowedOrigin = new URL(devServerUrl).origin;
        return parsed.origin === allowedOrigin;
      }
      return parsed.protocol === 'file:';
    } catch {
      return false;
    }
  };

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedNavigation(url)) {
      return { action: 'allow' };
    }
    logger.warn('Security', 'Blocked window.open navigation', { url });
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (isAllowedNavigation(url)) {
      return;
    }
    event.preventDefault();
    logger.warn('Security', 'Blocked unexpected navigation', { url });
  });

  // Enforce a Content-Security-Policy on the packaged (file://) renderer. It is
  // intentionally skipped in dev, where the Vite dev server / HMR needs eval and
  // a websocket connection that a strict policy would block.
  if (!devServerUrl) {
    const csp = [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
      "form-action 'none'",
    ].join('; ');
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [csp],
        },
      });
    });
  }

  if (devServerUrl) {
    console.log('Loading renderer from', devServerUrl);
    await win.loadURL(devServerUrl);
    if (!process.env.BILLME_E2E) {
      win.webContents.openDevTools({ mode: 'detach' });
    }
    win.webContents.once('did-finish-load', () => {
      console.log('Renderer did-finish-load', win.webContents.getURL());
    });
    return;
  }

  // Ensure the SPA boots at a known route in packaged (file://) mode.
  // Without this, the initial pathname can be ".../index.html", which misses app routes.
  await win.loadFile(path.join(appDir, '../renderer/index.html'), { hash: '/' });
};

const requireDb = () => {
  if (storageLocked) throw new Error('Der Datenordner wird gerade verschoben. Billme startet gleich neu.');
  if (!dataDir) throw new Error('dataDir not initialized');
  if (!dbReady) throw new Error('Billme ist gesperrt. Bitte zuerst das Passwort eingeben.');
  return initDb(dataDir, { dbFileName: PRODUCT_PROFILE.dbFileName, key: securityController?.dbKey() ?? null });
};

// Background jobs that touch the database. Stopped while the data folder moves.
const startBackgroundJobs = () => {
  // Background portal decision sync (polling).
  // First decision wins; desktop remains source-of-truth and logs audit entries on sync.
  try {
    const poller = startPortalDecisionPolling({
      requireDb,
      intervalMs: 60_000,
      logger,
    });
    portalSyncStop = poller.stop;
  } catch (e) {
    logger.warn('Startup', 'Portal sync failed to start', { error: String(e) });
  }

  // Start dunning scheduler for automatic reminder emails
  try {
    startDunningScheduler();
    logger.info('Startup', 'Dunning scheduler started');
  } catch (e) {
    logger.warn('Startup', 'Dunning scheduler failed to start', { error: String(e) });
  }

  // Start recurring invoice scheduler
  try {
    startRecurringScheduler();
    logger.info('Startup', 'Recurring invoice scheduler started');
  } catch (e) {
    logger.warn('Startup', 'Recurring scheduler failed to start', { error: String(e) });
  }
};

const stopBackgroundJobs = () => {
  try {
    portalSyncStop?.();
    portalSyncStop = null;
  } catch (error) {
    logger.warn('Shutdown', 'Failed to stop portal sync', { error: String(error) });
  }
  try {
    stopDunningScheduler();
  } catch (error) {
    logger.warn('Shutdown', 'Failed to stop dunning scheduler', { error: String(error) });
  }
  try {
    stopRecurringScheduler();
  } catch (error) {
    logger.warn('Shutdown', 'Failed to stop recurring scheduler', { error: String(error) });
  }
};

registerIpcHandlers(ipcMain, {
  requireDb,
  getDataDir: () => {
    if (!dataDir) throw new Error('dataDir not initialized');
    return dataDir;
  },
  getStorage: () => {
    if (!storageController) throw new Error('Storage not initialized');
    return storageController;
  },
  getSecurity: () => {
    if (!securityController) throw new Error('Security not initialized');
    return securityController;
  },
  getMainWindow: () => mainWindow,
  displayZoom,
});

// Global error handlers
process.on('unhandledRejection', (reason: unknown, promise: Promise<unknown>) => {
  logger.error('UnhandledRejection', 'Unhandled promise rejection',
    reason instanceof Error ? reason : new Error(String(reason)),
    { promise: promise.toString() }
  );
});

process.on('uncaughtException', (error: Error) => {
  logger.error('UncaughtException', 'Uncaught exception', error);
  // Attempt a graceful renderer reload; if the window is gone or the error is
  // unrecoverable the app will quit after a short delay.
  try {
    mainWindow?.webContents.reload();
  } catch {
    // window may already be destroyed
  }
  setTimeout(() => app.quit(), 3000);
});

app.whenReady().then(async () => {
  // Test-only overrides are ignored in packaged builds.
  const e2eUserDataDir = app.isPackaged ? undefined : process.env.BILLME_E2E_USER_DATA_DIR;
  if (e2eUserDataDir) {
    app.setPath('userData', e2eUserDataDir);
    app.setPath('cache', process.env.BILLME_E2E_CACHE_DIR ?? path.join(e2eUserDataDir, 'cache'));
  } else if (isDev) {
    // In some dev environments, the default userData/cache paths may be unwritable.
    const devBase = path.join(app.getPath('temp'), `${PRODUCT_PROFILE.backupPrefix}-dev`);
    app.setPath('userData', devBase);
    app.setPath('cache', path.join(devBase, 'cache'));
  }

  configDir = app.getPath('userData');
  // The shared logger cannot resolve Electron in the bundled main process and
  // would fall back to <cwd>/.test-logs. Log to the config dir until the data
  // folder is known (switched below).
  logger.setLogDir(path.join(configDir, 'logs'));
  const resolvedStorage = resolveDataDirAtStartup({
    configDir,
    dbFileName: PRODUCT_PROFILE.dbFileName,
  });
  if (!resolvedStorage) {
    // User chose "Beenden" in the "data folder not reachable" dialog.
    app.exit(0);
    return;
  }
  dataDir = resolvedStorage.dataDir;
  logger.setLogDir(path.join(dataDir, 'logs'));
  logger.info('Storage', 'Using data folder', { dataDir });

  const storageConfigDir = configDir;
  storageController = createStorageController({
    configDir: storageConfigDir,
    dbFileName: PRODUCT_PROFILE.dbFileName,
    getDataDir: () => {
      if (!dataDir) throw new Error('dataDir not initialized');
      return dataDir;
    },
    forceConfigured: !app.isPackaged && Boolean(process.env.BILLME_E2E || process.env.BILLME_E2E_USER_DATA_DIR),
    getDb,
    closeDb,
    getDbKey: () => securityController?.dbKey() ?? null,
    lock: () => {
      storageLocked = true;
      stopBackgroundJobs();
    },
    release: () => {
      storageLocked = false;
      startBackgroundJobs();
    },
  });

  // Prepares a freshly opened database (dev seeding, default templates).
  const prepareDatabase = (db: ReturnType<typeof initDb>) => {
    if (isDev) {
      // Dev convenience: seed initial data if DB is empty.
      const invoiceCountRow = db.prepare('SELECT COUNT(*) as c FROM invoices').get() as { c: number };
      if (invoiceCountRow.c === 0) {
        for (const inv of MOCK_INVOICES) {
          try {
            upsertInvoice(db, inv, 'seed');
          } catch (error) {
            logger.debug('Seed', 'Failed to seed invoice', { invoiceId: inv.id, error: String(error) });
          }
        }
      }

      const clientCountRow = db.prepare('SELECT COUNT(*) as c FROM clients').get() as { c: number };
      if (clientCountRow.c === 0) {
        for (const c of MOCK_CLIENTS) {
          try {
            upsertClient(db, c);
          } catch (error) {
            logger.debug('Seed', 'Failed to seed client', { clientId: c.id, error: String(error) });
          }
        }
      }

      const articleCountRow = db.prepare('SELECT COUNT(*) as c FROM articles').get() as { c: number };
      if (articleCountRow.c === 0) {
        for (const a of MOCK_ARTICLES) {
          try {
            upsertArticle(db, a);
          } catch (error) {
            logger.debug('Seed', 'Failed to seed article', { articleId: a.id, error: String(error) });
          }
        }
      }


      const recurringCountRow = db.prepare('SELECT COUNT(*) as c FROM recurring_profiles').get() as {
        c: number;
      };
      if (recurringCountRow.c === 0) {
        for (const p of MOCK_RECURRING_PROFILES) {
          try {
            upsertRecurringProfile(db, p);
          } catch (error) {
            logger.debug('Seed', 'Failed to seed recurring profile', { profileId: p.id, error: String(error) });
          }
        }
      }

      const settingsRow = db.prepare('SELECT 1 FROM settings WHERE id = 1').get() as { 1: 1 } | undefined;
      if (!settingsRow) {
        try {
          setSettings(db, MOCK_SETTINGS);
        } catch (error) {
          logger.debug('Seed', 'Failed to seed settings', { error: String(error) });
        }
      }
    }

    const templateCountRow = db.prepare('SELECT COUNT(*) as c FROM templates').get() as { c: number };
    if (templateCountRow.c === 0) {
      try {
        const invoiceTemplate = upsertTemplate(db, {
          id: 'default-invoice',
          kind: 'invoice',
          name: 'Standard Rechnung',
          elements: INITIAL_INVOICE_TEMPLATE as unknown as InvoiceElement[],
        });
        const offerTemplate = upsertTemplate(db, {
          id: 'default-offer',
          kind: 'offer',
          name: 'Standard Angebot',
          elements: INITIAL_OFFER_TEMPLATE as unknown as InvoiceElement[],
        });
        setActiveTemplateId(db, 'invoice', invoiceTemplate.id);
        setActiveTemplateId(db, 'offer', offerTemplate.id);
      } catch (error) {
        logger.debug('Seed', 'Failed to seed templates', { error: String(error) });
      }
    }
  };

  // Background jobs and the offsite catch-up need an open database.
  const startServices = (db: ReturnType<typeof initDb>) => {
    startBackgroundJobs();

    // Offsite backup catch-up: retry an upload that was left pending in a previous session.
    try {
      const backup = getSettings(db)?.backup;
      if (backup?.enabled && backup.target !== 'local' && backup.pendingOffsiteFile) {
        let pending = backup.pendingOffsiteFile;
        // The data folder may have moved since: look for the file in the current backups folder.
        if (!fs.existsSync(pending)) {
          const relocated = path.join(dataDir!, 'backups', path.basename(pending));
          if (fs.existsSync(relocated)) pending = relocated;
        }
        void (async () => {
          try {
            const webdavPassword =
              backup.target === 'webdav' ? (await secrets.get('backup.webdavPassword')) ?? '' : '';
            const result = await retryOffsite(pending, backup, { webdavPassword });
            setBackupStatus(db, result.status, result.pendingOffsiteFile);
            logger.info('Backup', 'Offsite catch-up attempted', { offsite: result.status.offsite });
          } catch (e) {
            logger.warn('Backup', 'Offsite catch-up failed', { error: String(e) });
          }
        })();
      }
    } catch (e) {
      logger.warn('Startup', 'Backup catch-up check failed', { error: String(e) });
    }
  };

  const openDatabase = () => {
    const opened = initDb(dataDir!, {
      dbFileName: PRODUCT_PROFILE.dbFileName,
      key: securityController?.dbKey() ?? null,
    });
    dbReady = true;
    finishPendingCleanup({ configDir: configDir!, dataDir: dataDir!, dbFileName: PRODUCT_PROFILE.dbFileName });
    prepareDatabase(opened);
    securityController?.sweepPlaintext();
    return opened;
  };

  securityController = createSecurityController({
    getDataDir: () => dataDir!,
    dbFileName: PRODUCT_PROFILE.dbFileName,
    Database,
    getDb,
    isDbOpen: () => dbReady,
    closeDb,
    lock: () => {
      storageLocked = true;
      stopBackgroundJobs();
    },
    release: () => {
      storageLocked = false;
      startBackgroundJobs();
    },
    onUnlocked: () => {
      const opened = openDatabase();
      startServices(opened);
      logger.info('Security', 'Unlocked');
      mainWindow?.webContents.reload();
    },
    restart: () => {
      setTimeout(() => {
        try {
          closeDb();
        } catch {
          // ignore
        }
        relaunchApp();
      }, 400);
    },
  });

  // Encrypted folder: unlock with the password from the keyring. Otherwise
  // the window opens locked and asks for the password.
  const unlocked = await securityController.tryAutoUnlock();
  const db = unlocked ? openDatabase() : null;
  if (!unlocked) logger.info('Security', 'Data folder is locked');

  await createWindow();

  if (db) startServices(db);

  // Auto-updater (only in packaged builds)
  if (!isDev) {
    try {
      initAutoUpdater();
      logger.info('Startup', 'Auto-updater initialized');
    } catch (e) {
      logger.warn('Startup', 'Auto-updater failed to start', { error: String(e) });
    }
  }

  const [win] = BrowserWindow.getAllWindows();
  if (win) {
    win.webContents.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL) => {
      logger.error('Renderer', 'Failed to load', undefined, { errorCode, errorDescription, validatedURL });
    });

    win.webContents.on('render-process-gone', (_e, details) => {
      logger.error('Renderer', 'Render process gone', undefined, details);
    });

    win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
      // Keep console.log for renderer messages as they're already formatted
      console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`);
    });
  }

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) await createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

let backupOnExitDone = false;

app.on('before-quit', (event) => {
  isQuitting = true;
  stopBackgroundJobs();
  // Decrypted viewer copies must not outlive the app.
  cleanupViewerCopies();

  // Backup-on-exit. Runs once: prevent the quit, perform the backup (offsite upload
  // is time-bounded inside runBackup), then quit for real on the second pass.
  if (backupOnExitDone) return;

  let backup;
  try {
    backup = getSettings(getDb())?.backup;
  } catch {
    backup = undefined;
  }
  const backupDataDir = dataDir;
  if (!backup?.enabled || !backup.onExit || !backupDataDir || storageLocked || withinMinInterval(backup)) {
    return;
  }

  event.preventDefault();
  void (async () => {
    try {
      const db = getDb();
      const webdavPassword =
        backup.target === 'webdav' ? (await secrets.get('backup.webdavPassword')) ?? '' : '';
      const result = await runBackup(db, backupDataDir, backup, { webdavPassword });
      try {
        setBackupStatus(db, result.status, result.pendingOffsiteFile);
      } catch (error) {
        logger.warn('Backup', 'Failed to persist backup status on exit', { error: String(error) });
      }
      logger.info('Backup', 'Backup on exit completed', {
        ok: result.status.ok,
        offsite: result.status.offsite,
      });
    } catch (error) {
      logger.warn('Backup', 'Backup on exit failed', { error: String(error) });
    } finally {
      backupOnExitDone = true;
      app.quit();
    }
  })();
});
