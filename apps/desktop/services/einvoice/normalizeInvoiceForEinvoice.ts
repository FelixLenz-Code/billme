import type { AppSettings, Invoice } from '../../types';
import { toServiceMonth } from '@billme/desktop-utils/formatters';
import {
  getDefaultTaxRate,
  getInvoiceTaxExemptionReason,
  getInvoiceTaxModeDefinition,
  resolveInvoiceTaxMode,
} from '../taxMode';

type NormalizedAddress = {
  name: string;
  street: string;
  city: string;
  postalCode: string;
  countryCode: string;
};

export type NormalizedEinvoice = {
  invoiceNumber: string;
  // 380 = commercial invoice, 381 = credit note (used for cancellation
  // invoices and credit notes; amounts are then stated positive).
  typeCode: '380' | '381';
  // BT-25/BT-26: invoice a credit note refers to.
  precedingInvoice?: { number: string; issueDate?: string };
  // BG-14: service period (month from "Leistungszeitraum"); otherwise the
  // issue date is stated as delivery date (BT-72).
  billingPeriod?: { start: string; end: string };
  deliveryDate: string;
  // BG-17: bank account for SEPA credit transfer (from settings).
  payment?: { iban: string; bic?: string; accountName?: string };
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  currency: 'EUR';
  seller: NormalizedAddress & {
    vatId?: string;
    taxId?: string;
  };
  buyer: NormalizedAddress;
  lines: Array<{
    lineId: string;
    name: string;
    quantity: number;
    unitCode: string;
    netUnitPrice: number;
    netLineTotal: number;
    taxRate: number;
    taxCategoryCode: 'S' | 'E' | 'AE' | 'O';
    taxExemptionReason?: string;
  }>;
  totals: {
    lineNetTotal: number;
    taxTotal: number;
    grandTotal: number;
  };
};

const toIsoDate = (value: string | undefined, fieldName: string): string => {
  if (!value) throw new Error(`ZUGFeRD Export fehlgeschlagen: Feld "${fieldName}" fehlt.`);
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`ZUGFeRD Export fehlgeschlagen: Feld "${fieldName}" fehlt.`);
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  if (!match) throw new Error(`ZUGFeRD Export fehlgeschlagen: Feld "${fieldName}" hat kein gültiges Datumsformat.`);
  return match[1]!;
};

const toAmount = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

const parseAddressFromLine = (line: string | undefined): { postalCode: string; city: string } => {
  const raw = (line ?? '').trim();
  const m = /^(\d{4,6})\s+(.+)$/.exec(raw);
  if (m) return { postalCode: m[1]!, city: m[2]!.trim() };
  return { postalCode: '', city: raw };
};

const normalizeBuyerAddress = (invoice: Invoice): NormalizedAddress => {
  const fromJson = (invoice.billingAddressJson ?? undefined) as
    | {
        company?: string;
        contactPerson?: string;
        street?: string;
        city?: string;
        zip?: string;
        postalCode?: string;
        country?: string;
      }
    | undefined;

  if (fromJson && typeof fromJson === 'object') {
    const name = (fromJson.company || invoice.client || '').trim();
    const street = (fromJson.street || '').trim();
    const postalCode = (fromJson.postalCode || fromJson.zip || '').trim();
    const city = (fromJson.city || '').trim();
    const countryCode = (fromJson.country || 'DE').trim().toUpperCase();
    if (name && street && postalCode && city) {
      return { name, street, postalCode, city, countryCode: countryCode || 'DE' };
    }
  }

  const lines = (invoice.clientAddress ?? '')
    .split('\n')
    .map((v) => v.trim())
    .filter(Boolean);
  const street = lines[0] ?? '';
  const cityLine = lines[1] ?? '';
  const parsed = parseAddressFromLine(cityLine);
  return {
    name: (invoice.client || '').trim(),
    street,
    city: parsed.city,
    postalCode: parsed.postalCode,
    countryCode: 'DE',
  };
};

const normalizeSellerAddress = (settings: AppSettings): NormalizedAddress & { vatId?: string; taxId?: string } => {
  const companyName = settings.company.name.trim();
  const street = settings.company.street.trim();
  const city = settings.company.city.trim();
  const postalCode = settings.company.zip.trim();
  const vatId = settings.finance.vatId.trim();
  const taxId = settings.finance.taxId.trim();

  return {
    name: companyName,
    street,
    city,
    postalCode,
    countryCode: 'DE',
    vatId: vatId || undefined,
    taxId: taxId || undefined,
  };
};

const assertRequired = (label: string, value: string) => {
  if (!value.trim()) {
    throw new Error(`ZUGFeRD Export fehlgeschlagen: Pflichtfeld "${label}" fehlt.`);
  }
};

export const normalizeInvoiceForEinvoice = (
  invoice: Invoice,
  settings: AppSettings,
): NormalizedEinvoice => {
  const seller = normalizeSellerAddress(settings);
  const buyer = normalizeBuyerAddress(invoice);
  const taxMode = resolveInvoiceTaxMode(invoice.taxMode, settings);
  const definition = getInvoiceTaxModeDefinition(taxMode);
  const isZeroVatMode = Boolean(definition.forceZeroVat);
  const defaultTaxRate = isZeroVatMode ? 0 : getDefaultTaxRate(settings);
  const taxExemptionReason = getInvoiceTaxExemptionReason(taxMode, invoice.taxMeta);

  assertRequired('Rechnungsnummer', invoice.number);
  assertRequired('Rechnungsdatum', invoice.date);
  assertRequired('Fälligkeitsdatum', invoice.dueDate);
  assertRequired('Verkäufer Name', seller.name);
  assertRequired('Verkäufer Straße', seller.street);
  assertRequired('Verkäufer PLZ', seller.postalCode);
  assertRequired('Verkäufer Ort', seller.city);
  assertRequired('Käufer Name', buyer.name);
  assertRequired('Käufer Straße', buyer.street);
  assertRequired('Käufer PLZ', buyer.postalCode);
  assertRequired('Käufer Ort', buyer.city);

  // Cancellation invoices and credit notes carry negative amounts in Billme;
  // as e-invoice type 381 (credit note) they are stated with inverted sign.
  const isCorrection = Boolean(invoice.documentKind && invoice.documentKind !== 'invoice');
  const sign = isCorrection ? -1 : 1;

  const lines = (invoice.items ?? []).map((item, idx) => {
    const quantity = sign * (toAmount(item.quantity) || 1);
    const netLineTotal = round2(sign * toAmount(item.total));
    const netUnitPrice = round2(quantity === 0 ? 0 : netLineTotal / quantity);
    const taxRate = defaultTaxRate;
    return {
      lineId: String(idx + 1),
      name: (item.description || `Position ${idx + 1}`).trim(),
      quantity,
      unitCode: 'C62', // piece
      netUnitPrice,
      netLineTotal,
      taxRate,
      taxCategoryCode: definition.einvoiceCategoryCode,
      taxExemptionReason,
    };
  });

  if (lines.length === 0) {
    throw new Error('ZUGFeRD Export fehlgeschlagen: Rechnung enthält keine Positionen.');
  }

  const lineNetTotal = round2(lines.reduce((acc, line) => acc + line.netLineTotal, 0));
  const taxTotal = round2(
    isZeroVatMode
      ? 0
      : lines.reduce((acc, line) => acc + line.netLineTotal * (line.taxRate / 100), 0),
  );
  const grandTotal = round2(lineNetTotal + taxTotal);

  const billingPeriod = (() => {
    const m = /^(\d{4})-(\d{2})/.exec(toServiceMonth(invoice.servicePeriod));
    if (!m) return undefined;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return { start: `${m[1]}-${m[2]}-01`, end: `${m[1]}-${m[2]}-${String(lastDay).padStart(2, '0')}` };
  })();

  return {
    invoiceNumber: invoice.number.trim(),
    billingPeriod,
    deliveryDate: toIsoDate(invoice.date, 'date'),
    payment: (() => {
      const iban = (settings.finance.iban ?? '').replace(/\s+/g, '').toUpperCase();
      if (!iban) return undefined;
      return {
        iban,
        bic: settings.finance.bic?.trim() || undefined,
        accountName: settings.company.name.trim() || undefined,
      };
    })(),
    typeCode: isCorrection ? '381' : '380',
    precedingInvoice:
      isCorrection && invoice.relatedInvoiceNumber
        ? {
            number: invoice.relatedInvoiceNumber,
            issueDate: invoice.relatedInvoiceDate ? toIsoDate(invoice.relatedInvoiceDate, 'relatedInvoiceDate') : undefined,
          }
        : undefined,
    issueDate: toIsoDate(invoice.date, 'date'),
    dueDate: toIsoDate(invoice.dueDate, 'dueDate'),
    currency: 'EUR',
    seller,
    buyer,
    lines,
    totals: {
      lineNetTotal,
      taxTotal,
      grandTotal,
    },
  };
};
