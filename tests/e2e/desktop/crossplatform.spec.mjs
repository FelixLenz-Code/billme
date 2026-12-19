import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { invokeDesktopIpc, launchDesktopApp, seedDesktopData } from '../support.mjs';

// Exchange of backups and data folders between Linux and Windows. One run
// writes files (BILLME_XPLAT_WRITE=<dir>), a run on the other platform reads
// them (BILLME_XPLAT_READ=<dir>); see .github/workflows/windows.yml.
// Both can point to the same folder for a local check.

const WRITE_DIR = process.env.BILLME_XPLAT_WRITE;
const READ_DIR = process.env.BILLME_XPLAT_READ;
const PASSWORD = "Prüf-Paßwort 'ä€' 1";

const tmpDirs = [];
const makeTmpDir = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
};
test.afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const invokeAndWaitForExit = async (desktop, route, args) => {
  const exited = desktop.app.waitForEvent('close', { timeout: 60_000 });
  const result = await invokeDesktopIpc(desktop.page, route, args);
  await exited;
  return result;
};

const unlock = async (desktop) => {
  const reloaded = desktop.page.waitForEvent('load', { timeout: 30_000 });
  const res = await invokeDesktopIpc(desktop.page, 'security:unlock', { password: PASSWORD, remember: false });
  expect(res).toEqual({ ok: true });
  await reloaded;
  await desktop.page.waitForFunction(() => Boolean(window.billmeApi));
};

const readContent = async (page) => ({
  clients: await invokeDesktopIpc(page, 'clients:list'),
  invoices: await invokeDesktopIpc(page, 'invoices:list'),
  offers: await invokeDesktopIpc(page, 'offers:list'),
});

test.describe.configure({ mode: 'serial' });

test('writes backups and an encrypted data folder for the other platform', async () => {
  test.skip(!WRITE_DIR, 'BILLME_XPLAT_WRITE not set');
  test.setTimeout(240_000);
  fs.rmSync(WRITE_DIR, { recursive: true, force: true });
  fs.mkdirSync(WRITE_DIR, { recursive: true });
  const configDir = makeTmpDir('billme-e2e-xwrite-');

  let desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    await seedDesktopData(desktop.page);
  } finally {
    await desktop.close();
  }

  // Starting again completes the seeded records (project ids, contact names),
  // so the expected content is taken after a restart.
  desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    const plain = await invokeDesktopIpc(desktop.page, 'db:backup');
    fs.copyFileSync(plain.path, path.join(WRITE_DIR, 'plain.sqlite'));
    fs.writeFileSync(path.join(WRITE_DIR, 'content.json'), JSON.stringify(await readContent(desktop.page)));
    await invokeAndWaitForExit(desktop, 'security:enable', { password: PASSWORD });
  } finally {
    await desktop.close();
  }

  desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    await unlock(desktop);
    const encrypted = await invokeDesktopIpc(desktop.page, 'db:backup');
    fs.copyFileSync(encrypted.path, path.join(WRITE_DIR, 'encrypted.sqlite'));
    const invoices = await invokeDesktopIpc(desktop.page, 'invoices:list');
    await invokeDesktopIpc(desktop.page, 'pdf:export', { kind: 'invoice', id: invoices[0].id });
  } finally {
    await desktop.close();
  }

  // The data folder itself, without Electron's profile files around it.
  const folder = path.join(WRITE_DIR, 'folder');
  fs.mkdirSync(folder);
  for (const name of ['billme.sqlite', 'billme.sqlite-wal', '.billme-data.json', 'exports']) {
    const from = path.join(configDir, name);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(folder, name), { recursive: true });
  }
});

for (const [name, backupPassword] of [['plain', undefined], ['encrypted', PASSWORD]]) {
  test(`restores the ${name} backup from the other platform`, async () => {
    test.skip(!READ_DIR, 'BILLME_XPLAT_READ not set');
    const expected = JSON.parse(fs.readFileSync(path.join(READ_DIR, 'content.json'), 'utf8'));
    const backupPath = path.resolve(READ_DIR, `${name}.sqlite`);
    const configDir = makeTmpDir('billme-e2e-xread-');

    let desktop = await launchDesktopApp({ userDataDir: configDir });
    try {
      if (backupPassword) {
        const needs = await invokeDesktopIpc(desktop.page, 'storage:restoreBackup', { backupPath });
        expect(needs).toMatchObject({ ok: false, needsPassword: true });
      }
      const res = await invokeAndWaitForExit(desktop, 'storage:restoreBackup', { backupPath, backupPassword });
      expect(res).toEqual({ ok: true, restarting: true });
    } finally {
      await desktop.close();
    }

    desktop = await launchDesktopApp({ userDataDir: configDir });
    try {
      expect(await readContent(desktop.page)).toEqual(expected);
    } finally {
      await desktop.close();
    }
  });
}

test('opens the encrypted data folder from the other platform, including PDFs', async () => {
  test.skip(!READ_DIR, 'BILLME_XPLAT_READ not set');
  const expected = JSON.parse(fs.readFileSync(path.join(READ_DIR, 'content.json'), 'utf8'));
  const configDir = makeTmpDir('billme-e2e-xfolder-');
  const target = makeTmpDir('billme-e2e-xfolder-target-');
  fs.cpSync(path.join(READ_DIR, 'folder'), target, { recursive: true });

  let desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    const res = await invokeAndWaitForExit(desktop, 'storage:relocate', { path: target, mode: 'useExisting' });
    expect(res).toEqual({ ok: true, restarting: true });
  } finally {
    await desktop.close();
  }

  desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    // Unlocking also unwraps the key of the stored PDFs.
    await unlock(desktop);
    expect(await readContent(desktop.page)).toEqual(expected);
    expect(fs.readdirSync(path.join(target, 'exports')).some((n) => n.endsWith('.pdf.enc'))).toBe(true);
  } finally {
    await desktop.close();
  }
});
