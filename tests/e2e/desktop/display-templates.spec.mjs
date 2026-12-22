import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { appUrl, invokeDesktopIpc, launchDesktopApp, seedDesktopData } from '../support.mjs';

// Zoom for scaled displays, and templates (incl. import) inside the settings.

const tmpDirs = [];
const makeTmpDir = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
};
test.afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const openSettingsTab = async (page, baseUrl, name) => {
  await page.goto(appUrl(baseUrl, '/settings'));
  await expect(page.getByRole('heading', { name: 'Einstellungen' })).toBeVisible();
  await page.locator('nav button').filter({ hasText: name }).last().click();
};

// PDF bytes without the timestamps Chromium writes into every file.
const pdfBody = (file) =>
  fs
    .readFileSync(file)
    .toString('latin1')
    .replace(/\/(CreationDate|ModDate) \(D:[^)]*\)/g, '');

test('zoom: fixed value applies at once, survives a restart, does not change PDFs', async () => {
  test.setTimeout(180_000);
  const configDir = makeTmpDir('billme-e2e-zoom-');

  let desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    await seedDesktopData(desktop.page);
    const initial = await invokeDesktopIpc(desktop.page, 'window:getZoom');
    expect(initial.preference).toBe('auto');
    expect(initial.factor).toBe(initial.autoFactor);
    expect(initial.autoFactor).toBeGreaterThanOrEqual(0.67);
    expect(initial.autoFactor).toBeLessThanOrEqual(1);

    const invoices = await invokeDesktopIpc(desktop.page, 'invoices:list');
    await invokeDesktopIpc(desktop.page, 'window:setZoom', { preference: 1 });
    const pdfAt100 = await invokeDesktopIpc(desktop.page, 'pdf:export', { kind: 'invoice', id: invoices[0].id });
    const body100 = pdfBody(pdfAt100.path);

    const dprBefore = await desktop.page.evaluate(() => window.devicePixelRatio);
    const state = await invokeDesktopIpc(desktop.page, 'window:setZoom', { preference: 0.67 });
    expect(state).toMatchObject({ preference: 0.67, factor: 0.67 });
    await expect
      .poll(() => desktop.page.evaluate(() => window.devicePixelRatio))
      .toBeCloseTo(dprBefore * 0.67, 2);
    expect(JSON.parse(fs.readFileSync(path.join(configDir, 'display.json'), 'utf8'))).toEqual({ zoom: 0.67 });

    // The hidden PDF window shares the page origin (and with it the zoom level):
    // the PDF must not change.
    const pdfAt67 = await invokeDesktopIpc(desktop.page, 'pdf:export', { kind: 'invoice', id: invoices[0].id });
    expect(pdfBody(pdfAt67.path)).toBe(body100);

    await invokeDesktopIpc(desktop.page, 'window:setZoom', { preference: 1.25 });
  } finally {
    await desktop.close();
  }

  desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    expect(await invokeDesktopIpc(desktop.page, 'window:getZoom')).toMatchObject({ preference: 1.25, factor: 1.25 });

    await openSettingsTab(desktop.page, desktop.baseUrl, 'System');
    const select = desktop.page.getByLabel('Zoom');
    await expect(select).toHaveValue('1.25');
    await select.selectOption('auto');
    await expect.poll(async () => (await invokeDesktopIpc(desktop.page, 'window:getZoom')).preference).toBe('auto');
  } finally {
    await desktop.close();
  }
});

test('templates in the settings: import a file, open the editor, return to the settings', async () => {
  const desktop = await launchDesktopApp();
  try {
    const { page } = desktop;
    await seedDesktopData(page);
    await openSettingsTab(page, desktop.baseUrl, 'Vorlagen');
    await expect(page.getByRole('heading', { name: 'Vorlagen' })).toBeVisible();
    // Templates save on their own: no settings save bar while nothing is pending.
    await expect(page.getByRole('button', { name: 'Einstellungen speichern' })).toHaveCount(0);

    // Export format of an existing template, imported back under a new name.
    const [existing] = await invokeDesktopIpc(page, 'templates:list', { kind: 'offer' }).then(async (list) =>
      list.length ? list : invokeDesktopIpc(page, 'templates:list', { kind: 'invoice' }),
    );
    expect(existing).toBeTruthy();
    const file = path.join(makeTmpDir('billme-e2e-tpl-'), 'vorlage.billme-vorlage.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        format: 'billme-template',
        version: 1,
        exportedAt: new Date().toISOString(),
        template: { kind: 'offer', name: 'Importierte E2E-Vorlage', elements: existing.elements },
      }),
    );
    await page.locator('input[type="file"]').setInputFiles(file);
    await expect(page.getByText('"Importierte E2E-Vorlage" wurde als Angebotsvorlage importiert.')).toBeVisible();
    const offers = await invokeDesktopIpc(page, 'templates:list', { kind: 'offer' });
    const imported = offers.find((t) => t.name === 'Importierte E2E-Vorlage');
    expect(imported?.elements).toEqual(existing.elements);

    // Not a template file: clear error, nothing imported.
    const bad = path.join(path.dirname(file), 'kaputt.json');
    fs.writeFileSync(bad, '{"hallo":1}');
    await page.locator('input[type="file"]').setInputFiles(bad);
    await expect(page.getByText(/Import fehlgeschlagen: Die Datei enthält keine Billme-Vorlage/)).toBeVisible();
    expect(await invokeDesktopIpc(page, 'templates:list', { kind: 'offer' })).toHaveLength(offers.length);

    // Editor and back: lands on the templates tab of the settings again.
    await page.getByRole('heading', { name: 'Importierte E2E-Vorlage' }).click();
    await expect(page).toHaveURL(/#\/templates\/offer\/editor\//);
    await page.getByRole('button', { name: 'Vorlagen' }).first().click();
    await expect(page).toHaveURL(/#\/settings/);
    await expect(page.getByRole('heading', { name: 'Vorlagen' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Importierte E2E-Vorlage' })).toBeVisible();
  } finally {
    await desktop.close();
  }
});
