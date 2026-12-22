import React, { useRef, useState } from 'react';
import { HardDrive, Lock, ShieldCheck } from 'lucide-react';
import { Button } from '@billme/ui';
import { StorageLocationChooser } from './StorageLocationChooser';
import { BackupRestorePanel, type RestoreRequest } from './BackupRestorePanel';
import { EncryptionPanel } from './EncryptionPanel';
import { useKeepCurrentStorageMutation, type StorageStatus } from '../hooks/useStorage';

interface StorageSetupWizardProps {
  status: StorageStatus;
  // true when the business onboarding (company data) follows after this step.
  businessStepFollows: boolean;
}

// First step of the setup wizard: where Billme keeps all data. Shown once, on
// fresh installs and for existing installations after the update.
export const StorageSetupWizard: React.FC<StorageSetupWizardProps> = ({ status, businessStepFollows }) => {
  const keepCurrent = useKeepCurrentStorageMutation();
  const [restoreRequest, setRestoreRequest] = useState<RestoreRequest | null>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  const steps = [
    { label: 'Speicherort', description: 'Wo Kunden, Dokumente und Backups liegen – oder Backup wiederherstellen' },
    ...(businessStepFollows
      ? [{ label: 'Firmendaten', description: 'Firmenkopf, Steuern, Nummernkreise' }]
      : []),
  ];

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#f4f4ef] px-4 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto grid min-h-full w-full max-w-6xl overflow-hidden rounded-[2rem] border border-black/5 bg-surface shadow-[0_28px_90px_rgba(15,23,42,0.14)] lg:grid-cols-[18rem_minmax(0,1fr)]">
        <aside className="relative overflow-hidden bg-[#121212] px-6 py-7 text-white sm:px-8 lg:px-7">
          <div className="flex h-full flex-col">
            <div>
              <p className="text-[0.72rem] font-semibold uppercase tracking-[0.24em] text-white/55">
                Ersteinrichtung
              </p>
              <h1 className="mt-3 max-w-[12rem] text-[2rem] font-semibold leading-tight">
                Billme startklar machen
              </h1>
              <p className="mt-4 max-w-[15rem] text-sm leading-6 text-white/72">
                Zuerst legst du fest, wo deine Daten gespeichert werden.
              </p>
            </div>

            <ol className="mt-8 space-y-3">
              {steps.map((step, index) => (
                <li
                  key={step.label}
                  className={`rounded-[1.35rem] border px-4 py-3 ${
                    index === 0 ? 'border-white/20 bg-white/9' : 'border-white/8 bg-transparent'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                        index === 0 ? 'bg-[var(--color-accent)] text-black' : 'bg-white/6 text-white/60'
                      }`}
                    >
                      {index + 1}
                    </span>
                    <div>
                      <p className="text-sm font-semibold">{step.label}</p>
                      <p className="mt-1 text-xs leading-5 text-white/58">{step.description}</p>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </aside>

        <main className="flex min-h-full flex-col bg-[#fbfbf8]">
          <div className="border-b border-black/6 px-6 py-5 sm:px-8">
            <p className="text-[0.72rem] font-semibold uppercase tracking-[0.2em] text-muted">Datensicherheit</p>
            <div className="mt-2 flex flex-col gap-2 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="text-[1.9rem] font-semibold tracking-[-0.02em] text-foreground">
                  Wo sollen deine Daten liegen?
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
                  Billme speichert Kunden, Rechnungen, Angebote, erzeugte PDFs, Backups und Logs in einem
                  einzigen Datenordner. Du kannst ihn jederzeit in den Einstellungen unter System ändern.
                </p>
              </div>
              <p className="text-sm text-muted">Schritt 1 von {steps.length}</p>
            </div>
          </div>

          <div className="flex-1 space-y-8 px-6 py-6 sm:px-8 sm:py-8">
            <section className="grid gap-3 md:grid-cols-3">
              <div className="rounded-2xl border border-black/6 bg-white p-4">
                <HardDrive className="h-5 w-5" />
                <p className="mt-3 text-sm font-semibold">Externe Festplatte</p>
                <p className="mt-1 text-xs leading-5 text-muted">
                  Daten bleiben auf dem Laufwerk und verlassen mit ihm den Rechner.
                </p>
              </div>
              <div className="rounded-2xl border border-black/6 bg-white p-4">
                <Lock className="h-5 w-5" />
                <p className="mt-3 text-sm font-semibold">Verschlüsselte Partition</p>
                <p className="mt-1 text-xs leading-5 text-muted">
                  Z.&nbsp;B. LUKS oder VeraCrypt: ohne Passwort sind die Daten unlesbar.
                </p>
              </div>
              <div className="rounded-2xl border border-black/6 bg-white p-4">
                <ShieldCheck className="h-5 w-5" />
                <p className="mt-3 text-sm font-semibold">Geschützt beim Start</p>
                <p className="mt-1 text-xs leading-5 text-muted">
                  Ist der Ordner beim Start nicht erreichbar, fragt Billme nach, statt leer zu starten.
                </p>
              </div>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-semibold text-foreground">Datenordner festlegen</h3>
              <StorageLocationChooser
                status={status}
                idleActions={
                  <Button onClick={() => keepCurrent.mutate()} disabled={keepCurrent.isPending}>
                    {keepCurrent.isPending ? 'Speichere…' : 'Diesen Ordner verwenden'}
                  </Button>
                }
                onRestoreBackup={(backupPath, targetDir) => {
                  setRestoreRequest({ backupPath, targetDir, nonce: Date.now() });
                  restoreRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              />
              {keepCurrent.isError && (
                <p className="text-sm text-error">Speichern fehlgeschlagen: {String(keepCurrent.error)}</p>
              )}
            </section>

            <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.2em] text-muted">
              <span className="h-px flex-1 bg-black/10" />
              oder
              <span className="h-px flex-1 bg-black/10" />
            </div>

            <section ref={restoreRef} className="space-y-3">
              <div>
                <h3 className="text-base font-semibold text-foreground">Aus einem Backup wiederherstellen</h3>
                <p className="mt-1 text-sm text-muted">
                  Neuer Rechner oder Neuinstallation? Wähle eine Billme-Sicherung (<code>.sqlite</code>), z.&nbsp;B. aus
                  dem Ordner <code>backups</code> deines alten Datenordners. Billme prüft die Datei, zeigt ihren Inhalt
                  an und startet danach mit diesen Daten neu.
                </p>
              </div>
              <BackupRestorePanel status={status} request={restoreRequest} />
            </section>

            <section className="space-y-3 border-t border-black/8 pt-6">
              <div>
                <h3 className="text-base font-semibold text-foreground">Daten verschlüsseln (empfohlen)</h3>
                <p className="mt-1 text-sm text-muted">
                  Optional mit App-Passwort: Billme fragt dann bei jedem Start nach dem Passwort. Beides lässt sich
                  auch später unter Einstellungen → System → Verschlüsselung &amp; App-Passwort einschalten.
                </p>
              </div>
              <EncryptionPanel />
            </section>
          </div>

          <div className="border-t border-black/6 bg-white/70 px-6 py-4 backdrop-blur sm:px-8">
            <p className="text-sm text-muted">
              Zugangsdaten wie SMTP- oder WebDAV-Passwörter liegen weiterhin im Schlüsselbund des Systems,
              nicht im Datenordner.
            </p>
          </div>
        </main>
      </div>
    </div>
  );
};
