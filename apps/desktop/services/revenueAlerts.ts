// Personal revenue thresholds: revenue of the current calendar year from
// issued invoices (by invoice date), excluding drafts and cancelled ones.
import type { Invoice } from '../types';

export const DEFAULT_REVENUE_THRESHOLDS = [5000, 12000, 24000];

// Statuses that count as "issued". Drafts are not issued yet; cancelled
// invoices are void (their cancellation document is excluded as well).
const COUNTED_STATUSES = new Set(['open', 'overdue', 'paid']);

export const isCountedRevenueInvoice = (invoice: Pick<Invoice, 'status' | 'documentKind'>): boolean =>
  COUNTED_STATUSES.has(invoice.status) && invoice.documentKind !== 'cancellation';

export const yearRevenue = (
  invoices: Array<Pick<Invoice, 'status' | 'date' | 'amount' | 'documentKind'>>,
  year: number,
): number => {
  const prefix = `${year}-`;
  const total = invoices
    .filter((inv) => isCountedRevenueInvoice(inv) && typeof inv.date === 'string' && inv.date.startsWith(prefix))
    .reduce((sum, inv) => sum + (Number.isFinite(inv.amount) ? inv.amount : 0), 0);
  return Math.round(total * 100) / 100;
};

export interface RevenueAlertState {
  year: number;
  revenue: number;
  thresholds: number[];
  reached: number[];
  highestReached: number | null;
  next: number | null;
  remainingToNext: number | null;
  // Highest reached threshold not yet acknowledged for this year.
  unacknowledged: number | null;
}

export const getRevenueAlertState = (params: {
  revenue: number;
  year: number;
  thresholds?: number[];
  acknowledged?: Record<string, number>;
}): RevenueAlertState => {
  const thresholds = [...new Set((params.thresholds ?? DEFAULT_REVENUE_THRESHOLDS).filter((t) => t > 0))].sort(
    (a, b) => a - b,
  );
  const reached = thresholds.filter((t) => params.revenue >= t);
  const highestReached = reached.length ? reached[reached.length - 1]! : null;
  const next = thresholds.find((t) => params.revenue < t) ?? null;
  const ack = params.acknowledged?.[String(params.year)] ?? 0;
  return {
    year: params.year,
    revenue: params.revenue,
    thresholds,
    reached,
    highestReached,
    next,
    remainingToNext: next === null ? null : Math.round((next - params.revenue) * 100) / 100,
    unacknowledged: highestReached !== null && highestReached > ack ? highestReached : null,
  };
};
