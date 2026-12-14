// Cancellation invoices (Stornorechnung) and credit notes (Gutschrift /
// Rechnungskorrektur). Issued invoices are never changed or deleted (GoBD);
// they are corrected by a new document with its own number that refers to
// the original and carries negated amounts.

export type CorrectionKind = 'cancellation' | 'credit_note';

type CorrectionSource = {
  id: string;
  number: string;
  date: string;
  status: string;
  amount: number;
  documentKind?: 'invoice' | 'cancellation' | 'credit_note';
  items: Array<{ quantity: number; price: number; total: number }>;
};

// Throws (German message for the UI) unless `original` may be corrected.
export const assertCorrectable = (original: CorrectionSource, kind: CorrectionKind): void => {
  if ((original.documentKind ?? 'invoice') !== 'invoice') {
    throw new Error('Nur normale Rechnungen können storniert oder korrigiert werden.');
  }
  if (original.status === 'draft') {
    throw new Error('Entwürfe sind noch nicht ausgestellt – sie werden gelöscht, nicht storniert.');
  }
  if (original.status === 'cancelled') {
    throw new Error('Diese Rechnung ist bereits storniert.');
  }
  if (kind === 'cancellation' && !(original.items.length > 0 || original.amount !== 0)) {
    throw new Error('Die Rechnung hat keine Positionen.');
  }
};

const negate = (value: number): number => (value === 0 ? 0 : -Math.abs(value));

// Builds the correction document from the original. Tax snapshot and amount
// must be recalculated by the caller from the (negated) items.
export const buildCorrectionDocument = <T extends CorrectionSource>(
  original: T,
  options: { kind: CorrectionKind; id: string; number: string; date: string; numberReservationId?: string },
): T => {
  const copy: Record<string, unknown> = { ...original };
  // Portal/sharing state and history belong to the original only.
  for (const key of Object.keys(copy)) {
    if (/^(share|accepted)/.test(key)) delete copy[key];
  }
  delete copy.taxSnapshot;
  return {
    ...(copy as T),
    id: options.id,
    number: options.number,
    numberReservationId: options.numberReservationId,
    date: options.date,
    dueDate: options.date,
    documentKind: options.kind,
    relatedInvoiceId: original.id,
    relatedInvoiceNumber: original.number,
    relatedInvoiceDate: original.date,
    // A cancellation only voids the original; a credit note is a new draft
    // the user edits (e.g. keeps just the refunded positions).
    status: options.kind === 'cancellation' ? 'cancelled' : 'draft',
    dunningLevel: 0,
    payments: [],
    history: [],
    items: original.items.map((item) => ({
      ...item,
      quantity: negate(item.quantity),
      total: negate(item.total),
    })),
    amount: negate(original.amount),
  };
};
