import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { invokeDesktopIpc, launchDesktopApp, seedDesktopData } from '../support.mjs';

// Data folder features end to end in the real Electron app: moving the data
// folder and restoring a backup. Both make the app exit (in E2E mode without
// relaunching), so each test starts the app a second time on the same config.

const DB_FILE = 'billme.sqlite';
const tmpDirs = [];
const makeTmpDir = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
};

test.afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const readStorageConfig = (configDir) =>
  JSON.parse(fs.readFileSync(path.join(configDir, 'storage.json'), 'utf8'));

// Runs an IPC call that makes the app exit and waits until it has exited.
const invokeAndWaitForExit = async (desktop, route, args) => {
  const exited = desktop.app.waitForEvent('close', { timeout: 30_000 });
  const result = await invokeDesktopIpc(desktop.page, route, args);
  await exited;
  return result;
};

test('moves the data folder, verifies the copy and removes the old files after restart', async () => {
  const configDir = makeTmpDir('billme-e2e-config-');
  const target = makeTmpDir('billme-e2e-target-');

  let desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    await seedDesktopData(desktop.page);
    const clientsBefore = (await invokeDesktopIpc(desktop.page, 'clients:list')).length;
    const invoicesBefore = (await invokeDesktopIpc(desktop.page, 'invoices:list')).length;
    expect(clientsBefore).toBeGreaterThan(0);

    const status = await invokeDesktopIpc(desktop.page, 'storage:getStatus');
    expect(status.dataDir).toBe(configDir);

    const inspection = await invokeDesktopIpc(desktop.page, 'storage:inspect', { path: target });
    expect(inspection.error).toBeUndefined();
    expect(inspection.targetDir).toBe(target);
    expect(inspection.hasDatabase).toBe(false);

    const result = await invokeAndWaitForExit(desktop, 'storage:relocate', { path: target, mode: 'move' });
    expect(result).toEqual({ ok: true, restarting: true });
    await desktop.close();

    // Copied and switched, old data still there until the next successful start.
    expect(fs.existsSync(path.join(target, DB_FILE))).toBe(true);
    expect(fs.existsSync(path.join(target, '.billme-data.json'))).toBe(true);
    expect(readStorageConfig(configDir)).toMatchObject({ dataDir: target, configured: true, pendingCleanup: configDir });
    expect(fs.existsSync(path.join(configDir, DB_FILE))).toBe(true);

    desktop = await launchDesktopApp({ userDataDir: configDir });
    const after = await invokeDesktopIpc(desktop.page, 'storage:getStatus');
    expect(after.dataDir).toBe(target);
    expect((await invokeDesktopIpc(desktop.page, 'clients:list')).length).toBe(clientsBefore);
    expect((await invokeDesktopIpc(desktop.page, 'invoices:list')).length).toBe(invoicesBefore);

    // Old Billme files are gone, the config dir itself stays.
    expect(fs.existsSync(path.join(configDir, DB_FILE))).toBe(false);
    expect(readStorageConfig(configDir).pendingCleanup).toBeNull();
  } finally {
    await desktop.close();
  }
});

test('restores a backup into the current data folder and keeps a safety copy', async () => {
  const configDir = makeTmpDir('billme-e2e-config-');

  let desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    await seedDesktopData(desktop.page);
    const clientsAtBackup = (await invokeDesktopIpc(desktop.page, 'clients:list')).length;
    const backup = await invokeDesktopIpc(desktop.page, 'db:backup');

    await invokeDesktopIpc(desktop.page, 'clients:upsert', {
      client: {
        id: 'after-backup',
        customerNumber: 'KD-9999',
        company: 'Nach Backup GmbH',
        contactPerson: 'Erika Beispiel',
        email: 'nach-backup@example.com',
        phone: '',
        address: 'Teststrasse 1, 12345 Teststadt',
        status: 'active',
        tags: [],
        notes: '',
        projects: [],
        activities: [],
      },
    });
    expect((await invokeDesktopIpc(desktop.page, 'clients:list')).length).toBe(clientsAtBackup + 1);

    // Detection: the current database and the backup are both recognised.
    const current = await invokeDesktopIpc(desktop.page, 'storage:inspect', { path: configDir });
    expect(current.isCurrent).toBe(true);
    expect(current.database).toMatchObject({ isBillme: true, clients: clientsAtBackup + 1 });
    expect(current.backups.map((b) => b.path)).toContain(backup.path);

    const summary = await invokeDesktopIpc(desktop.page, 'storage:inspectBackup', { path: backup.path });
    expect(summary).toMatchObject({ isBillme: true, clients: clientsAtBackup });

    const result = await invokeAndWaitForExit(desktop, 'storage:restoreBackup', { backupPath: backup.path });
    expect(result).toEqual({ ok: true, restarting: true });
    await desktop.close();

    const safetyCopies = fs
      .readdirSync(path.join(configDir, 'backups'))
      .filter((name) => name.startsWith('billme-vor-wiederherstellung-'));
    expect(safetyCopies.filter((name) => name.endsWith('.sqlite'))).toHaveLength(1);

    desktop = await launchDesktopApp({ userDataDir: configDir });
    const clients = await invokeDesktopIpc(desktop.page, 'clients:list');
    expect(clients).toHaveLength(clientsAtBackup);
    expect(clients.some((c) => c.id === 'after-backup')).toBe(false);
  } finally {
    await desktop.close();
  }
});

test('rejects files that are not Billme databases', async () => {
  const dir = makeTmpDir('billme-e2e-foreign-');
  const foreign = path.join(dir, 'fremd.sqlite');
  fs.writeFileSync(foreign, 'kein sqlite, nur text '.repeat(20));

  const desktop = await launchDesktopApp();
  try {
    const summary = await invokeDesktopIpc(desktop.page, 'storage:inspectBackup', { path: foreign });
    expect(summary.isBillme).toBe(false);
    const result = await invokeDesktopIpc(desktop.page, 'storage:restoreBackup', { backupPath: foreign });
    expect(result.ok).toBe(false);
    // The app keeps running with its data.
    expect(Array.isArray(await invokeDesktopIpc(desktop.page, 'clients:list'))).toBe(true);
  } finally {
    await desktop.close();
  }
});
