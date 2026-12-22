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
    expect(JSON.parse(fs.readFileSync(path.join(configDir, 'display.json'), 'utf8'))).toEqual({ zoom: 0.67, shortcuts: true, pinch: true });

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

test('app zoom with Ctrl + / Ctrl − / Ctrl 0 and Ctrl + wheel, can be switched off', async () => {
  const configDir = makeTmpDir('billme-e2e-zoomkeys-');
  const desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    const { page } = desktop;
    await seedDesktopData(page);
    const zoom = () => invokeDesktopIpc(page, 'window:getZoom');
    expect((await zoom()).shortcuts).toBe(true);
    await invokeDesktopIpc(page, 'window:setZoom', { preference: 1 });

    // Real input path (Playwright's synthetic keys bypass before-input-event).
    const send = (event) =>
      desktop.app.evaluate(({ BrowserWindow }, e) => BrowserWindow.getAllWindows()[0].webContents.sendInputEvent(e), event);
    const ctrlKey = async (keyCode) => {
      await send({ type: 'keyDown', keyCode, modifiers: ['control'] });
      await send({ type: 'keyUp', keyCode, modifiers: ['control'] });
    };

    await ctrlKey('+');
    await expect.poll(async () => (await zoom()).preference).toBe(1.1);
    await ctrlKey('-');
    await ctrlKey('-');
    await expect.poll(async () => (await zoom()).preference).toBe(0.9);
    await ctrlKey('0');
    await expect.poll(async () => (await zoom()).preference).toBe('auto');

    // Ctrl + mouse wheel on a normal page: exactly one step per notch.
    await invokeDesktopIpc(page, 'window:setZoom', { preference: 1 });
    await send({ type: 'mouseWheel', x: 300, y: 300, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: ['control'] });
    await expect.poll(async () => (await zoom()).preference).toBe(1.1);
    await page.waitForTimeout(300);
    expect((await zoom()).preference).toBe(1.1);

    // Switched off in the settings: shortcuts do nothing.
    await openSettingsTab(page, desktop.baseUrl, 'System');
    const toggle = page.getByRole('switch', { name: /Mit Tastatur und Mausrad zoomen/ });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await ctrlKey('+');
    await send({ type: 'mouseWheel', x: 300, y: 300, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: ['control'] });
    await page.waitForTimeout(300);
    expect((await zoom()).preference).toBe(1.1);
    expect(JSON.parse(fs.readFileSync(path.join(configDir, 'display.json'), 'utf8'))).toEqual({ zoom: 1.1, shortcuts: false, pinch: true });
  } finally {
    await desktop.close();
  }
});

test('touchpad pinch magnifies the view like a picture, can be switched off', async () => {
  const configDir = makeTmpDir('billme-e2e-pinch-');
  const desktop = await launchDesktopApp({ userDataDir: configDir });
  try {
    const { page } = desktop;
    await seedDesktopData(page);
    await page.goto(appUrl(desktop.baseUrl, '/'));
    await page.reload();
    await expect(page.getByRole('heading', { name: /Umsatz/ }).first()).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    // Pinch at the centre of the current view (CI screens are small).
    const pinch = async (scaleFactor) => {
      const { x, y } = await page.evaluate(() => ({
        // Coordinates are relative to the visible (possibly magnified) area.
        x: Math.round(window.visualViewport.width / 2),
        y: Math.round(window.visualViewport.height / 2),
      }));
      await cdp.send('Input.synthesizePinchGesture', { x, y, scaleFactor, gestureSourceType: 'mouse' });
    };
    const view = () =>
      page.evaluate(() => ({ scale: window.visualViewport.scale, left: window.visualViewport.offsetLeft, top: window.visualViewport.offsetTop }));
    const appZoomBefore = await invokeDesktopIpc(page, 'window:getZoom');
    expect(appZoomBefore.pinch).toBe(true);

    // Spread the fingers: the spot under them is magnified.
    await pinch(2.5);
    await expect.poll(async () => (await view()).scale).toBeCloseTo(2.5, 1);
    const zoomed = await view();
    expect(zoomed.left).toBeGreaterThan(0);
    expect(zoomed.top).toBeGreaterThan(0);
    // The layout zoom of the app is untouched.
    expect(await invokeDesktopIpc(page, 'window:getZoom')).toEqual(appZoomBefore);

    // Pinch out: back to the full view.
    await pinch(0.2);
    await expect.poll(async () => (await view()).scale).toBeCloseTo(1, 2);

    // Switched off: the gesture does nothing.
    await openSettingsTab(page, desktop.baseUrl, 'System');
    const toggle = page.getByRole('switch', { name: /Mit zwei Fingern heranzoomen/ });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await pinch(2.5);
    await page.waitForTimeout(300);
    expect((await view()).scale).toBeCloseTo(1, 2);
    expect(JSON.parse(fs.readFileSync(path.join(configDir, 'display.json'), 'utf8'))).toMatchObject({ pinch: false });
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
