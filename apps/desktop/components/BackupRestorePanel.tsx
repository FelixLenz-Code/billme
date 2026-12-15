import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArchiveRestore, FileUp, FolderOpen, RefreshCw } from 'lucide-react';
import { Button } from '@billme/ui';
import { ipc } from '../ipc/client';
import type { StorageStatus } from '../hooks/useStorage';
import { DatabaseSummary, type DatabaseSummaryData } from './DatabaseSummary';

type Inspection = Awaited<ReturnType<typeof ipc.storage.inspect>>;

export interface RestoreRequest {
  backupPath: string;
  // Folder to restore into; undefined = current data folder.
  targetDir?: string;
  // Changes on every request so the same backup can be picked again.
  nonce: number;
}

interface BackupRestorePanelProps {
  status: StorageStatus;
  // Pre-selection from the folder chooser ("Hier wiederherstellen…").
  request?: RestoreRequest | null;
}

// Setup wizard: restore a .sqlite backup as the Billme database, either into
// the current data folder (current DB is kept as safety copy) or into another,
// empty folder (current data stays untouched).
export const BackupRestorePanel: React.FC<BackupRestorePanelProps> = ({ status, request }) => {
  const [backupPath, setBackupPath] = useState<string | null>(null);
  const [backup, setBackup] = useState<DatabaseSummaryData | null>(null);
  // null = current data folder
  const [target, setTarget] = useState<Inspection | null>(null);
  const [currentDb, setCurrentDb] = useState<DatabaseSummaryData | null>(null);
  const [busy, setBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Password of a backup encrypted with another (e.g. earlier) password.
  const [backupPassword, setBackupPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);

  useEffect(() => {
    let cancelled = false;
    ipc.storage
      .inspect({ path: status.dataDir })
      .then((res) => {
        if (!cancelled) setCurrentDb(res.database ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [status.dataDir]);

  const loadBackup = async (file: string, password?: string) => {
    setError(null);
    setBusy(true);
    try {
      setBackupPath(file);
      const summary = await ipc.storage.inspectBackup({ path: file, ...(password ? { password } : {}) });
      setBackup(summary);
      setNeedsPassword(summary.encrypted);
      if (password && summary.encrypted) setError('Das Passwort passt nicht zu diesem Backup.');
    } catch (e) {
      setBackup(null);
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const chooseTarget = async (dir: string) => {
    setError(null);
    const inspection = await ipc.storage.inspect({ path: dir });
    if (inspection.isCurrent) {
      setTarget(null);
      return;
    }
    if (inspection.error) {
      setError(inspection.error);
      return;
    }
    if (inspection.hasDatabase) {
      setError(
        'Im gewählten Ordner liegt bereits eine Billme-Datenbank. Zum Wiederherstellen bitte einen leeren Ordner wählen – oder die Datenbank oben unter „Ordner ändern…“ öffnen.',
      );
      return;
    }
    setTarget(inspection);
  };

  // Pre-selection from the folder chooser.
  useEffect(() => {
    if (!request) return;
    void (async () => {
      await loadBackup(request.backupPath);
      if (request.targetDir) await chooseTarget(request.targetDir);
      else setTarget(null);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.nonce]);

  const pickBackup = async () => {
    const picked = await ipc.dialog.pickFile({ title: 'Billme-Backup auswählen (.sqlite)' });
    if (picked.path) await loadBackup(picked.path);
  };

  const pickTarget = async () => {
    const picked = await ipc.dialog.pickDirectory({ title: 'Ordner für die wiederhergestellten Daten wählen' });
    if (picked.path) await chooseTarget(picked.path);
  };

  const restore = async () => {
    if (!backupPath) return;
    setError(null);
    setBusy(true);
    try {
      const res = await ipc.storage.restoreBackup({
        backupPath,
        ...(target ? { targetPath: target.targetDir } : {}),
        ...(backupPassword ? { backupPassword } : {}),
      });
      if (!res.ok) {
        if (res.needsPassword) setNeedsPassword(true);
        setError(res.error ?? 'Wiederherstellung fehlgeschlagen');
        return;
      }
      if (res.restarting) setRestarting(true);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  if (restarting) {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-black/10 bg-white p-5">
        <RefreshCw className="mt-0.5 h-5 w-5 shrink-0 animate-spin" />
        <div>
          <p className="font-semibold">Backup wiederhergestellt – Billme startet neu…</p>
          {!target && currentDb?.isBillme && (
            <p className="mt-1 text-sm text-muted">
              Die bisherige Datenbank liegt als Sicherheitskopie im Unterordner <code>backups</code>.
            </p>
          )}
        </div>
      </div>
    );
  }

  const replacesData =
    !target && Boolean(currentDb?.isBillme && (currentDb.clients > 0 || currentDb.invoices > 0 || currentDb.offers > 0));

  return (
    <div className="space-y-4">
      {!backupPath ? (
        <Button variant="secondary" onClick={() => void pickBackup()} disabled={busy}>
          <span className="inline-flex items-center gap-2">
            <FileUp className="h-4 w-4" />
            Backup-Datei wählen…
          </span>
        </Button>
      ) : (
        <div className="space-y-3 rounded-2xl border border-black/10 bg-[#f4f4ef] p-4">
          <div className="rounded-2xl border border-black/6 bg-white/70 px-4 py-3">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-muted">Backup</p>
            <p className="mt-1 break-all font-mono text-sm text-foreground">{backupPath}</p>
          </div>
          {backup && <DatabaseSummary summary={backup} title="Inhalt des Backups" />}

          {needsPassword && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="password"
                value={backupPassword}
                onChange={(e) => setBackupPassword(e.target.value)}
                placeholder="Passwort dieses Backups"
                className="flex-1 rounded-xl border border-gray-200 bg-white p-3 text-sm outline-none focus:ring-2 focus:ring-accent"
              />
              <Button
                variant="secondary"
                disabled={!backupPassword || busy}
                onClick={() => backupPath && void loadBackup(backupPath, backupPassword)}
              >
                Entsperren
              </Button>
            </div>
          )}

          {backup?.isBillme && (
            <>
              <div className="rounded-2xl border border-black/6 bg-white/70 px-4 py-3">
                <p className="text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-muted">Wiederherstellen in</p>
                <p className="mt-1 break-all font-mono text-sm text-foreground">
                  {target ? target.targetDir : status.dataDir}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {target
                    ? 'Neuer Datenordner. Die Daten im bisherigen Ordner bleiben unverändert liegen.'
                    : 'Aktueller Datenordner.'}
                </p>
              </div>

              {replacesData && currentDb && (
                <p className="flex items-start gap-2 rounded-2xl bg-warning-bg p-3 text-sm text-foreground">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  Die aktuelle Datenbank ({currentDb.clients} Kunden, {currentDb.invoices} Rechnungen,{' '}
                  {currentDb.offers} Angebote) wird durch das Backup ersetzt. Sie bleibt als Sicherheitskopie im
                  Unterordner „backups“ erhalten.
                </p>
              )}

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <Button onClick={() => void restore()} disabled={busy}>
                  <span className="inline-flex items-center gap-2">
                    <ArchiveRestore className="h-4 w-4" />
                    {busy ? 'Stelle wieder her…' : 'Wiederherstellen & neu starten'}
                  </span>
                </Button>
                <Button variant="secondary" onClick={() => void pickTarget()} disabled={busy}>
                  <span className="inline-flex items-center gap-2">
                    <FolderOpen className="h-4 w-4" />
                    {target ? 'Anderen Zielordner…' : 'In anderen Ordner…'}
                  </span>
                </Button>
                {target && (
                  <Button variant="ghost" onClick={() => setTarget(null)} disabled={busy}>
                    In aktuellen Ordner
                  </Button>
                )}
              </div>
            </>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={() => void pickBackup()} disabled={busy}>
              Andere Backup-Datei…
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setBackupPath(null);
                setBackup(null);
                setTarget(null);
                setError(null);
                setBackupPassword('');
                setNeedsPassword(false);
              }}
              disabled={busy}
            >
              Abbrechen
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p className="flex items-start gap-2 rounded-2xl bg-error-bg p-3 text-sm text-error">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
};
