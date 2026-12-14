import type Database from 'better-sqlite3';
import type { Invoice } from '../types';
import {
  cancelInvoice as cancelSharedInvoice,
  createInvoiceFromOffer as createSharedInvoiceFromOffer,
  deleteInvoice as deleteSharedInvoice,
  getInvoice as getSharedInvoice,
  listInvoices as listSharedInvoices,
  upsertInvoice as upsertSharedInvoice,
} from '@billme/desktop-data/invoicesRepo';
import { finalizeNumber, releaseNumber, reserveNumber } from './numberingRepo';
import { getSettings } from './settingsRepo';
import { assertCorrectable, buildCorrectionDocument } from '@billme/server-core/services';
import { randomUUID } from 'crypto';

const PRODUCT = 'lite' as const;

export const listInvoices = (db: Database.Database): Invoice[] => {
  return listSharedInvoices(db, PRODUCT) as Invoice[];
};

export const getInvoice = (db: Database.Database, id: string): Invoice | null => {
  return getSharedInvoice(db, PRODUCT, id) as Invoice | null;
};

export const upsertInvoice = (
  db: Database.Database,
  invoice: Invoice,
  reason: string,
): Invoice => {
  return upsertSharedInvoice(db, PRODUCT, invoice, reason) as Invoice;
};

export const deleteInvoice = (db: Database.Database, id: string, reason: string) => {
  return deleteSharedInvoice(db, PRODUCT, id, reason);
};

export const createInvoiceFromOffer = (
  db: Database.Database,
  offerId: string,
  newInvoiceId: string,
): Invoice => {
  const tx = db.transaction(() => {
    const numberReservation = reserveNumber(db, 'invoice');
    try {
      const paymentTerms = getSettings(db)?.legal?.paymentTermsDays || 14;
      const invoiceDate = new Date().toISOString().split('T')[0] ?? '';
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + paymentTerms);
      const dueDateStr = dueDate.toISOString().split('T')[0] ?? '';

      const invoice = createSharedInvoiceFromOffer(db, PRODUCT, {
        offerId,
        invoiceId: newInvoiceId,
        invoiceNumber: numberReservation.number,
        invoiceDate,
        dueDate: dueDateStr,
      }) as Invoice;

      finalizeNumber(db, numberReservation.reservationId, newInvoiceId);
      return invoice;
    } catch (error) {
      releaseNumber(db, numberReservation.reservationId);
      throw error;
    }
  });

  return tx();
};

// Creates a Stornorechnung for an issued invoice: own number from the invoice
// sequence, negated positions, reference to the original; the original is
// set to "cancelled". `normalize` recalculates tax snapshot and amount.
export const cancelInvoice = (
  db: Database.Database,
  invoiceId: string,
  reason: string,
  normalize: (doc: Invoice) => Invoice,
): { cancellation: Invoice; original: Invoice } => {
  const tx = db.transaction(() => {
    const original = getInvoice(db, invoiceId);
    if (!original) throw new Error('Rechnung nicht gefunden.');
    assertCorrectable(original, 'cancellation');

    const reservation = reserveNumber(db, 'invoice');
    try {
      const cancellationId = randomUUID();
      const draft = buildCorrectionDocument(original, {
        kind: 'cancellation',
        id: cancellationId,
        number: reservation.number,
        date: new Date().toISOString().split('T')[0] ?? '',
      });
      const result = cancelSharedInvoice(db, PRODUCT, normalize(draft), reason) as {
        cancellation: Invoice;
        original: Invoice;
      };
      finalizeNumber(db, reservation.reservationId, cancellationId);
      return result;
    } catch (error) {
      releaseNumber(db, reservation.reservationId);
      throw error;
    }
  });
  return tx();
};
