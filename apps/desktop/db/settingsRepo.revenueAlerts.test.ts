import { describe, expect, it } from 'vitest';
import { MOCK_SETTINGS } from '../data/mockData';
import { getSettings } from './settingsRepo';

// Uses the real schema: sections missing there are silently dropped on read.
const read = (patch: Record<string, unknown>) => {
  const settings_json = JSON.stringify({ ...structuredClone(MOCK_SETTINGS), ...patch });
  return getSettings({ prepare: () => ({ get: () => ({ settings_json }) }) } as any);
};

describe('revenue limits in stored settings', () => {
  it('keeps custom thresholds and acknowledgements', () => {
    const revenueAlerts = { enabled: false, thresholds: [1000, 2000], acknowledged: { '2026': 1000 } };
    expect(read({ revenueAlerts })?.revenueAlerts).toEqual(revenueAlerts);
  });

  it('adds the 6000 threshold to the old defaults and keeps acknowledgements', () => {
    const result = read({ revenueAlerts: { enabled: true, thresholds: [5000, 12000, 24000], acknowledged: { '2026': 5000 } } });
    expect(result?.revenueAlerts).toEqual({
      enabled: true,
      thresholds: [5000, 6000, 12000, 24000],
      acknowledged: { '2026': 5000 },
    });
  });

  it('fills in limits for settings stored without them', () => {
    const { monthlyRevenueLimit: _limit, ...dashboard } = MOCK_SETTINGS.dashboard;
    const result = read({ revenueAlerts: undefined, dashboard });
    expect(result?.revenueAlerts?.thresholds).toEqual([5000, 6000, 12000, 24000]);
    expect(result?.dashboard.monthlyRevenueLimit).toBe(500);
  });
});
