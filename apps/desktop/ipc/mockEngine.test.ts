import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ipcRoutes } from './contract';
import { createMockInvoke } from './mockEngine';

describe('mockEngine route coverage', () => {
  it('contains handlers for all IPC routes', () => {
    const contractRoutes = Object.keys(ipcRoutes).sort();
    const switchCases = [
      ...new Set(
        readFileSync(path.resolve(process.cwd(), 'ipc/mockEngine.ts'), 'utf8')
          .match(/case '[-a-zA-Z0-9:]+'/g)
          ?.map((line) => line.slice(6, -1)) ?? [],
      ),
    ].sort();

    expect(switchCases).toEqual(contractRoutes);
  });

  it('supports browser/demo critical routes', async () => {
    const invoke = createMockInvoke();

    const invoices = await invoke('invoices:list', undefined);
    expect(invoices.length).toBeGreaterThan(0);

    const email = await invoke('email:send', {
      documentType: 'invoice',
      documentId: invoices[0]!.id,
      recipientEmail: 'demo@example.com',
      recipientName: 'Demo',
      subject: 'Test',
      bodyText: 'Body',
    });
    expect(email.success).toBe(true);

    const emailCheck = await invoke('email:testConfig', {
      provider: 'smtp',
      smtpHost: 'smtp.example.com',
      smtpPort: 587,
      smtpSecure: true,
      smtpUser: 'demo@example.com',
      smtpPassword: 'secret',
    });
    expect(emailCheck.success).toBe(true);

    const dunningRun = await invoke('dunning:manualRun', undefined);
    expect(dunningRun.success).toBe(true);

    const dunningStatus = await invoke('dunning:getInvoiceStatus', { invoiceId: invoices[0]!.id });
    expect(typeof dunningStatus.currentLevel).toBe('number');

    const offers = await invoke('offers:list', undefined);
    const converted = await invoke('documents:convertOfferToInvoice', { offerId: offers[0]!.id });
    expect(converted.id).toBeTruthy();

    const pdf = await invoke('pdf:export', { kind: 'invoice', id: invoices[0]!.id });
    expect(pdf.path.startsWith('mock://pdf/')).toBe(true);
  });

  it('skips duplicate customer numbers when auto-assigning a blank Kundennummer', async () => {
    const invoke = createMockInvoke();
    const settings = await invoke('settings:get', undefined);
    expect(settings).not.toBeNull();
    if (!settings) {
      throw new Error('Expected mock settings');
    }

    await invoke('settings:set', {
      settings: {
        ...settings,
        numbers: {
          ...settings.numbers,
          nextCustomerNumber: 1,
        },
      },
    });

    const saved = await invoke('clients:upsert', {
      client: {
        id: 'client-stale-counter',
        customerNumber: undefined,
        company: 'Neue Kundin GmbH',
        contactPerson: '',
        email: '',
        phone: '',
        address: '',
        status: 'active',
        tags: [],
        notes: '',
        projects: [],
        activities: [],
        addresses: [],
        emails: [],
      },
    });

    expect(saved.customerNumber).toBe('KD-0004');
  });
});
