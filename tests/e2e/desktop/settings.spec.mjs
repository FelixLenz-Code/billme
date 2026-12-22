import { expect, test } from '@playwright/test';
import { appUrl, getDesktopSettings, invokeDesktopIpc, launchDesktopApp, seedDesktopData } from '../support.mjs';

let desktop;

test.beforeEach(async () => {
  desktop = await launchDesktopApp();
  await seedDesktopData(desktop.page, { settingsOverrides: { automation: { dunningEnabled: true } } });
  await desktop.page.goto(appUrl(desktop.baseUrl, '/settings'));
  await desktop.page.reload();
  await expect(desktop.page.getByRole('heading', { name: 'Einstellungen' })).toBeVisible();
});

test.afterEach(async () => {
  if (desktop) {
    await desktop.close();
    desktop = undefined;
  }
});

const openTab = (page, name) => page.locator('nav button').filter({ hasText: name }).last().click();
const fieldByLabel = (page, label) =>
  page.locator('div', { has: page.locator('> label', { hasText: label }) }).last().locator('input');
const saveButton = (page) => page.getByRole('button', { name: 'Einstellungen speichern' });

test('save button and result stay in view on long pages', async () => {
  const { page } = desktop;
  await openTab(page, 'Rechtliches');
  await expect(saveButton(page)).toBeInViewport({ ratio: 1 });

  await page.getByRole('switch', { name: /Kleinunternehmerregelung/ }).click();
  await expect(page.getByText('Ungespeicherte Änderungen')).toBeInViewport();
  await page.locator('textarea').last().scrollIntoViewIfNeeded();
  await saveButton(page).click();
  await expect(page.getByText('Einstellungen gespeichert!')).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Ungespeicherte Änderungen')).toHaveCount(0);
});

test('saving does not reset counters that changed in the background', async () => {
  const { page } = desktop;
  const before = (await getDesktopSettings(page)).numbers.nextInvoiceNumber;
  await invokeDesktopIpc(page, 'numbers:reserve', { kind: 'invoice' });

  await fieldByLabel(page, 'Firmenname').fill('Neuer Name GmbH');
  await saveButton(page).click();
  await expect(page.getByText('Einstellungen gespeichert!')).toBeVisible();

  const after = await getDesktopSettings(page);
  expect(after.company.name).toBe('Neuer Name GmbH');
  expect(after.numbers.nextInvoiceNumber).toBe(before + 1);
});

test('an emptied number field keeps its value and does not block saving', async () => {
  const { page } = desktop;
  const { paymentTermsDays } = (await getDesktopSettings(page)).legal;
  await openTab(page, 'Rechtliches');
  const field = fieldByLabel(page, 'Zahlungsziel');
  await field.fill('');
  await expect(field).toHaveValue('');
  await page.locator('textarea').first().fill('Neuer Text');
  await expect(field).toHaveValue(String(paymentTermsDays));
  await saveButton(page).click();
  await expect(page.getByText('Einstellungen gespeichert!')).toBeVisible();
  expect((await getDesktopSettings(page)).legal).toMatchObject({ paymentTermsDays, defaultIntroText: 'Neuer Text' });
});

test('an invalid portal address is reported instead of failing silently', async () => {
  const { page } = desktop;
  await openTab(page, 'Portal');
  await page.getByPlaceholder('https://offers.example.com').fill('http://example.com');
  await openTab(page, 'Stammdaten');
  await saveButton(page).click();
  await expect(page.getByText(/Nicht gespeichert: Die Portal-Adresse/)).toBeInViewport();
  await expect(page.getByPlaceholder('https://offers.example.com')).toBeVisible();
});

test('asks before leaving with unsaved changes', async () => {
  const { page } = desktop;
  const dialog = page.getByRole('alertdialog');
  const name = fieldByLabel(page, 'Firmenname');
  const navTo = (label) => page.locator('header nav button').filter({ hasText: label }).click();

  // Cancel keeps the page and the edit.
  await name.fill('Entwurf GmbH');
  await navTo('Kunden');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(name).toHaveValue('Entwurf GmbH');

  // Discard leaves without saving.
  await navTo('Kunden');
  await dialog.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(page.getByRole('heading', { name: 'Kunden' })).toBeVisible();
  expect((await getDesktopSettings(page)).company.name).not.toBe('Entwurf GmbH');

  // Save stores the edit and leaves.
  await page.goto(appUrl(desktop.baseUrl, '/settings'));
  await name.fill('Gespeichert GmbH');
  await navTo('Kunden');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('heading', { name: 'Kunden' })).toBeVisible();
  expect((await getDesktopSettings(page)).company.name).toBe('Gespeichert GmbH');

  // Without edits there is no question.
  await page.goto(appUrl(desktop.baseUrl, '/settings'));
  await navTo('Projekte');
  await expect(page.getByRole('heading', { name: 'Projekte' })).toBeVisible();
});

test('closing the window with unsaved changes asks first', async () => {
  const { app, page } = desktop;
  // Answer the native dialog: first "back", then "discard and close".
  await app.evaluate(({ dialog }) => {
    globalThis.closeQuestions = 0;
    dialog.showMessageBoxSync = () => (globalThis.closeQuestions++ === 0 ? 0 : 1);
  });
  await fieldByLabel(page, 'Firmenname').fill('Entwurf GmbH');
  // beforeunload only fires after a real user interaction.
  await page.getByRole('heading', { name: 'Unternehmensdaten' }).click();

  await invokeDesktopIpc(page, 'window:close');
  await expect.poll(() => app.evaluate(() => globalThis.closeQuestions)).toBe(1);
  await expect(fieldByLabel(page, 'Firmenname')).toHaveValue('Entwurf GmbH');

  const closed = page.waitForEvent('close');
  await invokeDesktopIpc(page, 'window:close').catch(() => undefined);
  await closed;
});

test('main navigation fits the smallest window', async () => {
  const { app, page } = desktop;
  // Checks exact CSS widths: no automatic zoom (small CI screens would get it).
  await invokeDesktopIpc(page, 'window:setZoom', { preference: 1 });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].unmaximize());
  for (const width of [1024, 1280]) {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 800), width);
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
    await page.waitForTimeout(400);
    const overflow = await page.locator('header nav').evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
});

test('dunning placeholders are inserted at the cursor', async () => {
  const { page } = desktop;
  await openTab(page, 'Mahnwesen');
  const text = page.locator('textarea').first();
  await text.fill('Hallo !');
  await text.evaluate((el) => el.setSelectionRange(6, 6));
  await page.getByTitle('Kunde einfügen').first().click();
  await expect(text).toHaveValue('Hallo %C!');
});
