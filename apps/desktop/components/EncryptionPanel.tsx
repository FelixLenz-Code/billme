import React, { useState } from 'react';
import { AlertTriangle, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@billme/ui';
import {
  useChangePasswordMutation,
  useEnableEncryptionMutation,
  useSecurityStatusQuery,
  useSetAskOnStartMutation,
} from '../hooks/useSecurity';
import { ToggleCard } from './ToggleCard';

const MIN_LENGTH = 8;

const inputClass =
  'w-full rounded-xl border border-gray-200 bg-white p-3 text-sm outline-none focus:ring-2 focus:ring-accent';

// Turn on encryption of the data folder / change its password.
export const EncryptionPanel: React.FC = () => {
  const { data: status } = useSecurityStatusQuery();
  const enable = useEnableEncryptionMutation();
  const change = useChangePasswordMutation();
  const setAskOnStart = useSetAskOnStartMutation();
  const [askOnStart, setAskOnStartChoice] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [current, setCurrent] = useState('');
  const [noted, setNoted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);

  if (!status?.supported) return null;

  const mismatch = pw2.length > 0 && pw !== pw2;
  const tooShort = pw.length > 0 && pw.length < MIN_LENGTH;
  const reset = () => {
    setPw('');
    setPw2('');
    setCurrent('');
    setNoted(false);
  };

  if (restarting) {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-black/10 bg-white p-5">
        <RefreshCw className="mt-0.5 h-5 w-5 shrink-0 animate-spin" />
        <div>
          <p className="font-semibold">Daten werden verschlüsselt – Billme startet neu…</p>
          <p className="mt-1 text-sm text-muted">Datenbank, Backups und PDFs im Datenordner sind danach verschlüsselt.</p>
        </div>
      </div>
    );
  }

  if (!status.encrypted) {
    return (
      <div className="space-y-4">
        <p className="flex items-start gap-2 text-sm text-gray-600">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          Verschlüsselt Datenbank (SQLCipher, AES-256), Backups und gespeicherte PDFs mit einem Passwort. Ohne Passwort –
          etwa bei einer gestohlenen Platte oder einem Offsite-Backup – sind die Daten nicht lesbar. Wahlweise liegt das
          Passwort im Schlüsselbund des Systems (Billme entsperrt sich beim Start selbst) oder Billme fragt bei jedem
          Start danach (App-Passwort).
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={`Passwort (mind. ${MIN_LENGTH} Zeichen)`} className={inputClass} />
          <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="Passwort wiederholen" className={inputClass} />
        </div>
        {(mismatch || tooShort) && (
          <p className="text-sm text-error">{tooShort ? `Mindestens ${MIN_LENGTH} Zeichen.` : 'Die Passwörter stimmen nicht überein.'}</p>
        )}
        <ToggleCard
          checked={askOnStart}
          onChange={setAskOnStartChoice}
          title="Passwort bei jedem Start abfragen (App-Passwort)"
          description="Billme speichert das Passwort nicht im Schlüsselbund und öffnet sich erst nach der Eingabe."
        />
        <label className="flex items-start gap-2 rounded-2xl bg-warning-bg p-3 text-sm text-gray-900">
          <input type="checkbox" checked={noted} onChange={(e) => setNoted(e.target.checked)} className="mt-0.5 h-4 w-4 accent-black" />
          <span>
            <AlertTriangle className="mr-1 inline h-4 w-4" />
            Ich habe das Passwort sicher notiert. Ohne Passwort lassen sich die Daten nicht wiederherstellen – auch nicht
            aus Backups.
          </span>
        </label>
        {error && <p className="text-sm text-error">{error}</p>}
        <Button
          onClick={() => {
            setError(null);
            enable.mutate(
              { password: pw, askOnStart },
              {
                onSuccess: (res) => {
                  if (res.ok && res.restarting) setRestarting(true);
                  else if (!res.ok) setError(res.error ?? 'Verschlüsselung fehlgeschlagen.');
                },
                onError: (e) => setError(String(e)),
              },
            );
          }}
          disabled={!noted || pw.length < MIN_LENGTH || pw !== pw2 || enable.isPending}
        >
          {enable.isPending ? 'Verschlüssele…' : 'Verschlüsselung einschalten'}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="flex items-start gap-2 text-sm text-gray-700">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
        Der Datenordner ist verschlüsselt (Datenbank, Backups und PDFs). Ältere Backups mit einem früheren Passwort
        lassen sich weiterhin mit diesem Passwort wiederherstellen.
      </p>
      <ToggleCard
        checked={status.askOnStart}
        onChange={(enabled) => {
          setAskError(null);
          setAskOnStart.mutate(
            { enabled },
            {
              onSuccess: (res) => {
                if (!res.ok) setAskError(res.error ?? 'Einstellung konnte nicht geändert werden.');
              },
              onError: (e) => setAskError(String(e)),
            },
          );
        }}
        title="Passwort bei jedem Start abfragen (App-Passwort)"
        description={
          status.askOnStart
            ? 'Billme fragt beim Start nach dem Passwort; es liegt nicht im Schlüsselbund.'
            : 'Aus: Das Passwort liegt im Schlüsselbund des Systems und Billme entsperrt sich beim Start selbst.'
        }
      />
      {askError && <p className="text-sm text-error">{askError}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="Aktuelles Passwort" className={inputClass} />
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Neues Passwort" className={inputClass} />
        <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="Neues Passwort wiederholen" className={inputClass} />
      </div>
      {(mismatch || tooShort) && (
        <p className="text-sm text-error">{tooShort ? `Mindestens ${MIN_LENGTH} Zeichen.` : 'Die Passwörter stimmen nicht überein.'}</p>
      )}
      {error && <p className="text-sm text-error">{error}</p>}
      {info && <p className="text-sm text-success">{info}</p>}
      <Button
        variant="secondary"
        onClick={() => {
          setError(null);
          setInfo(null);
          change.mutate(
            { current, next: pw },
            {
              onSuccess: (res) => {
                if (res.ok) {
                  setInfo('Passwort geändert.');
                  reset();
                } else setError(res.error ?? 'Passwortänderung fehlgeschlagen.');
              },
              onError: (e) => setError(String(e)),
            },
          );
        }}
        disabled={!current || pw.length < MIN_LENGTH || pw !== pw2 || change.isPending}
      >
        {change.isPending ? 'Ändere…' : 'Passwort ändern'}
      </Button>
    </div>
  );
};
