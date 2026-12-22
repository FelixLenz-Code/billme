import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { appUrl, invokeDesktopIpc, launchDesktopApp, seedDesktopData } from '../support.mjs';

// Encryption of the data folder end to end. In E2E runs the "keyring" lives in
// memory, so after every restart the app is locked and must be unlocked with
// the password – which also exercises the unlock screen.

const tmpDirs = [];
const makeTmpDir = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
};
test.afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const isPlainSqlite = (file) => fs.readFileSync(file).subarray(0, 15).toString('latin1') === 'SQLite format 3';

const invokeAndWaitForExit = async (desktop, route, args) => {
  const exited = desktop.app.waitForEvent('close', { timeout: 60_000 });
  const result = await invokeDesktopIpc(desktop.page, route, args);
  await exited;
  return result;
};

const unlock = async (desktop, password) => {
  const reloaded = desktop.page.waitForEvent('load', { timeout: 30_000 });
  const res = await invokeDesktopIpc(desktop.page, 'security:unlock', { password, remember: false });
  expect(res).toEqual({ ok: true });
  await reloaded;
  await desktop.page.waitForFunction(() => Boolean(window.billmeApi));
};

test('encrypts database, backups and PDFs; unlocks; changes password; restores an old-password backup', async () => {
  test.setTimeout(240_000);
  const configDir = makeTmpDir('billme-e2e-crypt-');
  const dbFile = path.join(configDir, 'billme.sqlite');

  // 1. Plain folder with data and a plaintext backup.
  let desktop = await launchDesktopApp({ userDataDir: configDir });
  let clientsBefore;
  try {
    await seedDesktopData(desktop.page);
    clientsBefore = (await invokeDesktopIpc(desktop.page, 'clients:list')).length;
    const plainBackup = await invokeDesktopIpc(desktop.page, 'db:backup');
    expect(isPlainSqlite(plainBackup.path)).toBe(true);
    expect(await invokeDesktopIpc(desktop.page, 'security:getStatus')).toEqual({
      supported: true,
      encrypted: false,
      locked: false,
      askOnStart: false,
    });

    const tooShort = await invokeDesktopIpc(desktop.page, 'security:enable', { password: 'kurz' });
    expect(tooShort.ok).toBe(false);

    const res = await invokeAndWaitForExit(desktop, 'security:enable', { password: 'erstes-passwort' });
    expect(res).toEqual({ ok: true, restarting: true });
  } finally {
    await desktop.close();
  }

  // Everything on disk is encrypted now, including the earlier backup.
  expect(isPlainSqlite(dbFile)).toBe(false);
  const backups = fs.readdirSync(path.join(configDir, 'backups')).filter((n) => n.endsWith('.sqlite'));
  expect(backups.length).toBeGreaterThan(0);
  for (const name of backups) expect(isPlainSqlite(path.join(configDir, 'backups', name))).toBe(false);
  const marker = JSON.parse(fs.readFileSync(path.join(configDir, '.billme-data.json'), 'utf8'));
  expect(marker.encryption?.wrappedKey).toBeTruthy();

  // 2. Restart: locked until the password is entered.
  desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    expect(await invokeDesktopIpc(desktop.page, 'security:getStatus')).toMatchObject({ encrypted: true, locked: true });
    await expect(desktop.page.getByRole('heading', { name: 'Billme entsperren' })).toBeVisible();
    await expect(invokeDesktopIpc(desktop.page, 'clients:list')).rejects.toThrow(/gesperrt/);
    const wrong = await invokeDesktopIpc(desktop.page, 'security:unlock', { password: 'falsches-passwort', remember: false });
    expect(wrong.ok).toBe(false);

    await unlock(desktop, 'erstes-passwort');
    expect((await invokeDesktopIpc(desktop.page, 'clients:list')).length).toBe(clientsBefore);

    // New backups and stored PDFs are encrypted.
    const encBackup = await invokeDesktopIpc(desktop.page, 'db:backup');
    expect(isPlainSqlite(encBackup.path)).toBe(false);
    const invoices = await invokeDesktopIpc(desktop.page, 'invoices:list');
    const pdf = await invokeDesktopIpc(desktop.page, 'pdf:export', { kind: 'invoice', id: invoices[0].id });
    expect(pdf.path.endsWith('.pdf.enc')).toBe(true);
    expect(fs.readFileSync(pdf.path).subarray(0, 5).toString('latin1')).not.toBe('%PDF-');

    // 3. Keep a copy of a backup made with the OLD password outside the folder.
    const outside = path.join(makeTmpDir('billme-e2e-oldbak-'), 'alt.sqlite');
    fs.copyFileSync(encBackup.path, outside);
    await invokeDesktopIpc(desktop.page, 'clients:upsert', {
      client: {
        id: 'nach-backup',
        customerNumber: 'KD-9999',
        company: 'Nach Backup GmbH',
        contactPerson: 'Erika Beispiel',
        email: 'nach@example.com',
        phone: '',
        address: 'Teststr. 1, 12345 Teststadt',
        status: 'active',
        tags: [],
        notes: '',
        projects: [],
        activities: [],
      },
    });

    const changed = await invokeDesktopIpc(desktop.page, 'security:changePassword', {
      current: 'erstes-passwort',
      next: 'zweites-passwort',
    });
    expect(changed).toEqual({ ok: true });

    // Restoring the old-password backup asks for its password …
    const needs = await invokeDesktopIpc(desktop.page, 'storage:restoreBackup', { backupPath: outside });
    expect(needs).toMatchObject({ ok: false, needsPassword: true });
    const summary = await invokeDesktopIpc(desktop.page, 'storage:inspectBackup', { path: outside, password: 'erstes-passwort' });
    expect(summary).toMatchObject({ isBillme: true, clients: clientsBefore });
    // … and with it, the backup is re-keyed to the current password.
    const restored = await invokeAndWaitForExit(desktop, 'storage:restoreBackup', {
      backupPath: outside,
      backupPassword: 'erstes-passwort',
    });
    expect(restored).toEqual({ ok: true, restarting: true });
  } finally {
    await desktop.close().catch(() => undefined);
  }

  // 4. Restart with the new password.
  desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    const old = await invokeDesktopIpc(desktop.page, 'security:unlock', { password: 'erstes-passwort', remember: false });
    expect(old.ok).toBe(false);
    await unlock(desktop, 'zweites-passwort');
    const clients = await invokeDesktopIpc(desktop.page, 'clients:list');
    expect(clients).toHaveLength(clientsBefore);
    expect(clients.some((c) => c.id === 'nach-backup')).toBe(false);
  } finally {
    await desktop.close();
  }
});

test('app password: asked at every start, can be switched off and on again', async () => {
  test.setTimeout(240_000);
  const configDir = makeTmpDir('billme-e2e-apppw-');
  const markerFile = path.join(configDir, '.billme-data.json');
  const readMarker = () => JSON.parse(fs.readFileSync(markerFile, 'utf8'));

  let desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    await seedDesktopData(desktop.page);
    // Without encryption there is no app password.
    const refused = await invokeDesktopIpc(desktop.page, 'security:setAskOnStart', { enabled: true });
    expect(refused.ok).toBe(false);
    const res = await invokeAndWaitForExit(desktop, 'security:enable', { password: 'app-passwort-1', askOnStart: true });
    expect(res).toEqual({ ok: true, restarting: true });
  } finally {
    await desktop.close();
  }
  expect(readMarker().askPassword).toBe(true);

  desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    const { page } = desktop;
    expect(await invokeDesktopIpc(page, 'security:getStatus')).toMatchObject({ encrypted: true, locked: true, askOnStart: true });
    await expect(page.getByRole('heading', { name: 'Billme entsperren' })).toBeVisible();
    await expect(page.getByText('Billme ist mit einem App-Passwort geschützt.')).toBeVisible();
    // No "remember in keyring" with an app password.
    await expect(page.getByText(/Im Schlüsselbund merken/)).toHaveCount(0);

    await page.getByPlaceholder('Passwort').fill('falsch-falsch');
    await page.getByRole('button', { name: 'Entsperren' }).click();
    await expect(page.getByText('Das Passwort ist falsch.')).toBeVisible();

    const reloaded = page.waitForEvent('load', { timeout: 30_000 });
    await page.getByPlaceholder('Passwort').fill('app-passwort-1');
    await page.getByRole('button', { name: 'Entsperren' }).click();
    await reloaded;
    await page.waitForFunction(() => Boolean(window.billmeApi));
    expect((await invokeDesktopIpc(page, 'clients:list')).length).toBeGreaterThan(0);

    // Settings: the switch shows the state and turns it off …
    await page.goto(appUrl(desktop.baseUrl, '/settings'));
    await page.locator('nav button').filter({ hasText: 'System' }).last().click();
    const toggle = page.getByRole('switch', { name: /Passwort bei jedem Start abfragen/ });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(readMarker().askPassword).toBeUndefined();
    expect(await invokeDesktopIpc(page, 'security:getStatus')).toMatchObject({ askOnStart: false, locked: false });

    // … and on again.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(readMarker().askPassword).toBe(true);

    // Password change keeps the app password.
    const changed = await invokeDesktopIpc(page, 'security:changePassword', { current: 'app-passwort-1', next: 'app-passwort-2' });
    expect(changed).toEqual({ ok: true });
    expect(readMarker().askPassword).toBe(true);
  } finally {
    await desktop.close();
  }

  desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    expect(await invokeDesktopIpc(desktop.page, 'security:getStatus')).toMatchObject({ locked: true, askOnStart: true });
    await unlock(desktop, 'app-passwort-2');
  } finally {
    await desktop.close();
  }
});

test('moves an encrypted data folder; database and stored PDFs stay readable', async () => {
  test.setTimeout(240_000);
  const configDir = makeTmpDir('billme-e2e-cryptmove-');
  const target = makeTmpDir('billme-e2e-cryptmove-target-');

  let desktop = await launchDesktopApp({ userDataDir: configDir });
  let clientsBefore;
  let markerBeforeMove;
  try {
    await seedDesktopData(desktop.page);
    clientsBefore = (await invokeDesktopIpc(desktop.page, 'clients:list')).length;
    await invokeAndWaitForExit(desktop, 'security:enable', { password: 'umzug-passwort' });
  } finally {
    await desktop.close();
  }

  desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    await unlock(desktop, 'umzug-passwort');
    const invoices = await invokeDesktopIpc(desktop.page, 'invoices:list');
    await invokeDesktopIpc(desktop.page, 'pdf:export', { kind: 'invoice', id: invoices[0].id });
    markerBeforeMove = JSON.parse(fs.readFileSync(path.join(configDir, '.billme-data.json'), 'utf8'));
    const res = await invokeAndWaitForExit(desktop, 'storage:relocate', { path: target, mode: 'move' });
    expect(res).toEqual({ ok: true, restarting: true });
  } finally {
    await desktop.close();
  }

  expect(isPlainSqlite(path.join(target, 'billme.sqlite'))).toBe(false);
  const markerAfterMove = JSON.parse(fs.readFileSync(path.join(target, '.billme-data.json'), 'utf8'));
  const encPdfs = fs.readdirSync(path.join(target, 'exports')).filter((n) => n.endsWith('.pdf.enc'));
  expect(encPdfs.length).toBe(1);

  desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    expect(await invokeDesktopIpc(desktop.page, 'security:getStatus')).toMatchObject({ encrypted: true, locked: true });
    await unlock(desktop, 'umzug-passwort');
    expect((await invokeDesktopIpc(desktop.page, 'storage:getStatus')).dataDir).toBe(target);
    expect((await invokeDesktopIpc(desktop.page, 'clients:list')).length).toBe(clientsBefore);
    // The PDFs stay decryptable: the marker with the wrapped data key moved
    // along unchanged (a new marker would make them unreadable).
    expect(markerAfterMove.encryption).toEqual(markerBeforeMove.encryption);
    expect(markerAfterMove.id).toBe(markerBeforeMove.id);
  } finally {
    await desktop.close();
  }
});
