import React from 'react';

type InvoiceItemLike = {
  description?: string;
  quantity?: number;
  price?: number;
  total: number;
};

export type InvoiceLike = {
  number: string;
  documentKind?: 'invoice' | 'cancellation' | 'credit_note';
  relatedInvoiceNumber?: string;
  relatedInvoiceDate?: string;
  date?: string;
  dueDate?: string;
  servicePeriod?: string;
  client: string;
  clientNumber?: string;
  clientAddress?: string;
  clientEmail?: string;
  taxMode?:
    | 'standard_vat'
    | 'small_business_19_ustg'
    | 'reverse_charge_13b'
    | 'intra_eu_supply_6a'
    | 'intra_eu_service_reverse_charge'
    | 'export_third_country'
    | 'vat_exempt_4_ustg'
    | 'non_taxable_outside_scope';
  taxMeta?: {
    legalReference?: string;
    exemptionReasonOverride?: string;
    buyerVatId?: string;
    sellerVatId?: string;
  };
  taxSnapshot?: {
    vatRateApplied: number;
    vatAmount: number;
    netAmount: number;
    grossAmount: number;
    einvoiceCategoryCode: 'S' | 'E' | 'AE' | 'O';
    label?: string;
  };
  items: InvoiceItemLike[];
};

export type AppSettingsLike = {
  legal: {
    smallBusinessRule?: boolean;
    defaultVatRate: number;
  };
  company: {
    name: string;
    owner: string;
    street: string;
    zip: string;
    city: string;
    email: string;
    phone: string;
    website: string;
  };
  finance: {
    bankName: string;
    iban: string;
    bic: string;
    taxId: string;
    vatId: string;
  };
};

export interface VariableDefinition {
  key: string;
  label: string;
  description: string;
}

export const VARIABLE_GROUPS = [
  {
    title: 'Rechnung',
    variables: [
      { key: 'invoice.number', label: 'Nummer', description: 'Rechnungsnummer' },
      { key: 'invoice.date', label: 'Datum', description: 'Rechnungsdatum' },
      { key: 'invoice.dueDate', label: 'Fälligkeit', description: 'Fälligkeitsdatum' },
      { key: 'invoice.servicePeriod', label: 'Leistungszeitraum', description: 'Datum der Leistung' },
      { key: 'invoice.title', label: 'Dokumenttitel', description: 'Rechnung / Stornorechnung / Gutschrift' },
      { key: 'invoice.reference', label: 'Bezug', description: 'Bei Storno/Gutschrift: „zu Rechnung Nr. … vom …“' },
    ]
  },
  {
    title: 'Kunde',
    variables: [
      { key: 'client.company', label: 'Firma', description: 'Firmenname des Kunden' },
      { key: 'client.number', label: 'Kundennummer', description: 'Kundennummer (falls vorh.)' },
      { key: 'client.address', label: 'Adresse', description: 'Volle Anschrift mit Umbruch' },
      { key: 'client.email', label: 'E-Mail', description: 'E-Mail Adresse' },
    ]
  },
  {
    title: 'Meine Firma',
    variables: [
      { key: 'my.name', label: 'Name', description: 'Firmenname' },
      { key: 'my.owner', label: 'Inhaber', description: 'Geschäftsführer/Inhaber' },
      { key: 'my.address_line', label: 'Adresszeile', description: 'Einzeilige Adresse (für Fenster)' },
      { key: 'my.street', label: 'Straße', description: 'Straße und Hausnummer' },
      { key: 'my.zip', label: 'PLZ', description: 'Postleitzahl' },
      { key: 'my.city', label: 'Stadt', description: 'Stadt' },
      { key: 'my.email', label: 'E-Mail', description: 'Firmen E-Mail' },
      { key: 'my.phone', label: 'Telefon', description: 'Telefonnummer' },
      { key: 'my.website', label: 'Webseite', description: 'Webseite URL' },
    ]
  },
  {
    title: 'Finanzen',
    variables: [
      { key: 'my.bank', label: 'Bank Name', description: 'Name der Bank' },
      { key: 'my.iban', label: 'IBAN', description: 'IBAN' },
      { key: 'my.bic', label: 'BIC', description: 'BIC' },
      { key: 'my.taxId', label: 'Steuernummer', description: 'Steuernummer' },
      { key: 'my.vatId', label: 'USt-IdNr', description: 'Umsatzsteuer-ID' },
    ]
  },
  {
    title: 'Summen',
    variables: [
      { key: 'total.net', label: 'Netto', description: 'Nettosumme' },
      { key: 'total.tax', label: 'MwSt Betrag', description: 'Steuerbetrag' },
      { key: 'total.gross', label: 'Brutto', description: 'Gesamtsumme' },
      { key: 'total.taxRate', label: 'Steuersatz', description: 'z.B. 19%' },
    ]
  }
];

const formatDate = (dateString?: string) => {
  if (!dateString) return '';
  return new Date(dateString).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

// Formatiert einen Leistungszeitraum als Monat + Jahr, z.B. "Januar 2026".
// Akzeptiert "YYYY-MM" (aus dem Monats-Picker) oder ein vollständiges Datum.
const formatMonthYear = (value?: string) => {
  if (!value) return '';
  const match = /^(\d{4})-(\d{2})/.exec(value);
  if (!match) return value;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  if (monthIndex < 0 || monthIndex > 11) return value;
  return new Date(year, monthIndex, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
};

const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(amount);
};

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export const documentTitle = (invoice: Pick<InvoiceLike, 'documentKind'>): string =>
  invoice.documentKind === 'cancellation'
    ? 'Stornorechnung'
    : invoice.documentKind === 'credit_note'
      ? 'Gutschrift'
      : 'Rechnung';

export const documentReference = (
  invoice: Pick<InvoiceLike, 'documentKind' | 'relatedInvoiceNumber' | 'relatedInvoiceDate'>,
): string => {
  if (!invoice.documentKind || invoice.documentKind === 'invoice' || !invoice.relatedInvoiceNumber) return '';
  const prefix = invoice.documentKind === 'cancellation' ? 'Storno zu Rechnung' : 'Korrektur zu Rechnung';
  const date = invoice.relatedInvoiceDate ? ` vom ${formatDate(invoice.relatedInvoiceDate)}` : '';
  return `${prefix} Nr. ${invoice.relatedInvoiceNumber}${date}`;
};

// Existing templates say "Rechnung {{invoice.number}}" and have no reference
// line. For cancellation invoices / credit notes the title word is replaced
// and the reference is added below the invoice number line, so the document
// identifies itself correctly without template changes.
export const adaptTextForDocumentKind = (text: string, invoice: InvoiceLike): string => {
  if (!invoice.documentKind || invoice.documentKind === 'invoice') return text;
  let out = text.replace(/^Rechnung(?=\s+\{\{\s*invoice\.number\s*\}\})/gm, documentTitle(invoice));
  if (!out.includes('invoice.reference')) {
    out = out.replace(/^(Rechnungs-?Nr\.?:?\s*\{\{\s*invoice\.number\s*\}\}.*)$/m, '$1\n{{invoice.reference}}');
  }
  return out;
};

export const replacePlaceholders = (rawText: string, invoice: InvoiceLike, settings: AppSettingsLike): string => {
  if (!rawText) return '';
  const text = adaptTextForDocumentKind(rawText, invoice);

  const net = round2(invoice.items.reduce((acc, item) => acc + item.total, 0));
  const taxSnapshot =
    invoice.taxSnapshot ??
    (() => {
      const taxMode = settings.legal.smallBusinessRule
        ? 'small_business_19_ustg'
        : invoice.taxMode ?? 'standard_vat';
      if (taxMode === 'small_business_19_ustg') {
        return {
          vatRateApplied: 0,
          vatAmount: 0,
          netAmount: net,
          grossAmount: net,
          label: 'Keine Umsatzsteuer',
          einvoiceCategoryCode: 'E' as const,
        };
      }
      const zeroVatModes = new Set([
        'reverse_charge_13b',
        'intra_eu_supply_6a',
        'intra_eu_service_reverse_charge',
        'export_third_country',
        'vat_exempt_4_ustg',
        'non_taxable_outside_scope',
      ]);
      const vatRateApplied = zeroVatModes.has(taxMode) ? 0 : Number(settings.legal.defaultVatRate) || 0;
      const vatAmount = round2(net * (vatRateApplied / 100));
      return {
        vatRateApplied,
        vatAmount,
        netAmount: net,
        grossAmount: round2(net + vatAmount),
        label: zeroVatModes.has(taxMode) ? 'Keine Umsatzsteuer' : `MwSt. ${vatRateApplied.toFixed(0)}%`,
        einvoiceCategoryCode: zeroVatModes.has(taxMode) ? 'E' : 'S',
      };
    })();

  const dataMap: Record<string, string> = {
    'invoice.number': invoice.number,
    'invoice.title': documentTitle(invoice),
    'invoice.reference': documentReference(invoice),
    'invoice.date': formatDate(invoice.date),
    'invoice.dueDate': formatDate(invoice.dueDate),
    'invoice.servicePeriod': formatMonthYear(invoice.servicePeriod || invoice.date),
    'client.company': invoice.client,
    'client.number': invoice.clientNumber || '',
    'client.address': invoice.clientAddress || '',
    'client.email': invoice.clientEmail || '',
    'my.name': settings.company.name,
    'my.owner': settings.company.owner,
    'my.address_line': `${settings.company.name} | ${settings.company.street} | ${settings.company.zip} ${settings.company.city}`,
    'my.street': settings.company.street,
    'my.zip': settings.company.zip,
    'my.city': settings.company.city,
    'my.email': settings.company.email,
    'my.phone': settings.company.phone,
    'my.website': settings.company.website,
    'my.bank': settings.finance.bankName,
    'my.iban': settings.finance.iban,
    'my.bic': settings.finance.bic,
    'my.taxId': settings.finance.taxId,
    'my.vatId': settings.finance.vatId,
    'total.net': formatCurrency(taxSnapshot.netAmount),
    'total.tax': formatCurrency(taxSnapshot.vatAmount),
    'total.gross': formatCurrency(taxSnapshot.grossAmount),
    'total.taxRate': `${taxSnapshot.vatRateApplied}%`,
  };

  return text.replace(/\{\{([^}]+)\}\}/g, (match, key) => {
    const val = dataMap[key.trim()];
    return val !== undefined ? val : match;
  });
};

export const renderTextWithPlaceholders = (text: string) => {
  if (!text) return null;

  const parts = text.split(/(\{\{[^}]+\}\})/g);

  return (
    <span>
      {parts.map((part, i) => {
        const match = part.match(/\{\{([^}]+)\}\}/);
        if (match) {
          const key = match[1].trim();
          let label = key;
          for (const group of VARIABLE_GROUPS) {
            const found = group.variables.find(v => v.key === key);
            if (found) {
              label = found.label;
              break;
            }
          }

          return (
            <span key={i} className="inline-flex items-center mx-0.5 align-baseline bg-indigo-50 border border-indigo-100 text-indigo-700 px-1.5 py-0 rounded text-[0.9em] font-medium select-none whitespace-nowrap" contentEditable={false}>
              {label}
            </span>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </span>
  );
};
