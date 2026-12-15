import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArchiveRestore, FolderInput, FolderOpen, RefreshCw } from 'lucide-react';
import { Button } from '@billme/ui';
import { ipc } from '../ipc/client';
import type { StorageStatus } from '../hooks/useStorage';
import { DatabaseSummary, formatBytes, formatDateTime } from './DatabaseSummary';

type Inspection = Awaited<ReturnType<typeof ipc.storage.inspect>>;

type Phase =
  | { kind: 'idle' }
  | { kind: 'inspecting' }
  | { kind: 'candidate'; inspection: Inspection }
  | { kind: 'working'; inspection: Inspection; mode: 'move' | 'useExisting' }
  | { kind: 'restarting'; mode: 'move' | 'useExisting' };

interface StorageLocationChooserProps {
  status: StorageStatus;
  // Rendered next to "Ordner ändern…" while no new folder is picked
  // (the wizard uses it for "Diesen Ordner verwenden").
  idleActions?: React.ReactNode;
  // When set, backups found in a picked folder can be restored into it.
  onRestoreBackup?: (backupPath: string, targetDir: string) => void;
}

const PathBox: React.FC<{ label: string; path: string; tone?: 'default' | 'accent' }> = ({ label, path, tone = 'default' }) => (
  <div
    className={`rounded-2xl border px-4 py-3 ${
      tone === 'accent' ? 'border-black/15 bg-white' : 'border-black/6 bg-white/70'
    }`}
  >
    <p className="text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-muted">{label}</p>
    <p className="mt-1 break-all font-mono text-sm text-foreground">{path}</p>
  </div>
);

export const StorageLocationChooser: React.FC<StorageLocationChooserProps> = ({
  status,
  idleActions,
  onRestoreBackup,
}) => {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<Inspection | null>(null);

  // What the current data folder contains (shown under its path).
  useEffect(() => {
    let cancelled = false;
    ipc.storage
      .inspect({ path: status.dataDir })
      .then((res) => {
        if (!cancelled) setCurrent(res);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [status.dataDir]);

  const pickFolder = async () => {
    setError(null);
    try {
      const picked = await ipc.dialog.pickDirectory({ title: 'Speicherort für Billme-Daten wählen' });
      if (!picked.path) return;
      setPhase({ kind: 'inspecting' });
      const inspection = await ipc.storage.inspect({ path: picked.path });
      setPhase({ kind: 'candidate', inspection });
    } catch (e) {
      setPhase({ kind: 'idle' });
      setError(String(e));
    }
  };

  const relocate = async (inspection: Inspection, mode: 'move' | 'useExisting') => {
    setError(null);
    setPhase({ kind: 'working', inspection, mode });
    try {
      const res = await ipc.storage.relocate({ path: inspection.targetDir, mode });
      if (!res.ok) {
        setPhase({ kind: 'candidate', inspection });
        setError(res.error ?? 'Unbekannter Fehler');
        return;
      }
      if (res.restarting) {
        setPhase({ kind: 'restarting', mode });
      } else {
        setPhase({ kind: 'idle' });
      }
    } catch (e) {
      setPhase({ kind: 'candidate', inspection });
      setError(String(e));
    }
  };

  if (phase.kind === 'restarting') {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-black/10 bg-white p-5">
        <RefreshCw className="mt-0.5 h-5 w-5 shrink-0 animate-spin" />
        <div>
          <p className="font-semibold">Billme startet neu…</p>
          <p className="mt-1 text-sm text-muted">
            {phase.mode === 'move'
              ? 'Die Daten wurden kopiert und geprüft. Nach dem Neustart werden die alten Dateien entfernt.'
              : 'Billme öffnet die Datenbank aus dem gewählten Ordner.'}
          </p>
        </div>
      </div>
    );
  }

  const inspection = phase.kind === 'candidate' || phase.kind === 'working' ? phase.inspection : null;
  const busy = phase.kind === 'inspecting' || phase.kind === 'working';
  const foundDb = inspection?.database;
  // Encrypted databases are opened too; Billme then asks for their password.
  const canOpenFound = Boolean(inspection?.hasDatabase && (foundDb?.isBillme || foundDb?.encrypted));

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <PathBox label="Aktueller Datenordner" path={status.dataDir} />
        {current?.database && !inspection && (
          <DatabaseSummary summary={current.database} title="Aktuelle Datenbank" />
        )}
      </div>

      {inspection && (
        <div className="space-y-3 rounded-2xl border border-black/10 bg-[#f4f4ef] p-4">
          <PathBox label="Gewählter Ordner" path={inspection.targetDir} tone="accent" />

          {inspection.error ? (
            <p className="flex items-start gap-2 text-sm text-error">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {inspection.error}
            </p>
          ) : inspection.isCurrent ? (
            <p className="text-sm text-muted">Das ist bereits der aktuelle Datenordner.</p>
          ) : inspection.hasDatabase ? (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-foreground">In diesem Ordner liegt bereits eine Datenbank:</p>
              {foundDb && <DatabaseSummary summary={foundDb} title="Gefundene Datenbank" />}
              {canOpenFound ? (
                <>
                  <p className="text-sm text-muted">
                    Billme kann diese Datenbank öffnen. Die Daten im aktuellen Ordner bleiben dann unverändert dort
                    liegen.
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button onClick={() => void relocate(inspection, 'useExisting')} disabled={busy}>
                      {phase.kind === 'working' ? 'Wechsle…' : 'Diese Datenbank öffnen'}
                    </Button>
                    <Button variant="secondary" onClick={() => setPhase({ kind: 'idle' })} disabled={busy}>
                      Abbrechen
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted">
                  Diese Datei kann Billme nicht öffnen. Bitte einen anderen Ordner wählen.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="flex items-start gap-2 text-sm text-foreground">
                <FolderInput className="mt-0.5 h-4 w-4 shrink-0" />
                Hier liegt noch keine Billme-Datenbank. Billme kopiert Datenbank, Backups, Exporte und Logs in
                diesen Ordner, prüft die Kopie und startet neu. Erst danach werden die alten Dateien gelöscht.
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button onClick={() => void relocate(inspection, 'move')} disabled={busy}>
                  {phase.kind === 'working' ? 'Kopiere und prüfe…' : 'Daten hierher verschieben'}
                </Button>
                <Button variant="secondary" onClick={() => setPhase({ kind: 'idle' })} disabled={busy}>
                  Abbrechen
                </Button>
              </div>

              {inspection.backups.length > 0 && (
                <div className="space-y-2 border-t border-black/8 pt-3">
                  <p className="text-sm font-semibold text-foreground">
                    In diesem Ordner {inspection.backups.length === 1 ? 'liegt ein Backup' : `liegen ${inspection.backups.length} Backups`}:
                  </p>
                  <ul className="space-y-1.5">
                    {inspection.backups.slice(0, 5).map((b) => (
                      <li
                        key={b.path}
                        className="flex flex-col gap-2 rounded-xl bg-white px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-mono text-xs text-foreground" title={b.path}>
                            {b.name}
                          </p>
                          <p className="text-xs text-muted">
                            {formatDateTime(b.modifiedAt)} · {formatBytes(b.sizeBytes)}
                          </p>
                        </div>
                        {onRestoreBackup && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busy}
                            onClick={() => onRestoreBackup(b.path, inspection.targetDir)}
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <ArchiveRestore className="h-3.5 w-3.5" />
                              Hier wiederherstellen…
                            </span>
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {error && (
        <p className="flex items-start gap-2 rounded-2xl bg-error-bg p-3 text-sm text-error">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {!inspection && idleActions}
        <Button variant="secondary" onClick={() => void pickFolder()} disabled={busy}>
          <span className="inline-flex items-center gap-2">
            <FolderOpen className="h-4 w-4" />
            {phase.kind === 'inspecting' ? 'Prüfe Ordner…' : inspection ? 'Anderen Ordner wählen…' : 'Ordner ändern…'}
          </span>
        </Button>
      </div>
    </div>
  );
};
