import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { Button } from '@billme/ui';
import { useSecurityStatusQuery, useUnlockMutation } from '../hooks/useSecurity';

// Shown when the data folder is encrypted and the password is not (or no
// longer) in the system keyring, e.g. on a new computer or after a restore,
// and at every start when the app password is switched on.
export const UnlockScreen: React.FC = () => {
  const unlock = useUnlockMutation();
  const { data: status } = useSecurityStatusQuery();
  const askOnStart = Boolean(status?.askOnStart);
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    unlock.mutate(
      { password, remember: remember && !askOnStart },
      {
        onSuccess: (res) => {
          if (!res.ok) setError(res.error ?? 'Entsperren fehlgeschlagen.');
          // On success the main process reloads the window.
        },
        onError: (err) => setError(String(err)),
      },
    );
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#f4f4ef] p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-[2rem] border border-black/5 bg-white p-8 shadow-[0_28px_90px_rgba(15,23,42,0.14)]"
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-black text-white">
          <Lock size={22} />
        </div>
        <h1 className="mt-5 text-2xl font-semibold">Billme entsperren</h1>
        <p className="mt-2 text-sm text-muted">
          {askOnStart
            ? 'Billme ist mit einem App-Passwort geschützt. Bitte das Passwort eingeben.'
            : 'Der Datenordner ist verschlüsselt. Bitte das Passwort eingeben, um Kunden, Rechnungen und Angebote zu öffnen.'}
        </p>
        <input
          type="password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Passwort"
          className="mt-6 w-full rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        {!askOnStart && (
        <label className="mt-3 flex items-center gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-4 w-4 accent-black"
          />
          Im Schlüsselbund merken (beim nächsten Start nicht mehr fragen)
        </label>
        )}
        {error && <p className="mt-3 text-sm text-error">{error}</p>}
        <Button type="submit" className="mt-6 w-full" disabled={!password || unlock.isPending}>
          {unlock.isPending ? 'Entsperre…' : 'Entsperren'}
        </Button>
      </form>
    </div>
  );
};
