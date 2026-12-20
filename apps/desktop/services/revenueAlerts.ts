// Personal revenue thresholds: revenue of the current calendar year from
// issued invoices (by invoice date), excluding drafts and cancelled ones.
import type { Invoice } from '../types';

export const DEFAULT_REVENUE_THRESHOLDS = [5000, 6000, 12000, 24000];

// Defaults up to v0.7.0, before the 6000 EUR threshold was added.
const PREVIOUS_DEFAULT_THRESHOLDS = [5000, 12000, 24000];

// Stored settings that still hold the old defaults get the current ones;
// thresholds changed by the user stay as they are.
export const upgradeDefaultThresholds = (thresholds: number[]): number[] =>
  thresholds.length === PREVIOUS_DEFAULT_THRESHOLDS.length &&
  thresholds.every((t, i) => t === PREVIOUS_DEFAULT_THRESHOLDS[i])
    ? [...DEFAULT_REVENUE_THRESHOLDS]
    : thresholds;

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

export interface MonthlyLimitState {
  limit: number;
  reached: boolean;
  remaining: number;
  exceededBy: number;
}

// Monthly revenue against a single limit; null when the limit is switched off (0).
export const getMonthlyLimitState = (revenue: number, limit: number): MonthlyLimitState | null => {
  if (!(limit > 0)) return null;
  const diff = Math.round((limit - revenue) * 100) / 100;
  return { limit, reached: diff <= 0, remaining: Math.max(0, diff), exceededBy: Math.max(0, -diff) };
};
