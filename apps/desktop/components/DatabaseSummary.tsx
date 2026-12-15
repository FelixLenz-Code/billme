import React from 'react';
import { AlertTriangle, Database, Lock } from 'lucide-react';
import type { ipc } from '../ipc/client';

export type DatabaseSummaryData = Awaited<ReturnType<typeof ipc.storage.inspectBackup>>;

export const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const formatDateTime = (iso: string | null | undefined): string =>
  iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '–';

const Stat: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div>
    <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-muted">{label}</p>
    <p className="mt-0.5 text-sm font-semibold text-foreground">{value}</p>
  </div>
);

// Compact description of what a Billme database (live DB or backup) contains.
export const DatabaseSummary: React.FC<{ summary: DatabaseSummaryData; title?: string }> = ({ summary, title }) => {
  if (!summary.isBillme && summary.encrypted) {
    return (
      <p className="flex items-start gap-2 rounded-2xl border border-black/8 bg-white p-3 text-sm text-gray-700">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" />
        Verschlüsselte Datenbank – der Inhalt ist erst mit dem zugehörigen Passwort sichtbar.
      </p>
    );
  }
  if (!summary.isBillme) {
    return (
      <p className="flex items-start gap-2 rounded-2xl bg-error-bg p-3 text-sm text-error">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        {summary.error ?? 'Keine Billme-Datenbank.'}
      </p>
    );
  }
  const empty = summary.clients === 0 && summary.invoices === 0 && summary.offers === 0;
  return (
    <div className="rounded-2xl border border-black/8 bg-white p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Database className="h-4 w-4" />
        {title ?? 'Billme-Datenbank'}
        {summary.companyName && <span className="font-normal text-muted">· {summary.companyName}</span>}
      </p>
      {empty ? (
        <p className="mt-2 text-sm text-muted">Enthält noch keine Kunden, Rechnungen oder Angebote.</p>
      ) : (
        <div className="mt-3 grid grid-cols-3 gap-3">
          <Stat label="Kunden" value={summary.clients} />
          <Stat label="Rechnungen" value={summary.invoices} />
          <Stat label="Angebote" value={summary.offers} />
        </div>
      )}
      <p className="mt-3 text-xs text-muted">
        {summary.lastActivity ? `Letzte Änderung in Billme: ${formatDateTime(summary.lastActivity)} · ` : ''}
        Datei vom {formatDateTime(summary.modifiedAt)} · {formatBytes(summary.sizeBytes)}
      </p>
    </div>
  );
};
