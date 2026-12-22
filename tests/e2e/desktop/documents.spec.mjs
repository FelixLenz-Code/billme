import { expect, test } from '@playwright/test';
import { appUrl, invokeDesktopIpc, launchDesktopApp, seedDesktopData } from '../support.mjs';

let desktop;

test.beforeEach(async () => {
  desktop = await launchDesktopApp();
  await seedDesktopData(desktop.page);
});

test.afterEach(async () => {
  if (desktop) {
    await desktop.close();
    desktop = undefined;
  }
});

test('opens a document and converts an accepted offer to an invoice', async () => {
  const { page, baseUrl } = desktop;
  const invoicesBefore = await invokeDesktopIpc(page, 'invoices:list', {});
  const invoiceIdsBefore = new Set(invoicesBefore.map((invoice) => invoice.id));
  const acceptedOffer = (await invokeDesktopIpc(page, 'offers:list', {})).find(
    (offer) =>
      offer.acceptedAt
      || offer.acceptedBy
      || offer.shareDecision === 'accepted'
      || offer.status === 'accepted',
  );
  expect(acceptedOffer).toBeTruthy();

  await page.goto(appUrl(baseUrl, '/documents'));

  await expect(page.getByRole('button', { name: 'Vorlagen' })).toBeVisible();
  const visibleInvoiceNumber = page.getByText(/^RE-\d{4}-\d{3}$/).first();
  await expect(visibleInvoiceNumber).toBeVisible();
  const openedInvoiceNumber = await visibleInvoiceNumber.textContent();
  await visibleInvoiceNumber.click();
  await expect(page.getByRole('heading', { name: openedInvoiceNumber ?? /RE-\d{4}-\d{3}/ })).toBeVisible();
  await invokeDesktopIpc(page, 'documents:convertOfferToInvoice', { offerId: acceptedOffer.id });

  const invoicesAfter = await invokeDesktopIpc(page, 'invoices:list', {});
  expect(invoicesAfter).toHaveLength(invoicesBefore.length + 1);
  const createdInvoice = invoicesAfter.find((invoice) => !invoiceIdsBefore.has(invoice.id));
  expect(createdInvoice?.clientId).toBe(acceptedOffer.clientId);
});

test('new invoice: service period shows the date month, number fields can be cleared', async () => {
  const { page, baseUrl } = desktop;
  await page.goto(appUrl(baseUrl, '/documents'));
  await page.getByTitle('Neue Rechnung').click();
  await expect(page).toHaveURL(/#\/documents\/edit/);

  // Empty service period: the field shows the month the document prints.
  const today = new Date().toISOString().slice(0, 7);
  await expect(page.getByLabel('Leistungszeitraum')).toHaveValue(today);
  await expect(page.getByText('Monat des Rechnungsdatums')).toBeVisible();
  await page.getByLabel('Leistungszeitraum').fill('2026-03');
  await expect(page.getByLabel('Leistungszeitraum')).toHaveValue('2026-03');
  await expect(page.getByText('Monat des Rechnungsdatums')).toHaveCount(0);

  await page.getByRole('button', { name: 'Neu', exact: true }).click();
  const price = page.locator('label', { hasText: 'Einzel (€)' }).last().locator('xpath=following-sibling::input');
  await price.fill('0');
  // A lone 0 can be deleted …
  await price.press('Backspace');
  await expect(price).toHaveValue('');
  // … and replaced by another number.
  await price.pressSequentially('85');
  await expect(price).toHaveValue('85');
  await price.blur();
  await expect(price).toHaveValue('85');
});

test('document editor: the preview can be zoomed', async () => {
  const { page, baseUrl } = desktop;
  await page.goto(appUrl(baseUrl, '/documents'));
  await page.getByTitle('Neue Rechnung').click();
  const toolbar = page.getByRole('toolbar', { name: 'Zoom der Vorschau' });
  const percent = toolbar.getByRole('button', { name: 'Zoom auf 100 % setzen' });
  const pageBox = page.locator('[data-preview-page]');
  const width = async () => (await pageBox.boundingBox()).width;

  // Starts fitted to the width (pressed), at most 100 %.
  await expect(toolbar.getByRole('button', { name: 'Seitenbreite' })).toHaveAttribute('aria-pressed', 'true');

  await percent.click();
  await expect(percent).toHaveText('100%');
  expect(Math.round(await width())).toBe(794);

  await toolbar.getByRole('button', { name: 'Vergrößern' }).click();
  await expect(percent).toHaveText('110%');
  expect(Math.round(await width())).toBe(Math.round(794 * 1.1));
  await toolbar.getByRole('button', { name: 'Verkleinern' }).click();
  await toolbar.getByRole('button', { name: 'Verkleinern' }).click();
  await expect(percent).toHaveText('90%');

  // Ctrl + mouse wheel over the preview.
  await page.getByTestId('preview-scroll').hover();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect(percent).toHaveText('100%');
  // … only the page, not the whole app.
  await page.waitForTimeout(300);
  expect((await invokeDesktopIpc(page, 'window:getZoom')).preference).toBe('auto');

  // Touchpad pinch over the preview zooms the page, not the whole view.
  const cdp = await page.context().newCDPSession(page);
  const area0 = await page.getByTestId('preview-scroll').boundingBox();
  await cdp.send('Input.synthesizePinchGesture', {
    x: Math.round(area0.x + area0.width / 2),
    y: Math.round(area0.y + area0.height / 2),
    scaleFactor: 1.5,
    gestureSourceType: 'mouse',
  });
  await expect.poll(async () => Number((await percent.textContent()).replace('%', ''))).toBeGreaterThan(100);
  expect(await page.evaluate(() => window.visualViewport.scale)).toBeCloseTo(1, 2);

  // Zoomed in, the page scrolls instead of being cut off on the left.
  await percent.click();
  for (let i = 0; i < 5; i += 1) await toolbar.getByRole('button', { name: 'Vergrößern' }).click();
  await expect(percent).toHaveText('200%');
  const scroll = page.getByTestId('preview-scroll');
  expect(await scroll.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await scroll.evaluate((el) => { el.scrollLeft = 0; });
  const box = await pageBox.boundingBox();
  const area = await scroll.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(area.x);

  await toolbar.getByRole('button', { name: 'Ganze Seite' }).click();
  const fitted = await pageBox.boundingBox();
  expect(fitted.height).toBeLessThanOrEqual(area.height);
});
