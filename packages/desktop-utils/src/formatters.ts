export type AddressFormatInput = {
  street?: string;
  line2?: string;
  zip?: string;
  city?: string;
  country?: string;
  company?: string;
  contactPerson?: string;
};

export const formatAddressLines = (a: AddressFormatInput): string[] => {
  const lines: string[] = [];
  if (a.company) lines.push(a.company);
  if (a.contactPerson) lines.push(a.contactPerson);
  if (a.street) lines.push(a.street);
  if (a.line2) lines.push(a.line2);
  const cityLine = [a.zip, a.city].filter(Boolean).join(' ').trim();
  if (cityLine) lines.push(cityLine);
  if (a.country) lines.push(a.country);
  return lines;
};

export const formatAddressMultiline = (a: AddressFormatInput): string => {
  return formatAddressLines(a).join('\n');
};

export const formatCurrency = (amount: number): string => {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(amount);
};

export const formatDate = (dateString: string): string => {
  return new Date(dateString).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

// Leistungszeitraum als Monatswert "YYYY-MM" (Format des Monats-Pickers).
// Versteht "YYYY-MM", ein ISO-Datum, "MM.YYYY", "MM/YYYY" und "TT.MM.YYYY"
// (ältere Dokumente); sonst ''.
export const toServiceMonth = (value?: string | null): string => {
  const text = (value ?? '').trim();
  let year: string | undefined;
  let month: string | undefined;
  const iso = /^(\d{4})-(\d{1,2})(?:$|-)/.exec(text);
  const german = /^(?:\d{1,2}\.)?(\d{1,2})[./](\d{4})$/.exec(text);
  if (iso) [, year, month] = iso;
  else if (german) [, month, year] = german;
  if (!year || !month) return '';
  const m = Number(month);
  if (m < 1 || m > 12) return '';
  return `${year}-${String(m).padStart(2, '0')}`;
};

// Leistungszeitraum des Dokuments: eigener Wert, sonst Monat des Rechnungsdatums.
export const effectiveServiceMonth = (invoice: { servicePeriod?: string; date?: string }): string =>
  toServiceMonth(invoice.servicePeriod) || toServiceMonth(invoice.date);
