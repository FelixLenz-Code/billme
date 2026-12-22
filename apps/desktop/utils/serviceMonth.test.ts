import { describe, expect, it } from 'vitest';
import { effectiveServiceMonth, replacePlaceholders, toServiceMonth } from './placeholders';
import { MOCK_INVOICES, MOCK_SETTINGS } from '../data/mockData';

describe('toServiceMonth', () => {
  it('reads all stored formats', () => {
    expect(toServiceMonth('2026-01')).toBe('2026-01');
    expect(toServiceMonth('2026-01-15')).toBe('2026-01');
    expect(toServiceMonth('2026-01-15T10:00:00.000Z')).toBe('2026-01');
    expect(toServiceMonth('10.2023')).toBe('2023-10');
    expect(toServiceMonth('8/2023')).toBe('2023-08');
    expect(toServiceMonth('15.03.2024')).toBe('2024-03');
  });

  it('rejects anything else', () => {
    expect(toServiceMonth('')).toBe('');
    expect(toServiceMonth(undefined)).toBe('');
    expect(toServiceMonth('Q1 2026')).toBe('');
    expect(toServiceMonth('2026-13')).toBe('');
  });
});

describe('effectiveServiceMonth', () => {
  it('falls back to the month of the invoice date, like the document', () => {
    expect(effectiveServiceMonth({ servicePeriod: '', date: '2026-12-22' })).toBe('2026-12');
    expect(effectiveServiceMonth({ servicePeriod: '2026-11', date: '2026-12-22' })).toBe('2026-11');
  });

  it('matches what the document prints', () => {
    const invoice = { ...MOCK_INVOICES[0]!, servicePeriod: '', date: '2026-12-22' };
    expect(replacePlaceholders('{{invoice.servicePeriod}}', invoice, MOCK_SETTINGS)).toBe('Dezember 2026');
    const old = { ...invoice, servicePeriod: '10.2023' };
    expect(replacePlaceholders('{{invoice.servicePeriod}}', old, MOCK_SETTINGS)).toBe('Oktober 2023');
  });
});
