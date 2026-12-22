import React, { useEffect, useState } from 'react';
import { ipc } from '../ipc/client';

type ZoomState = Awaited<ReturnType<typeof ipc.window.getZoom>>;

const FIXED_STEPS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5];

const percent = (factor: number) => `${Math.round(factor * 100)} %`;

// Settings card: UI zoom. Applied at once and stored per computer (not with the
// other settings), because the right value depends on the screen.
export const DisplayZoomCard: React.FC = () => {
  const [state, setState] = useState<ZoomState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!window.billmeApi) return; // web / demo: the browser zooms itself
    let cancelled = false;
    const load = () =>
      ipc.window
        .getZoom()
        .then((s) => {
          if (!cancelled) setState(s);
        })
        .catch(() => undefined);
    void load();
    // The automatic value changes when the window moves to another screen.
    window.addEventListener('resize', load);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', load);
    };
  }, []);

  if (!state) return null;

  const choose = async (value: string) => {
    setError(null);
    try {
      setState(await ipc.window.setZoom({ preference: value === 'auto' ? 'auto' : Number(value) }));
    } catch (e) {
      setError(`Zoom konnte nicht gespeichert werden: ${String(e)}`);
    }
  };

  const selected = state.preference === 'auto' ? 'auto' : String(state.preference);
  const steps = FIXED_STEPS.includes(state.preference as number) || state.preference === 'auto'
    ? FIXED_STEPS
    : [...FIXED_STEPS, state.preference as number].sort((a, b) => a - b);

  return (
    <div className="bg-gray-50 rounded-3xl p-6 border border-gray-100 space-y-4">
      <div>
        <h4 className="text-lg font-bold text-gray-900">Darstellung</h4>
        <p className="text-sm text-gray-500">
          Größe der Oberfläche. <strong>Automatisch</strong> passt Billme an die Bildschirmskalierung von Windows
          bzw. Linux an, damit bei 125&nbsp;%, 150&nbsp;% oder 200&nbsp;% alles ins Fenster passt. Gilt nur für
          diesen Computer und wird sofort übernommen.
        </p>
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <label htmlFor="display-zoom" className="text-sm font-bold text-gray-700 shrink-0">
          Zoom
        </label>
        <select
          id="display-zoom"
          value={selected}
          onChange={(e) => void choose(e.target.value)}
          className="bg-white border border-gray-200 rounded-xl px-4 py-3 font-medium focus:ring-2 focus:ring-accent outline-none sm:w-72"
        >
          <option value="auto">Automatisch ({percent(state.autoFactor)})</option>
          {steps.map((step) => (
            <option key={step} value={String(step)}>
              {percent(step)}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="text-sm text-error">{error}</p>}
    </div>
  );
};
