import pkg from 'electron-updater';
const { autoUpdater } = pkg;
type UpdateInfo = pkg.UpdateInfo;
import { app, BrowserWindow } from 'electron';
import { logger } from '../utils/logger';

// Updates are downloaded from the GitHub releases configured under `publish`
// in electron-builder.yml (latest-linux.yml + AppImage or latest.yml +
// Windows installer of the newest release).

export const UPDATE_STATUS_CHANNEL = 'updater:status-changed';

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface UpdateStatusPayload {
  status: UpdateStatus;
  version?: string;
  error?: string;
  progress?: number;
  currentVersion?: string;
  supported?: boolean;
  lastChecked?: string;
}

let initialized = false;
// true while a check was started by the user (errors are shown, not swallowed).
let manualCheck = false;
let lastChecked: string | undefined;
let errorResetTimer: NodeJS.Timeout | null = null;

// On Linux only the AppImage can replace itself; other installs (deb, unpacked)
// must not try to apply an AppImage update.
const isSupportedInstall = (): boolean =>
  app.isPackaged && (process.platform !== 'linux' || Boolean(process.env.APPIMAGE));

let currentStatus: UpdateStatusPayload = { status: 'idle' };

const withMeta = (payload: UpdateStatusPayload): UpdateStatusPayload => ({
  ...payload,
  currentVersion: app.getVersion(),
  supported: initialized,
  lastChecked,
});

const emitStatus = (payload: UpdateStatusPayload) => {
  currentStatus = withMeta(payload);
  const win = BrowserWindow.getAllWindows()[0];
  if (win && !win.isDestroyed()) {
    win.webContents.send(UPDATE_STATUS_CHANNEL, currentStatus);
  }
};

// The release exists but its AppImage/installer is still being built by GitHub
// Actions, or the release has no build for this platform at all.
const isMissingReleaseAsset = (message: string): boolean =>
  /latest-linux\.yml|latest\.yml|latest-mac\.yml|Cannot find .* in the latest release|HttpError: 404|status code 404/i.test(message);

const isNetworkError = (message: string): boolean =>
  /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|net::ERR_/i.test(message);

const friendlyError = (message: string): string => {
  if (isMissingReleaseAsset(message)) {
    return 'Für das neueste Release gibt es noch keinen Download für dieses System (wird evtl. gerade gebaut). Bitte später erneut prüfen.';
  }
  if (isNetworkError(message)) return 'Keine Verbindung zu GitHub. Bitte Internetverbindung prüfen.';
  return message;
};

export const getCurrentUpdateStatus = (): UpdateStatusPayload => withMeta(currentStatus);

export const initAutoUpdater = () => {
  if (!isSupportedInstall()) {
    logger.info('Updater', 'Auto-update disabled: not running as packaged AppImage/installer', {
      appImage: process.env.APPIMAGE ?? null,
    });
    return;
  }
  initialized = true;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => {
    logger.info('Updater', 'Checking for update...');
    emitStatus({ status: 'checking' });
  });

  autoUpdater.on('update-available', (info: UpdateInfo) => {
    lastChecked = new Date().toISOString();
    logger.info('Updater', `Update available: ${info.version}`);
    emitStatus({ status: 'available', version: info.version });
  });

  autoUpdater.on('update-not-available', () => {
    lastChecked = new Date().toISOString();
    logger.info('Updater', 'No update available');
    emitStatus({ status: 'idle' });
  });

  autoUpdater.on('download-progress', (progress) => {
    emitStatus({
      status: 'downloading',
      version: currentStatus.version,
      progress: Math.round(progress.percent),
    });
  });

  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    logger.info('Updater', `Update downloaded: ${info.version}`);
    emitStatus({ status: 'downloaded', version: info.version });
  });

  autoUpdater.on('error', (err: Error) => {
    const message = err?.message ?? String(err);
    const benign = isMissingReleaseAsset(message) || isNetworkError(message);
    if (benign && !manualCheck && currentStatus.status !== 'downloading') {
      // Background check: don't bother the user with "build still running" or offline.
      logger.info('Updater', 'Background update check skipped', { reason: message });
      emitStatus({ status: 'idle' });
      return;
    }
    logger.error('Updater', 'Update error', err);
    emitStatus({ status: 'error', error: friendlyError(message) });
    // Revert to idle after 30s so the titlebar button disappears.
    if (errorResetTimer) clearTimeout(errorResetTimer);
    errorResetTimer = setTimeout(() => {
      if (currentStatus.status === 'error') emitStatus({ status: 'idle' });
    }, 30_000);
  });

  // Initial check after a short delay (let the app fully load)
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((err: unknown) => {
      logger.warn('Updater', 'Initial check failed', { error: String(err) });
    });
  }, 10_000);

  // Periodic checks every 4 hours
  setInterval(() => {
    autoUpdater.checkForUpdates().catch((err: unknown) => {
      logger.warn('Updater', 'Periodic check failed', { error: String(err) });
    });
  }, 4 * 60 * 60 * 1000);
};

// Check triggered from the settings page. Resolves with the resulting status.
export const checkForUpdateNow = async (): Promise<UpdateStatusPayload> => {
  if (!initialized) {
    return withMeta({
      status: 'error',
      error: 'Updates gibt es nur in der installierten App (AppImage bzw. Windows-Installer), nicht im Entwicklungsmodus.',
    });
  }
  if (currentStatus.status === 'downloading' || currentStatus.status === 'downloaded') {
    return getCurrentUpdateStatus();
  }
  manualCheck = true;
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    // Already reported through the 'error' event.
    logger.warn('Updater', 'Manual check failed', { error: String(err) });
  } finally {
    manualCheck = false;
  }
  return getCurrentUpdateStatus();
};

export const downloadUpdate = async () => {
  await autoUpdater.downloadUpdate();
};

export const quitAndInstall = () => {
  autoUpdater.quitAndInstall(false, true);
};
