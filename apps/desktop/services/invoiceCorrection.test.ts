import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { assertCorrectable, buildCorrectionDocument } from '@billme/server-core/services';
import { replacePlaceholders } from '@billme/desktop-utils/placeholders';
import type { Invoice } from '../types';
import { MOCK_SETTINGS } from '../data/mockData';
import { bootstrapSql } from '../db/bootstrap';
import { runMigrations } from '../db/migrate';
import { cancelInvoice, deleteInvoice, getInvoice, listInvoices, upsertInvoice } from '../db/invoicesRepo';
import { setSettings } from '../db/settingsRepo';
import { normalizeInvoiceForEinvoice } from './einvoice/normalizeInvoiceForEinvoice';
import { buildZugferdXml } from './einvoice/zugferdXml';
import { isCountedRevenueInvoice, yearRevenue } from './revenueAlerts';

const baseInvoice = (overrides: Partial<Invoice> = {}): Invoice => ({
  id: 'inv-1',
  number: 'RE-2026-001',
  client: 'Musterfirma GmbH',
  clientEmail: 'kunde@example.com',
  clientAddress: 'Musterstr. 1\n12345 Musterstadt',
  date: '2026-03-01',
  dueDate: '2026-03-15',
  amount: 300,
  status: 'open',
  taxMode: 'small_business_19_ustg',
  items: [
    { description: 'Beratung', quantity: 2, price: 100, total: 200 },
    { description: 'Reise', quantity: 1, price: 100, total: 100 },
  ],
  payments: [],
  history: [],
  ...overrides,
});

describe('buildCorrectionDocument / assertCorrectable', () => {
  it('builds a cancellation with negated positions and a reference to the original', () => {
    const doc = buildCorrectionDocument(baseInvoice(), {
      kind: 'cancellation',
      id: 'storno-1',
      number: 'RE-2026-002',
      date: '2026-04-01',
    });
    expect(doc).toMatchObject({
      id: 'storno-1',
      number: 'RE-2026-002',
      documentKind: 'cancellation',
      relatedInvoiceId: 'inv-1',
      relatedInvoiceNumber: 'RE-2026-001',
      relatedInvoiceDate: '2026-03-01',
      status: 'cancelled',
      amount: -300,
      payments: [],
    });
    expect(doc.items.map((i) => [i.quantity, i.price, i.total])).toEqual([
      [-2, 100, -200],
      [-1, 100, -100],
    ]);
  });

  it('builds a credit note as an editable draft', () => {
    const doc = buildCorrectionDocument(baseInvoice(), { kind: 'credit_note', id: 'gs-1', number: 'X', date: '2026-04-01' });
    expect(doc.status).toBe('draft');
    expect(doc.documentKind).toBe('credit_note');
  });

  it('only allows issued, regular invoices', () => {
    expect(() => assertCorrectable(baseInvoice({ status: 'draft' }), 'cancellation')).toThrow(/Entwürfe/);
    expect(() => assertCorrectable(baseInvoice({ status: 'cancelled' }), 'cancellation')).toThrow(/bereits storniert/);
    expect(() => assertCorrectable(baseInvoice({ documentKind: 'cancellation' }), 'credit_note')).toThrow(/Nur normale/);
    expect(() => assertCorrectable(baseInvoice({ status: 'paid' }), 'cancellation')).not.toThrow();
  });
});

describe('templates and e-invoice for corrections', () => {
  const cancellation = buildCorrectionDocument(baseInvoice(), {
    kind: 'cancellation',
    id: 'storno-1',
    number: 'RE-2026-002',
    date: '2026-04-01',
  });

  it('turns the template title into "Stornorechnung" and adds the reference line', () => {
    const settings = MOCK_SETTINGS as any;
    expect(replacePlaceholders('Rechnung {{invoice.number}}', cancellation, settings)).toBe('Stornorechnung RE-2026-002');
    expect(replacePlaceholders('Rechnungs-Nr: {{invoice.number}}\nDatum: {{invoice.date}}', cancellation, settings)).toBe(
      'Rechnungs-Nr: RE-2026-002\nStorno zu Rechnung Nr. RE-2026-001 vom 01.03.2026\nDatum: 01.04.2026',
    );
    // Regular invoices are untouched.
    expect(replacePlaceholders('Rechnung {{invoice.number}}', baseInvoice(), settings)).toBe('Rechnung RE-2026-001');
    expect(replacePlaceholders('{{invoice.title}}|{{invoice.reference}}', baseInvoice(), settings)).toBe('Rechnung|');
  });

  it('exports cancellations as credit note (381) with positive amounts and a preceding invoice', () => {
    const settings = {
      ...MOCK_SETTINGS,
      company: { ...MOCK_SETTINGS.company, name: 'Billme', street: 'Str. 1', zip: '12345', city: 'Berlin' },
      legal: { ...MOCK_SETTINGS.legal, smallBusinessRule: true },
    } as any;
    const normalized = normalizeInvoiceForEinvoice(cancellation as Invoice, settings);
    expect(normalized.typeCode).toBe('381');
    expect(normalized.totals.grandTotal).toBe(300);
    expect(normalized.lines.every((l) => l.netLineTotal > 0 && l.quantity > 0)).toBe(true);
    const xml = buildZugferdXml(normalized);
    expect(xml).toContain('<ram:TypeCode>381</ram:TypeCode>');
    expect(xml).toMatch(/<ram:InvoiceReferencedDocument>\s*<ram:IssuerAssignedID>RE-2026-001<\/ram:IssuerAssignedID>/);
    expect(xml).toContain('20260301');
  });
});

describe('cancelInvoice (SQLite)', () => {
  const createDb = () => {
    const db = new Database(':memory:');
    db.exec(bootstrapSql);
    runMigrations(db);
    setSettings(db, { ...MOCK_SETTINGS, numbers: { ...MOCK_SETTINGS.numbers, invoicePrefix: 'RE-%Y-', nextInvoiceNumber: 10 } } as any);
    return db;
  };
  const identity = (doc: Invoice) => doc;

  it('creates a numbered cancellation, voids the original and keeps both', () => {
    const db = createDb();
    upsertInvoice(db, baseInvoice(), 'create');

    const { cancellation, original } = cancelInvoice(db, 'inv-1', 'Auftrag storniert', identity);

    expect(original.status).toBe('cancelled');
    expect(cancellation.documentKind).toBe('cancellation');
    expect(cancellation.relatedInvoiceNumber).toBe('RE-2026-001');
    expect(cancellation.number).toMatch(/^RE-\d{4}-/);
    expect(cancellation.amount).toBe(-300);

    const stored = getInvoice(db, cancellation.id)!;
    expect(stored.documentKind).toBe('cancellation');
    expect(stored.relatedInvoiceId).toBe('inv-1');
    expect(listInvoices(db)).toHaveLength(2);

    // Cancelling twice is refused.
    expect(() => cancelInvoice(db, 'inv-1', 'nochmal', identity)).toThrow(/bereits storniert/);
  });

  it('refuses to delete issued invoices but deletes drafts', () => {
    const db = createDb();
    upsertInvoice(db, baseInvoice(), 'create');
    upsertInvoice(db, baseInvoice({ id: 'draft-1', number: 'RE-2026-099', status: 'draft' }), 'create');
    expect(() => deleteInvoice(db, 'inv-1', 'weg damit')).toThrow(/stornieren/);
    deleteInvoice(db, 'draft-1', 'Testentwurf');
    expect(getInvoice(db, 'draft-1')).toBeNull();
    expect(getInvoice(db, 'inv-1')).not.toBeNull();
  });

  it('a cancelled invoice and its cancellation do not count as revenue', () => {
    const db = createDb();
    upsertInvoice(db, baseInvoice(), 'create');
    upsertInvoice(db, baseInvoice({ id: 'inv-2', number: 'RE-2026-003', amount: 500, items: [{ description: 'X', quantity: 1, price: 500, total: 500 }] }), 'create');
    cancelInvoice(db, 'inv-1', 'storno', identity);
    const all = listInvoices(db);
    expect(all.filter(isCountedRevenueInvoice).map((i) => i.id)).toEqual(['inv-2']);
    expect(yearRevenue(all, 2026)).toBe(500);
  });
});
