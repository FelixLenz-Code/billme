import React, { useEffect, useState } from 'react';
import { ipc } from '../ipc/client';

type UpdateStatus = Awaited<ReturnType<typeof ipc.updater.getStatus>>;

// Settings card: installed version, manual update check, download + install.
// Progress is polled (the titlebar owns the push listener for status events).
export const UpdateSettingsCard: React.FC = () => {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      ipc.updater
        .getStatus()
        .then((s) => {
          if (!cancelled) setStatus(s);
        })
        .catch(() => undefined);
    void load();
    const timer = setInterval(load, 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  // Hidden where there is no desktop app at all (web / demo).
  if (!status || (status.supported === false && !status.currentVersion)) return null;

  const check = async () => {
    setBusy(true);
    try {
      setStatus(await ipc.updater.checkNow());
    } catch (e) {
      setStatus((prev) => ({ ...(prev ?? { status: 'idle' }), status: 'error', error: String(e) }));
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    setBusy(true);
    try {
      await ipc.updater.downloadUpdate();
    } catch {
      // status 'error' arrives via polling
    } finally {
      setBusy(false);
      setStatus(await ipc.updater.getStatus());
    }
  };

  const statusText = (() => {
    switch (status.status) {
      case 'checking':
        return 'Suche nach Updates…';
      case 'available':
        return `Version ${status.version ?? ''} ist verfügbar.`;
      case 'downloading':
        return `Update ${status.version ?? ''} wird heruntergeladen (${status.progress ?? 0} %)…`;
      case 'downloaded':
        return `Update ${status.version ?? ''} ist bereit. Billme startet zur Installation neu.`;
      case 'error':
        return status.error ?? 'Update fehlgeschlagen.';
      default:
        return status.lastChecked
          ? `Billme ist aktuell (geprüft ${new Date(status.lastChecked).toLocaleString('de-DE')}).`
          : null;
    }
  })();

  return (
    <div className="bg-gray-50 rounded-3xl p-6 border border-gray-100 space-y-4">
      <div>
        <h4 className="text-lg font-bold text-gray-900">Updates</h4>
        <p className="text-sm text-gray-500">
          Installierte Version: <strong>{status.currentVersion ?? 'unbekannt'}</strong>. Neue Versionen werden
          von GitHub geladen; Billme prüft beim Start und alle 4 Stunden automatisch.
        </p>
      </div>

      {statusText && (
        <p className={`text-sm ${status.status === 'error' ? 'text-error' : 'text-gray-700'}`}>{statusText}</p>
      )}

      {status.supported === false ? (
        <p className="text-xs text-gray-500">
          Automatische Updates funktionieren nur in der installierten App (AppImage bzw. Windows-Installer), nicht im
          Entwicklungsmodus.
        </p>
      ) : (
        <div className="flex flex-col sm:flex-row gap-3">
          {status.status === 'available' && (
            <button
              onClick={() => void download()}
              disabled={busy}
              className="px-5 py-3 rounded-xl font-bold bg-black text-white hover:bg-gray-800 transition-colors disabled:opacity-50"
            >
              Update herunterladen
            </button>
          )}
          {status.status === 'downloaded' && (
            <button
              onClick={() => void ipc.updater.quitAndInstall()}
              className="px-5 py-3 rounded-xl font-bold bg-black text-white hover:bg-gray-800 transition-colors"
            >
              Neu starten &amp; installieren
            </button>
          )}
          {status.status !== 'downloading' && status.status !== 'downloaded' && (
            <button
              onClick={() => void check()}
              disabled={busy || status.status === 'checking'}
              className="px-5 py-3 rounded-xl font-bold bg-white border border-gray-200 hover:bg-gray-100 transition-colors disabled:opacity-50"
            >
              {busy || status.status === 'checking' ? 'Prüfe…' : 'Nach Updates suchen'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
