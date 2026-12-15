import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCorrectionDocument } from '@billme/server-core/services';
import type { AppSettings, Invoice } from '../../types';
import { MOCK_SETTINGS } from '../../data/mockData';
import { buildXRechnungXml, prepareXRechnung, XRECHNUNG_GUIDELINE_ID } from './xrechnungXml';
import { normalizeInvoiceForEinvoice } from './normalizeInvoiceForEinvoice';
import { buildZugferdXml } from './zugferdXml';

const settings: AppSettings = {
  ...MOCK_SETTINGS,
  company: {
    ...MOCK_SETTINGS.company,
    name: 'Muster Design',
    owner: 'Max Muster',
    street: 'Hauptstr. 1',
    zip: '10115',
    city: 'Berlin',
    email: 'max@muster.example',
    phone: '+49 30 123456',
  },
  finance: { ...MOCK_SETTINGS.finance, iban: 'DE89 3704 0044 0532 0130 00', bic: 'COBADEFFXXX', taxId: '12/345/67890', vatId: '' },
  legal: { ...MOCK_SETTINGS.legal, smallBusinessRule: true },
} as AppSettings;

const invoice: Invoice = {
  id: 'inv-x',
  number: 'RE-2026-010',
  client: 'Stadt Musterhausen',
  clientEmail: 'rechnung@musterhausen.example',
  clientAddress: 'Rathausplatz 1\n12345 Musterhausen',
  date: '2026-05-04',
  dueDate: '2026-05-18',
  servicePeriod: '2026-04',
  amount: 450,
  status: 'open',
  taxMode: 'small_business_19_ustg',
  items: [
    { description: 'Webdesign', quantity: 3, price: 120, total: 360 },
    { description: 'Hosting <Mai> & Support', quantity: 1, price: 90, total: 90 },
  ],
  payments: [],
  history: [],
};
const client = { leitwegId: '04011000-12345-67', customerNumber: 'KD-0007', email: '' };

const writeArtifact = (name: string, xml: string) => {
  const dir = process.env.XRECHNUNG_OUT;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), xml);
};

describe('XRechnung', () => {
  it('builds an XRechnung 3.0 invoice with the German mandatory fields', () => {
    const { doc, extras } = prepareXRechnung(invoice, settings, client);
    const xml = buildXRechnungXml(doc, extras);
    writeArtifact('xrechnung-invoice.xml', xml);
    expect(xml).toContain(XRECHNUNG_GUIDELINE_ID);
    expect(xml).toContain('<ram:BuyerReference>04011000-12345-67</ram:BuyerReference>');
    expect(xml).toContain('<ram:IBANID>DE89370400440532013000</ram:IBANID>');
    expect(xml).toContain('<ram:CategoryCode>E</ram:CategoryCode>');
    expect(xml).toContain('Hosting &lt;Mai&gt; &amp; Support');
    expect(xml).toContain('<ram:GrandTotalAmount>450.00</ram:GrandTotalAmount>');
  });

  it('builds a cancellation as credit note 381 with reference', () => {
    const storno = buildCorrectionDocument(invoice, { kind: 'cancellation', id: 's', number: 'RE-2026-011', date: '2026-05-20' });
    const { doc, extras } = prepareXRechnung(storno as Invoice, settings, client);
    const xml = buildXRechnungXml(doc, extras);
    writeArtifact('xrechnung-cancellation.xml', xml);
    expect(xml).toContain('<ram:TypeCode>381</ram:TypeCode>');
    expect(xml).toContain('<ram:GrandTotalAmount>450.00</ram:GrandTotalAmount>');
    expect(xml).toContain('<ram:IssuerAssignedID>RE-2026-010</ram:IssuerAssignedID>');
  });

  it('states the service month as billing period and the seller tax number as identifier', () => {
    const { doc, extras } = prepareXRechnung(invoice, settings, client);
    const xml = buildXRechnungXml(doc, extras);
    expect(xml).toMatch(/<ram:BillingSpecifiedPeriod>[\s\S]*20260401[\s\S]*20260430/);
    expect(xml).toContain('<ram:ID>12/345/67890</ram:ID>');
  });

  it('ZUGFeRD for small businesses (no VAT ID, no service period) is EN 16931 compliant input', () => {
    const plain = { ...invoice, servicePeriod: undefined };
    const xml = buildZugferdXml(normalizeInvoiceForEinvoice(plain, settings));
    writeArtifact('zugferd-small-business.xml', xml);
    expect(xml).toContain('<ram:ID>12/345/67890</ram:ID>');
    expect(xml).toContain('<ram:ActualDeliverySupplyChainEvent>');
  });

  it('names the missing field', () => {
    const noIban = { ...settings, finance: { ...settings.finance, iban: '' } } as AppSettings;
    expect(() => prepareXRechnung(invoice, noIban, client)).toThrow(/IBAN/);
    expect(() => prepareXRechnung(invoice, settings, { leitwegId: '', customerNumber: '', email: '' })).toThrow(/Leitweg-ID/);
  });

  it('falls back to the customer number as buyer reference', () => {
    const { extras } = prepareXRechnung(invoice, settings, { leitwegId: '', customerNumber: 'KD-0007', email: '' });
    expect(extras.buyerReference).toBe('KD-0007');
  });
});
