import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

// The panel is used in the setup wizard and in the settings.
const enableMutate = vi.fn();
const askMutate = vi.fn();
let status = { supported: true, encrypted: false, locked: false, askOnStart: false };

vi.mock('../hooks/useSecurity', () => ({
  useSecurityStatusQuery: () => ({ data: status }),
  useEnableEncryptionMutation: () => ({ mutate: enableMutate, isPending: false }),
  useChangePasswordMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useSetAskOnStartMutation: () => ({ mutate: askMutate, isPending: false }),
}));

const { EncryptionPanel } = await import('./EncryptionPanel');

const fillPasswords = () => {
  fireEvent.change(screen.getByPlaceholderText(/Passwort \(mind\. 8 Zeichen\)/), { target: { value: 'geheim-123' } });
  fireEvent.change(screen.getByPlaceholderText('Passwort wiederholen'), { target: { value: 'geheim-123' } });
  fireEvent.click(screen.getByRole('checkbox'));
};

describe('EncryptionPanel', () => {
  beforeEach(() => {
    enableMutate.mockReset();
    askMutate.mockReset();
  });

  it('encrypts with the password in the keyring by default', () => {
    status = { supported: true, encrypted: false, locked: false, askOnStart: false };
    render(<EncryptionPanel />);
    fillPasswords();
    fireEvent.click(screen.getByRole('button', { name: 'Verschlüsselung einschalten' }));
    expect(enableMutate).toHaveBeenCalledWith({ password: 'geheim-123', askOnStart: false }, expect.anything());
  });

  it('offers the app password when encryption is switched on', () => {
    status = { supported: true, encrypted: false, locked: false, askOnStart: false };
    render(<EncryptionPanel />);
    const toggle = screen.getByRole('switch', { name: /Passwort bei jedem Start abfragen/ });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fillPasswords();
    fireEvent.click(screen.getByRole('button', { name: 'Verschlüsselung einschalten' }));
    expect(enableMutate).toHaveBeenCalledWith({ password: 'geheim-123', askOnStart: true }, expect.anything());
  });

  it('switches the app password of an encrypted folder', () => {
    status = { supported: true, encrypted: true, locked: false, askOnStart: true };
    render(<EncryptionPanel />);
    const toggle = screen.getByRole('switch', { name: /Passwort bei jedem Start abfragen/ });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    expect(askMutate).toHaveBeenCalledWith({ enabled: false }, expect.anything());
  });
});
