// Data folder management: where Billme keeps its database, backups, exports and
// logs. Pure Node (no Electron imports) so it can be unit-tested.
//
// The location itself cannot live in the database (we need it to find the
// database), so it is stored in a small bootstrap file `storage.json` inside
// Electron's fixed userData folder (the "config dir").
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { looksLikeEncryptedDatabase } from './dataCrypto';

export const STORAGE_CONFIG_FILE = 'storage.json';
// Written into every data folder. Lets us tell "the data folder is missing"
// (e.g. an empty mount point of a locked encrypted partition) apart from
// "a fresh folder", so we never silently start with an empty database.
export const DATA_MARKER_FILE = '.billme-data.json';
// Subfolder used when the picked folder already contains unrelated files
// (e.g. the root of an external drive).
export const DATA_SUBFOLDER = 'Billme';
export const DATA_SUBDIRS = ['backups', 'exports', 'logs'] as const;

export interface StorageConfig {
  version: 1;
  dataDir: string;
  // true once the user confirmed a location (setup wizard or settings).
  configured: boolean;
  // Previous data folder whose Billme files are deleted after the next
  // successful start from the new location.
  pendingCleanup?: string | null;
}

export interface ReadStorageConfigResult {
  config: StorageConfig;
  // The bootstrap file exists but cannot be parsed. The caller must not fall
  // back to the default folder silently.
  corrupt: boolean;
}

export type DataDirAvailability = 'ok' | 'missing' | 'not-writable';

export interface BackupFileInfo {
  path: string;
  name: string;
  sizeBytes: number;
  modifiedAt: string;
}

export interface InspectResult {
  targetDir: string;
  isCurrent: boolean;
  writable: boolean;
  hasDatabase: boolean;
  // SQLite backups found in the folder (and its backups/ subfolder), newest first.
  backups: BackupFileInfo[];
  error?: string;
}

const errMsg = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const realOrResolved = (p: string): string => {
  const resolved = path.resolve(p);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
};

export const samePath = (a: string, b: string): boolean => realOrResolved(a) === realOrResolved(b);

// true if `child` lies strictly inside `parent`.
export const isInside = (child: string, parent: string): boolean => {
  const rel = path.relative(realOrResolved(parent), realOrResolved(child));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

const isDirectory = (p: string): boolean => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

// Real write probe: access(W_OK) is not reliable on read-only mounts / FUSE.
export const isWritableDir = (dir: string): boolean => {
  if (!isDirectory(dir)) return false;
  const probe = path.join(dir, `.billme-write-test-${process.pid}-${Date.now()}`);
  try {
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
};

export const defaultStorageConfig = (defaultDir: string): StorageConfig => ({
  version: 1,
  dataDir: defaultDir,
  configured: false,
  pendingCleanup: null,
});

export const readStorageConfig = (configDir: string): ReadStorageConfigResult => {
  const file = path.join(configDir, STORAGE_CONFIG_FILE);
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return { config: defaultStorageConfig(configDir), corrupt: false };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StorageConfig>;
    if (typeof parsed.dataDir !== 'string' || !parsed.dataDir.trim() || !path.isAbsolute(parsed.dataDir)) {
      throw new Error('dataDir missing or not absolute');
    }
    return {
      config: {
        version: 1,
        dataDir: path.resolve(parsed.dataDir),
        configured: parsed.configured === true,
        pendingCleanup: typeof parsed.pendingCleanup === 'string' ? parsed.pendingCleanup : null,
      },
      corrupt: false,
    };
  } catch {
    return { config: defaultStorageConfig(configDir), corrupt: true };
  }
};

// Atomic write (temp file + rename) so a crash never leaves a half-written file.
export const writeStorageConfig = (configDir: string, config: StorageConfig): void => {
  fs.mkdirSync(configDir, { recursive: true });
  const file = path.join(configDir, STORAGE_CONFIG_FILE);
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify({ ...config, version: 1 }, null, 2));
  fs.renameSync(tmp, file);
};

export const hasMarker = (dir: string): boolean => fs.existsSync(path.join(dir, DATA_MARKER_FILE));

export interface DataMarker {
  app: 'billme';
  id: string;
  createdAt: string;
  note?: string;
  // Present when the folder is encrypted (database, backups, PDFs).
  encryption?: { version: 1; salt: string; wrappedKey: string };
  // Encrypted folder only: ask for the password at every start instead of
  // keeping it in the system keyring (the "app password").
  askPassword?: boolean;
}

export const readMarker = (dir: string): DataMarker | null => {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, DATA_MARKER_FILE), 'utf8')) as Partial<DataMarker>;
    if (typeof parsed.id !== 'string' || !parsed.id) return null;
    return {
      app: 'billme',
      id: parsed.id,
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
      note: parsed.note,
      encryption:
        parsed.encryption && typeof parsed.encryption.salt === 'string' && typeof parsed.encryption.wrappedKey === 'string'
          ? { version: 1, salt: parsed.encryption.salt, wrappedKey: parsed.encryption.wrappedKey }
          : undefined,
      ...(parsed.askPassword === true ? { askPassword: true } : {}),
    };
  } catch {
    return null;
  }
};

export const writeMarker = (dir: string, marker: DataMarker): void => {
  const file = path.join(dir, DATA_MARKER_FILE);
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(marker, null, 2));
  fs.renameSync(tmp, file);
};

export const ensureMarker = (dir: string): void => {
  const file = path.join(dir, DATA_MARKER_FILE);
  if (fs.existsSync(file)) return;
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        app: 'billme',
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        note: 'Billme-Datenordner. Diese Datei nicht löschen.',
      },
      null,
      2,
    ),
  );
};

// Can Billme start from `dataDir`? The default folder (Electron userData) is
// always created on demand. Any other folder must already carry Billme data
// (marker or database); otherwise it is treated as missing.
export const checkDataDirAvailability = (
  dataDir: string,
  opts: { isDefault: boolean; dbFileName: string },
): DataDirAvailability => {
  if (opts.isDefault) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
    } catch {
      return 'not-writable';
    }
    return isWritableDir(dataDir) ? 'ok' : 'not-writable';
  }
  if (!isDirectory(dataDir)) return 'missing';
  if (!hasMarker(dataDir) && !fs.existsSync(path.join(dataDir, opts.dbFileName))) return 'missing';
  return isWritableDir(dataDir) ? 'ok' : 'not-writable';
};

// Hidden entries and filesystem housekeeping folders do not count as "content".
const isIgnorableEntry = (name: string): boolean =>
  name.startsWith('.') || name === 'lost+found' || name === 'System Volume Information' || name === '$RECYCLE.BIN';

const hasBillmeData = (dir: string, dbFileName: string): boolean =>
  hasMarker(dir) || fs.existsSync(path.join(dir, dbFileName));

// Decide where data would live if the user picks `picked`.
export const resolveTargetDir = (picked: string, dbFileName: string): string => {
  const resolved = path.resolve(picked);
  if (hasBillmeData(resolved, dbFileName)) return resolved;
  const sub = path.join(resolved, DATA_SUBFOLDER);
  if (isDirectory(sub) && hasBillmeData(sub, dbFileName)) return sub;
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(resolved);
  } catch {
    entries = [];
  }
  const empty = entries.every(isIgnorableEntry);
  return empty ? resolved : sub;
};

const SQLITE_HEADER = 'SQLite format 3\u0000';
const BACKUP_EXT = /\.(sqlite|sqlite3|db)$/i;
const MAX_LISTED_BACKUPS = 20;

// Regular file (no symlink) that starts with the SQLite header.
export const isSqliteFile = (file: string): boolean => {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size < 100) return false;
    const fd = fs.openSync(file, 'r');
    try {
      const header = Buffer.alloc(16);
      fs.readSync(fd, header, 0, 16, 0);
      return header.toString('latin1') === SQLITE_HEADER;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
};

// SQLite files in `dir` and `dir/backups` that could be restored, newest first.
// The live database itself is excluded.
export const findBackupFiles = (dir: string, dbFileName: string): BackupFileInfo[] => {
  const found: BackupFileInfo[] = [];
  for (const folder of [dir, path.join(dir, 'backups')]) {
    let names: string[];
    try {
      names = fs.readdirSync(folder);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!BACKUP_EXT.test(name)) continue;
      if (folder === dir && name === dbFileName) continue;
      const full = path.join(folder, name);
      if (!isSqliteFile(full) && !looksLikeEncryptedDatabase(full)) continue;
      const stat = fs.statSync(full);
      found.push({ path: full, name, sizeBytes: stat.size, modifiedAt: stat.mtime.toISOString() });
    }
  }
  return found
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
    .slice(0, MAX_LISTED_BACKUPS);
};

export const inspectTarget = (
  picked: string,
  opts: { currentDir: string | null; dbFileName: string },
): InspectResult => {
  const resolved = path.resolve(picked);
  const base: InspectResult = {
    targetDir: resolved,
    isCurrent: false,
    writable: false,
    hasDatabase: false,
    backups: [],
  };
  if (!path.isAbsolute(picked)) return { ...base, error: 'Bitte einen absoluten Pfad angeben.' };
  if (!isDirectory(resolved)) return { ...base, error: 'Der Ordner existiert nicht.' };

  const targetDir = resolveTargetDir(resolved, opts.dbFileName);
  const isCurrent = opts.currentDir ? samePath(targetDir, opts.currentDir) : false;
  const hasDatabase = fs.existsSync(path.join(targetDir, opts.dbFileName));
  // The subfolder may not exist yet; then its parent must be writable.
  const writable = isWritableDir(isDirectory(targetDir) ? targetDir : resolved);
  const backups = findBackupFiles(targetDir, opts.dbFileName);
  if (targetDir !== resolved) {
    for (const b of findBackupFiles(resolved, opts.dbFileName)) {
      if (!backups.some((x) => x.path === b.path)) backups.push(b);
    }
    backups.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }
  const result: InspectResult = { targetDir, isCurrent, writable, hasDatabase, backups };

  if (opts.currentDir && !isCurrent) {
    if (isInside(targetDir, opts.currentDir)) {
      return { ...result, error: 'Der neue Ordner darf nicht im aktuellen Datenordner liegen.' };
    }
    if (isInside(opts.currentDir, targetDir)) {
      return { ...result, error: 'Der aktuelle Datenordner darf nicht im neuen Ordner liegen.' };
    }
  }
  if (!writable) return { ...result, error: 'In diesen Ordner kann nicht geschrieben werden.' };
  return result;
};

// Relative path -> size of every regular file below `dir`.
export const listFiles = (dir: string): Map<string, number> => {
  const out = new Map<string, number>();
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.set(path.relative(dir, full), fs.statSync(full).size);
    }
  };
  if (isDirectory(dir)) walk(dir);
  return out;
};

const sameFileSet = (a: Map<string, number>, b: Map<string, number>): boolean => {
  if (a.size !== b.size) return false;
  for (const [rel, size] of a) {
    if (b.get(rel) !== size) return false;
  }
  return true;
};

export interface CopyDataOptions {
  fromDir: string;
  toDir: string;
  dbFileName: string;
  // Writes a consistent snapshot of the open database to `dest`.
  snapshotDb: (dest: string) => Promise<void>;
  // Throws if the copied database is not a faithful copy.
  verifyDb: (copyPath: string) => void;
}

// Copy all Billme data to `toDir` and verify the copy. The source stays
// untouched. On failure everything created in `toDir` is removed again.
export const copyDataDir = async (opts: CopyDataOptions): Promise<void> => {
  const { fromDir, toDir, dbFileName } = opts;
  const created: string[] = [];
  const toDirExisted = isDirectory(toDir);
  try {
    fs.mkdirSync(toDir, { recursive: true });
    const finalDb = path.join(toDir, dbFileName);
    if (fs.existsSync(finalDb)) {
      throw new Error('Im Zielordner liegt bereits eine Billme-Datenbank.');
    }

    const tmpDb = `${finalDb}.tmp-${process.pid}`;
    created.push(tmpDb);
    await opts.snapshotDb(tmpDb);
    opts.verifyDb(tmpDb);
    fs.renameSync(tmpDb, finalDb);
    created.push(finalDb);

    for (const sub of DATA_SUBDIRS) {
      const src = path.join(fromDir, sub);
      if (!isDirectory(src)) continue;
      const dest = path.join(toDir, sub);
      if (fs.existsSync(dest)) {
        throw new Error(`Im Zielordner existiert bereits „${sub}“.`);
      }
      created.push(dest);
      fs.cpSync(src, dest, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
      // Logs are still being appended to while we copy, so only backups and
      // exports are verified strictly.
      if (sub !== 'logs' && !sameFileSet(listFiles(src), listFiles(dest))) {
        throw new Error(`Kopie von „${sub}“ ist unvollständig.`);
      }
    }

    // Keep the folder id and encryption salt: the keyring entry and the
    // encrypted PDFs depend on them.
    const sourceMarker = readMarker(fromDir);
    if (sourceMarker) writeMarker(toDir, sourceMarker);
    else ensureMarker(toDir);
    created.push(path.join(toDir, DATA_MARKER_FILE));
  } catch (error) {
    for (const p of created.reverse()) {
      try {
        fs.rmSync(p, { recursive: true, force: true });
      } catch {
        // best effort
      }
    }
    if (!toDirExisted) {
      try {
        fs.rmdirSync(toDir);
      } catch {
        // not empty or already gone
      }
    }
    throw new Error(`Daten konnten nicht kopiert werden: ${errMsg(error)}`);
  }
};

// Remove Billme's own files from a previous data folder. Never deletes
// anything else; the folder itself is removed only if it ends up empty and is
// not the config dir.
export const cleanupOldDataDir = (
  oldDir: string,
  opts: { dbFileName: string; configDir: string },
): void => {
  const items = [
    opts.dbFileName,
    `${opts.dbFileName}-wal`,
    `${opts.dbFileName}-shm`,
    `${opts.dbFileName}-journal`,
    ...DATA_SUBDIRS,
    DATA_MARKER_FILE,
  ];
  for (const item of items) {
    fs.rmSync(path.join(oldDir, item), { recursive: true, force: true });
  }
  if (!samePath(oldDir, opts.configDir)) {
    try {
      fs.rmdirSync(oldDir);
    } catch {
      // not empty: leave it
    }
  }
};

export interface RestoreDatabaseOptions {
  backupPath: string;
  targetDir: string;
  dbFileName: string;
  // Throws if the copied file is not a usable Billme database.
  verifyDb: (copyPath: string) => void;
  // Where an existing database in targetDir is moved before it is replaced.
  safetyCopyDir: string;
}

// Put a backup in place as the database of `targetDir`. The database must be
// closed. An existing database (with its -wal/-shm files) is moved to
// `safetyCopyDir` first; returns that safety copy's path, if any.
export const restoreDatabaseFile = (opts: RestoreDatabaseOptions): string | null => {
  const { targetDir, dbFileName } = opts;
  if (!isSqliteFile(opts.backupPath) && !looksLikeEncryptedDatabase(opts.backupPath)) {
    throw new Error('Die gewählte Datei ist keine SQLite-Datenbank.');
  }
  fs.mkdirSync(targetDir, { recursive: true });
  const finalDb = path.join(targetDir, dbFileName);
  if (samePath(opts.backupPath, finalDb)) throw new Error('Das ist die aktuelle Datenbank selbst.');

  const tmpDb = `${finalDb}.restore-${process.pid}`;
  fs.copyFileSync(opts.backupPath, tmpDb);
  try {
    opts.verifyDb(tmpDb);
  } catch (error) {
    fs.rmSync(tmpDb, { force: true });
    throw error;
  }

  let safetyCopy: string | null = null;
  if (fs.existsSync(finalDb)) {
    fs.mkdirSync(opts.safetyCopyDir, { recursive: true });
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    safetyCopy = path.join(opts.safetyCopyDir, `billme-vor-wiederherstellung-${ts}.sqlite`);
    try {
      // Keep the -wal/-shm files with their database: a leftover WAL file
      // would otherwise be applied to the restored database.
      for (const suffix of ['-wal', '-shm']) {
        if (fs.existsSync(finalDb + suffix)) fs.renameSync(finalDb + suffix, safetyCopy + suffix);
      }
      fs.renameSync(finalDb, safetyCopy);
    } catch (error) {
      fs.rmSync(tmpDb, { force: true });
      throw new Error(`Sicherheitskopie der aktuellen Datenbank fehlgeschlagen: ${errMsg(error)}`);
    }
  }

  fs.renameSync(tmpDb, finalDb);
  ensureMarker(targetDir);
  return safetyCopy;
};
