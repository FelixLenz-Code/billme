import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DATA_MARKER_FILE,
  DATA_SUBFOLDER,
  STORAGE_CONFIG_FILE,
  checkDataDirAvailability,
  cleanupOldDataDir,
  copyDataDir,
  ensureMarker,
  findBackupFiles,
  inspectTarget,
  isSqliteFile,
  restoreDatabaseFile,
  readStorageConfig,
  writeStorageConfig,
  readMarker,
  writeMarker,
} from './storage';

const DB = 'billme.sqlite';
const tmpDirs: string[] = [];
const makeTmpDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'billme-storage-test-'));
  tmpDirs.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const write = (file: string, content = 'x') => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};

// Fake snapshot/verify: copies the DB file byte for byte.
const fileSnapshot = (src: string) => async (dest: string) => {
  fs.copyFileSync(src, dest);
};

describe('storage config', () => {
  it('defaults to the config dir, unconfigured, when no file exists', () => {
    const configDir = makeTmpDir();
    const { config, corrupt } = readStorageConfig(configDir);
    expect(corrupt).toBe(false);
    expect(config.dataDir).toBe(configDir);
    expect(config.configured).toBe(false);
  });

  it('round-trips a written config', () => {
    const configDir = makeTmpDir();
    const dataDir = makeTmpDir();
    writeStorageConfig(configDir, { version: 1, dataDir, configured: true, pendingCleanup: '/old' });
    const { config } = readStorageConfig(configDir);
    expect(config).toEqual({ version: 1, dataDir, configured: true, pendingCleanup: '/old' });
  });

  it('reports a corrupt or relative config instead of silently using the default', () => {
    const configDir = makeTmpDir();
    write(path.join(configDir, STORAGE_CONFIG_FILE), '{not json');
    expect(readStorageConfig(configDir).corrupt).toBe(true);
    write(path.join(configDir, STORAGE_CONFIG_FILE), JSON.stringify({ dataDir: 'relative/dir' }));
    expect(readStorageConfig(configDir).corrupt).toBe(true);
  });
});

describe('data marker', () => {
  it('keeps the app-password flag', () => {
    const dir = makeTmpDir();
    ensureMarker(dir);
    const marker = readMarker(dir)!;
    expect(marker.askPassword).toBeUndefined();
    writeMarker(dir, { ...marker, encryption: { version: 1, salt: 's', wrappedKey: 'k' }, askPassword: true });
    expect(readMarker(dir)).toMatchObject({ id: marker.id, askPassword: true });
    // Anything but `true` counts as off.
    fs.writeFileSync(path.join(dir, DATA_MARKER_FILE), JSON.stringify({ ...marker, askPassword: 'yes' }));
    expect(readMarker(dir)?.askPassword).toBeUndefined();
  });
});

describe('checkDataDirAvailability', () => {
  it('creates the default folder on demand', () => {
    const dir = path.join(makeTmpDir(), 'Billme');
    expect(checkDataDirAvailability(dir, { isDefault: true, dbFileName: DB })).toBe('ok');
    expect(fs.existsSync(dir)).toBe(true);
  });

  it('treats a missing custom folder as missing', () => {
    const dir = path.join(makeTmpDir(), 'gone');
    expect(checkDataDirAvailability(dir, { isDefault: false, dbFileName: DB })).toBe('missing');
  });

  it('treats an empty mount point (no marker, no db) as missing', () => {
    const mountPoint = makeTmpDir();
    expect(checkDataDirAvailability(mountPoint, { isDefault: false, dbFileName: DB })).toBe('missing');
  });

  it('accepts a custom folder that carries the marker or a database', () => {
    const withMarker = makeTmpDir();
    ensureMarker(withMarker);
    expect(checkDataDirAvailability(withMarker, { isDefault: false, dbFileName: DB })).toBe('ok');

    const withDb = makeTmpDir();
    write(path.join(withDb, DB));
    expect(checkDataDirAvailability(withDb, { isDefault: false, dbFileName: DB })).toBe('ok');
  });
});

describe('inspectTarget', () => {
  it('uses an empty folder directly (hidden entries and lost+found ignored)', () => {
    const current = makeTmpDir();
    const picked = makeTmpDir();
    fs.mkdirSync(path.join(picked, 'lost+found'));
    write(path.join(picked, '.Trash-1000', 'x'));
    const res = inspectTarget(picked, { currentDir: current, dbFileName: DB });
    expect(res.error).toBeUndefined();
    expect(res.targetDir).toBe(picked);
    expect(res.writable).toBe(true);
    expect(res.hasDatabase).toBe(false);
  });

  it('uses a Billme subfolder when the picked folder has unrelated files', () => {
    const current = makeTmpDir();
    const picked = makeTmpDir();
    write(path.join(picked, 'Urlaubsfotos', 'a.jpg'));
    const res = inspectTarget(picked, { currentDir: current, dbFileName: DB });
    expect(res.targetDir).toBe(path.join(picked, DATA_SUBFOLDER));
    expect(res.writable).toBe(true);
  });

  it('detects an existing Billme database in the folder or its Billme subfolder', () => {
    const current = makeTmpDir();
    const picked = makeTmpDir();
    write(path.join(picked, 'other.txt'));
    write(path.join(picked, DATA_SUBFOLDER, DB));
    const res = inspectTarget(picked, { currentDir: current, dbFileName: DB });
    expect(res.targetDir).toBe(path.join(picked, DATA_SUBFOLDER));
    expect(res.hasDatabase).toBe(true);
  });

  it('recognises the current folder', () => {
    const current = makeTmpDir();
    write(path.join(current, DB));
    expect(inspectTarget(current, { currentDir: current, dbFileName: DB }).isCurrent).toBe(true);
  });

  it('rejects folders nested in the current data folder and vice versa', () => {
    const current = makeTmpDir();
    write(path.join(current, DB));
    const inner = path.join(current, 'exports');
    fs.mkdirSync(inner);
    expect(inspectTarget(inner, { currentDir: current, dbFileName: DB }).error).toMatch(/nicht im aktuellen/);

    const outerCurrent = path.join(makeTmpDir(), 'data');
    write(path.join(outerCurrent, DB));
    // Picking the parent of an empty-ish folder that contains the current folder.
    const parent = path.dirname(outerCurrent);
    const res = inspectTarget(parent, { currentDir: outerCurrent, dbFileName: DB });
    expect(res.targetDir).toBe(path.join(parent, DATA_SUBFOLDER));
    expect(res.error).toBeUndefined();
  });

  it('rejects a non-existing folder', () => {
    const res = inspectTarget(path.join(makeTmpDir(), 'nope'), { currentDir: null, dbFileName: DB });
    expect(res.error).toMatch(/existiert nicht/);
  });
});

describe('copyDataDir + cleanupOldDataDir', () => {
  const setupSource = () => {
    const from = makeTmpDir();
    write(path.join(from, DB), 'database');
    write(path.join(from, 'backups', 'billme-backup-1.sqlite'), 'b1');
    write(path.join(from, 'exports', 'RE-1.pdf'), 'pdf');
    write(path.join(from, 'exports', 'sub', 'RE-2.pdf'), 'pdf2');
    write(path.join(from, 'logs', 'app.log'), 'log');
    write(path.join(from, 'Cookies'), 'chromium');
    ensureMarker(from);
    return from;
  };

  it('copies database, backups, exports and logs and writes a marker', async () => {
    const from = setupSource();
    const to = path.join(makeTmpDir(), 'Billme');
    await copyDataDir({
      fromDir: from,
      toDir: to,
      dbFileName: DB,
      snapshotDb: fileSnapshot(path.join(from, DB)),
      verifyDb: () => undefined,
    });
    expect(fs.readFileSync(path.join(to, DB), 'utf8')).toBe('database');
    expect(fs.readFileSync(path.join(to, 'backups', 'billme-backup-1.sqlite'), 'utf8')).toBe('b1');
    expect(fs.readFileSync(path.join(to, 'exports', 'sub', 'RE-2.pdf'), 'utf8')).toBe('pdf2');
    expect(fs.existsSync(path.join(to, 'logs', 'app.log'))).toBe(true);
    expect(fs.existsSync(path.join(to, DATA_MARKER_FILE))).toBe(true);
    // Unrelated files (Chromium profile) are not part of the data folder.
    expect(fs.existsSync(path.join(to, 'Cookies'))).toBe(false);
    // Source untouched.
    expect(fs.existsSync(path.join(from, DB))).toBe(true);
  });

  it('rolls back everything it created when verification fails', async () => {
    const from = setupSource();
    const parent = makeTmpDir();
    const to = path.join(parent, 'Billme');
    await expect(
      copyDataDir({
        fromDir: from,
        toDir: to,
        dbFileName: DB,
        snapshotDb: fileSnapshot(path.join(from, DB)),
        verifyDb: () => {
          throw new Error('Zeilenanzahl weicht ab');
        },
      }),
    ).rejects.toThrow(/Zeilenanzahl weicht ab/);
    expect(fs.existsSync(to)).toBe(false);
    expect(fs.readFileSync(path.join(from, DB), 'utf8')).toBe('database');
  });

  it('refuses to overwrite an existing database in the target', async () => {
    const from = setupSource();
    const to = makeTmpDir();
    write(path.join(to, DB), 'other');
    await expect(
      copyDataDir({
        fromDir: from,
        toDir: to,
        dbFileName: DB,
        snapshotDb: fileSnapshot(path.join(from, DB)),
        verifyDb: () => undefined,
      }),
    ).rejects.toThrow(/bereits eine Billme-Datenbank/);
    expect(fs.readFileSync(path.join(to, DB), 'utf8')).toBe('other');
  });

  it('cleanup removes only Billme files and keeps the config dir itself', () => {
    const configDir = setupSource();
    write(path.join(configDir, STORAGE_CONFIG_FILE), '{}');
    cleanupOldDataDir(configDir, { dbFileName: DB, configDir });
    expect(fs.existsSync(path.join(configDir, DB))).toBe(false);
    expect(fs.existsSync(path.join(configDir, 'backups'))).toBe(false);
    expect(fs.existsSync(path.join(configDir, 'exports'))).toBe(false);
    expect(fs.existsSync(path.join(configDir, DATA_MARKER_FILE))).toBe(false);
    expect(fs.existsSync(path.join(configDir, 'Cookies'))).toBe(true);
    expect(fs.existsSync(path.join(configDir, STORAGE_CONFIG_FILE))).toBe(true);
  });

  it('cleanup removes an external data folder once it is empty', () => {
    const configDir = makeTmpDir();
    const external = path.join(makeTmpDir(), 'Billme');
    write(path.join(external, DB));
    ensureMarker(external);
    cleanupOldDataDir(external, { dbFileName: DB, configDir });
    expect(fs.existsSync(external)).toBe(false);
  });
});

// Minimal file that passes the SQLite header check.
const writeSqlite = (file: string, tag: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const buf = Buffer.alloc(200, 0);
  buf.write('SQLite format 3\u0000', 0, 'latin1');
  buf.write(tag, 100, 'utf8');
  fs.writeFileSync(file, buf);
};
const tagOf = (file: string) => fs.readFileSync(file).subarray(100, 140).toString('utf8').replace(/\0+$/, '');

describe('backup discovery', () => {
  it('recognises SQLite files by header, not by extension', () => {
    const dir = makeTmpDir();
    writeSqlite(path.join(dir, 'a.sqlite'), 'a');
    write(path.join(dir, 'fake.sqlite'), 'not a database at all, just text that is long enough to pass size checks.......................................');
    expect(isSqliteFile(path.join(dir, 'a.sqlite'))).toBe(true);
    expect(isSqliteFile(path.join(dir, 'fake.sqlite'))).toBe(false);
  });

  it('lists backups in the folder and its backups/ subfolder, newest first, without the live DB', () => {
    const dir = makeTmpDir();
    writeSqlite(path.join(dir, DB), 'live');
    writeSqlite(path.join(dir, 'backups', 'billme-backup-old.sqlite'), 'old');
    writeSqlite(path.join(dir, 'export.db'), 'new');
    write(path.join(dir, 'notes.txt'));
    const old = new Date('2026-01-01T00:00:00Z');
    fs.utimesSync(path.join(dir, 'backups', 'billme-backup-old.sqlite'), old, old);
    const names = findBackupFiles(dir, DB).map((b) => b.name);
    expect(names).toEqual(['export.db', 'billme-backup-old.sqlite']);
  });

  it('inspectTarget reports backups of a folder without database', () => {
    const current = makeTmpDir();
    const picked = makeTmpDir();
    writeSqlite(path.join(picked, 'backups', 'billme-backup-1.sqlite'), 'b');
    const res = inspectTarget(picked, { currentDir: current, dbFileName: DB });
    expect(res.hasDatabase).toBe(false);
    expect(res.backups.map((b) => b.name)).toEqual(['billme-backup-1.sqlite']);
  });
});

describe('restoreDatabaseFile', () => {
  it('restores into an empty folder and writes the marker', () => {
    const dir = makeTmpDir();
    const backup = path.join(makeTmpDir(), 'backup.sqlite');
    writeSqlite(backup, 'backup');
    const safety = restoreDatabaseFile({
      backupPath: backup,
      targetDir: path.join(dir, 'Billme'),
      dbFileName: DB,
      verifyDb: () => undefined,
      safetyCopyDir: path.join(dir, 'Billme', 'backups'),
    });
    expect(safety).toBeNull();
    expect(tagOf(path.join(dir, 'Billme', DB))).toBe('backup');
    expect(fs.existsSync(path.join(dir, 'Billme', DATA_MARKER_FILE))).toBe(true);
    // The backup file itself is left untouched.
    expect(tagOf(backup)).toBe('backup');
  });

  it('keeps the replaced database (with WAL files) as safety copy', () => {
    const dir = makeTmpDir();
    writeSqlite(path.join(dir, DB), 'current');
    write(path.join(dir, `${DB}-wal`), 'wal');
    write(path.join(dir, `${DB}-shm`), 'shm');
    const backup = path.join(dir, 'backups', 'billme-backup-x.sqlite');
    writeSqlite(backup, 'backup');

    const safety = restoreDatabaseFile({
      backupPath: backup,
      targetDir: dir,
      dbFileName: DB,
      verifyDb: () => undefined,
      safetyCopyDir: path.join(dir, 'backups'),
    });

    expect(tagOf(path.join(dir, DB))).toBe('backup');
    expect(safety).not.toBeNull();
    expect(tagOf(safety!)).toBe('current');
    expect(fs.readFileSync(`${safety}-wal`, 'utf8')).toBe('wal');
    // No stale WAL may remain next to the restored database.
    expect(fs.existsSync(path.join(dir, `${DB}-wal`))).toBe(false);
    expect(fs.existsSync(path.join(dir, `${DB}-shm`))).toBe(false);
  });

  it('leaves the current database alone when verification fails', () => {
    const dir = makeTmpDir();
    writeSqlite(path.join(dir, DB), 'current');
    const backup = path.join(makeTmpDir(), 'broken.sqlite');
    writeSqlite(backup, 'broken');
    expect(() =>
      restoreDatabaseFile({
        backupPath: backup,
        targetDir: dir,
        dbFileName: DB,
        verifyDb: () => {
          throw new Error('keine Billme-Datenbank');
        },
        safetyCopyDir: path.join(dir, 'backups'),
      }),
    ).toThrow(/keine Billme-Datenbank/);
    expect(tagOf(path.join(dir, DB))).toBe('current');
    expect(fs.readdirSync(dir).filter((n) => n.includes('restore-'))).toEqual([]);
  });

  it('rejects files that are not SQLite databases', () => {
    const dir = makeTmpDir();
    const notDb = path.join(dir, 'x.sqlite');
    write(notDb, 'hello');
    expect(() =>
      restoreDatabaseFile({
        backupPath: notDb,
        targetDir: dir,
        dbFileName: DB,
        verifyDb: () => undefined,
        safetyCopyDir: path.join(dir, 'backups'),
      }),
    ).toThrow(/keine SQLite-Datenbank/);
  });
});
