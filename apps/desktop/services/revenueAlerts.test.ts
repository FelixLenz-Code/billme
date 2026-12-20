import { describe, expect, it } from 'vitest';
import { getMonthlyLimitState, getRevenueAlertState, yearRevenue } from './revenueAlerts';

const inv = (date: string, amount: number, status: any = 'open', documentKind?: any) => ({ date, amount, status, documentKind });

describe('yearRevenue', () => {
  it('counts issued invoices of the year, not drafts, cancelled or cancellations', () => {
    const invoices = [
      inv('2026-01-10', 1000),
      inv('2026-02-10', 2000, 'paid'),
      inv('2026-03-10', 500, 'overdue'),
      inv('2026-04-10', 9999, 'draft'),
      inv('2026-05-10', 700, 'cancelled'),
      inv('2026-06-10', -700, 'cancelled', 'cancellation'),
      inv('2026-07-10', -200, 'open', 'credit_note'),
      inv('2025-12-31', 4000, 'paid'),
    ];
    expect(yearRevenue(invoices, 2026)).toBe(3300);
  });
});

describe('getRevenueAlertState', () => {
  it('reports reached, next and unacknowledged thresholds', () => {
    const s = getRevenueAlertState({ revenue: 13000, year: 2026, thresholds: [5000, 12000, 24000], acknowledged: { '2026': 5000 } });
    expect(s.reached).toEqual([5000, 12000]);
    expect(s.next).toBe(24000);
    expect(s.remainingToNext).toBe(11000);
    expect(s.unacknowledged).toBe(12000);
  });

  it('ignores empty slots and needs no acknowledgement below the first threshold', () => {
    const s = getRevenueAlertState({ revenue: 100, year: 2026, thresholds: [0, 12000, 5000] });
    expect(s.thresholds).toEqual([5000, 12000]);
    expect(s.highestReached).toBeNull();
    expect(s.unacknowledged).toBeNull();
  });

  it('acknowledgement is per year', () => {
    const s = getRevenueAlertState({ revenue: 6000, year: 2027, acknowledged: { '2026': 24000 } });
    expect(s.unacknowledged).toBe(6000);
  });
});

describe('getMonthlyLimitState', () => {
  it('reports the remaining amount below the limit', () => {
    expect(getMonthlyLimitState(499.9, 500)).toEqual({ limit: 500, reached: false, remaining: 0.1, exceededBy: 0 });
  });

  it('is reached exactly at the limit and reports the excess above it', () => {
    expect(getMonthlyLimitState(500, 500)).toMatchObject({ reached: true, exceededBy: 0 });
    expect(getMonthlyLimitState(620.5, 500)).toMatchObject({ reached: true, remaining: 0, exceededBy: 120.5 });
  });

  it('is off for 0', () => {
    expect(getMonthlyLimitState(1000, 0)).toBeNull();
  });
});
