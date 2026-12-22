import React, { useEffect, useState } from 'react';
import { ipc } from '../ipc/client';
import { ToggleCard } from './ToggleCard';

type ZoomState = Awaited<ReturnType<typeof ipc.window.getZoom>>;

// Same steps as Ctrl + / Ctrl − (electron/displayZoom.ts).
const FIXED_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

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

  const togglePinch = async (enabled: boolean) => {
    setError(null);
    try {
      setState(await ipc.window.setPinchZoom({ enabled }));
    } catch (e) {
      setError(`Einstellung konnte nicht gespeichert werden: ${String(e)}`);
    }
  };

  const toggleShortcuts = async (enabled: boolean) => {
    setError(null);
    try {
      setState(await ipc.window.setZoomShortcuts({ enabled }));
    } catch (e) {
      setError(`Einstellung konnte nicht gespeichert werden: ${String(e)}`);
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
      <ToggleCard
        checked={state.pinch}
        onChange={(enabled) => void togglePinch(enabled)}
        title="Mit zwei Fingern heranzoomen (Touchpad)"
        description="Wie bei einem Bild: Finger auseinanderziehen vergrößert die Stelle darunter, mit zwei Fingern verschieben, zusammenziehen zoomt wieder heraus. Das Layout bleibt dabei unverändert. Im Vorlagen-Editor und in der Dokumentvorschau zoomt die Geste nur die Seite."
      />
      <ToggleCard
        checked={state.shortcuts}
        onChange={(enabled) => void toggleShortcuts(enabled)}
        title="Mit Tastatur und Mausrad zoomen"
        description={
          <>
            <kbd>Strg</kbd>&nbsp;+ / <kbd>Strg</kbd>&nbsp;− vergrößern bzw. verkleinern, <kbd>Strg</kbd>&nbsp;0 stellt
            wieder auf Automatisch; ebenso <kbd>Strg</kbd>&nbsp;+&nbsp;Mausrad. Ändert die Größe der ganzen
            Oberfläche; im Vorlagen-Editor und in der Dokumentvorschau zoomt das Mausrad nur die Seite.
          </>
        }
      />
      {error && <p className="text-sm text-error">{error}</p>}
    </div>
  );
};
