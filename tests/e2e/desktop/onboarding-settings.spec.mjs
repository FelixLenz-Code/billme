import { expect, test } from '@playwright/test';
import {
  appUrl,
  createDesktopSettings,
  getDesktopSettings,
  launchDesktopApp,
  seedDesktopData,
  setDesktopSettings,
} from '../support.mjs';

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

test('completes the onboarding flow from an empty company profile', async () => {
  const { page, baseUrl } = desktop;

  await setDesktopSettings(
    page,
    createDesktopSettings({
      onboardingCompleted: false,
      company: {
        name: '',
      },
    }),
  );

  await page.goto(appUrl(baseUrl, '/'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Billme startklar machen' })).toBeVisible();

  await page.getByLabel('Firmenname').fill('Browser Test GmbH');
  await page.getByRole('button', { name: 'Weiter zu Abrechnung' }).click();
  await page.getByRole('button', { name: 'Weiter zu Feinschliff' }).click();
  await page.getByRole('button', { name: 'Zu Angeboten und Rechnungen' }).click();

  await expect(page.getByRole('button', { name: 'Dokumente' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Billme startklar machen' })).toHaveCount(0);
});

test('saves company settings and shows the saved toast', async () => {
  const { page, baseUrl } = desktop;
  await page.goto(appUrl(baseUrl, '/settings'));

  await expect(page.getByRole('heading', { name: 'Einstellungen' })).toBeVisible();

  // Not the first text input: that one is the global search.
  await page.locator('label', { hasText: 'Firmenname' }).locator('xpath=following-sibling::input').fill('Browser Test GmbH');
  await page.getByRole('button', { name: 'Einstellungen speichern' }).click();

  await expect(page.getByText('Einstellungen gespeichert!')).toBeVisible();
  expect((await getDesktopSettings(page)).company.name).toBe('Browser Test GmbH');
});

test('monthly revenue limit from the settings is used on the dashboard', async () => {
  const { page, baseUrl } = desktop;
  await page.goto(appUrl(baseUrl, '/settings'));

  await page.getByRole('button', { name: /Rechtliches/ }).click();
  await page.getByLabel('Monatsgrenze (€)').fill('750');
  await page.getByRole('button', { name: 'Einstellungen speichern' }).click();
  await expect(page.getByText('Einstellungen gespeichert!')).toBeVisible();
  await page.goto(appUrl(baseUrl, '/'));
  await expect(page.getByText(/Monatsgrenze 750,00/)).toBeVisible();
});
