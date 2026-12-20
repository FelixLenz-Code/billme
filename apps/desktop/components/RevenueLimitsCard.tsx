import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, Gauge } from 'lucide-react';
import { useInvoicesQuery } from '../hooks/useInvoices';
import { useSetSettingsMutation, useSettingsQuery } from '../hooks/useSettings';
import { DEFAULT_REVENUE_THRESHOLDS, getRevenueAlertState, yearRevenue } from '../services/revenueAlerts';

const eur = (value: number) =>
  new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(value);

// Revenue of the current calendar year (issued invoices) against the
// personal thresholds from Settings → Rechtliches. A newly crossed threshold
// is highlighted until acknowledged.
export const RevenueLimitsCard: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { data: invoices = [] } = useInvoicesQuery();
  const { data: settings } = useSettingsQuery();
  const setSettings = useSetSettingsMutation();
  const year = new Date().getFullYear();

  const config = settings?.revenueAlerts ?? { enabled: true, thresholds: DEFAULT_REVENUE_THRESHOLDS, acknowledged: {} };
  const state = useMemo(
    () =>
      getRevenueAlertState({
        revenue: yearRevenue(invoices, year),
        year,
        thresholds: config.thresholds,
        acknowledged: config.acknowledged,
      }),
    [invoices, year, config.thresholds, config.acknowledged],
  );

  if (!settings || !config.enabled || state.thresholds.length === 0) return null;

  const max = state.thresholds[state.thresholds.length - 1]!;
  const scale = Math.max(max, state.revenue) * 1.05;
  const pct = (value: number) => `${Math.min(100, (value / scale) * 100)}%`;

  // Labels of close thresholds (5000/6000) alternate between two rows so they do not overlap.
  const labelRows = state.thresholds.reduce<number[]>((rows, t, i) => {
    const close = i > 0 && (t - state.thresholds[i - 1]!) / scale < 0.12;
    return [...rows, close && rows[i - 1] === 0 ? 1 : 0];
  }, []);

  const acknowledge = () => {
    if (state.unacknowledged === null) return;
    setSettings.mutate({
      ...settings,
      revenueAlerts: {
        ...config,
        acknowledged: { ...config.acknowledged, [String(year)]: state.unacknowledged },
      },
    });
  };

  const tone =
    state.next === null ? 'bg-error-bg border-error/30' : state.unacknowledged !== null ? 'bg-warning-bg border-warning/30' : 'bg-white border-gray-100';

  return (
    <div className={`rounded-[2rem] border p-6 ${tone}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-gray-500 flex items-center gap-2">
            <Gauge size={14} /> Umsatz {year}
          </p>
          <p className="mt-1 text-3xl font-black text-gray-900">{eur(state.revenue)}</p>
          <p className="mt-1 text-sm text-gray-600">
            {state.next !== null
              ? `Nächste Grenze: ${eur(state.next)} – noch ${eur(state.remainingToNext ?? 0)}`
              : `Alle Grenzen überschritten (höchste: ${eur(max)})`}
          </p>
        </div>
        {state.highestReached === null ? (
          <CheckCircle2 className="text-success shrink-0" size={22} />
        ) : (
          <AlertTriangle className={`shrink-0 ${state.next === null ? 'text-error' : 'text-warning'}`} size={22} />
        )}
      </div>

      <div className="relative mt-5 h-3 rounded-full bg-gray-100">
        <div className="absolute inset-y-0 left-0 rounded-full bg-black" style={{ width: pct(state.revenue) }} />
        {state.thresholds.map((t) => (
          <div
            key={t}
            className={`absolute -top-1 h-5 w-0.5 ${state.revenue >= t ? 'bg-error' : 'bg-gray-400'}`}
            style={{ left: pct(t) }}
            title={eur(t)}
          />
        ))}
      </div>
      {!compact && (
        <div className="relative mt-2 h-8 text-[10px] font-bold text-gray-500">
          {state.thresholds.map((t, i) => (
            <span key={t} className={`absolute -translate-x-1/2 ${labelRows[i] === 1 ? 'top-4' : 'top-0'}`} style={{ left: pct(t) }}>
              {eur(t)}
            </span>
          ))}
        </div>
      )}

      {state.unacknowledged !== null && (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-bold text-gray-900">
            Umsatzgrenze von {eur(state.unacknowledged)} in {year} erreicht.
          </p>
          <button
            onClick={acknowledge}
            disabled={setSettings.isPending}
            className="px-4 py-2 rounded-full bg-black text-white text-xs font-bold hover:bg-gray-800 disabled:opacity-50"
          >
            Verstanden
          </button>
        </div>
      )}
      <p className="mt-3 text-[11px] text-gray-400">
        Gestellte Rechnungen nach Rechnungsdatum, ohne Entwürfe und Stornos.
      </p>
    </div>
  );
};
