import keytar from 'keytar';
import { app } from 'electron';

const SERVICE = 'billme';

// Unpackaged E2E runs must never touch the user's real keyring.
const memoryStore = new Map<string, string>();
const useMemory = (): boolean => Boolean(process.env.BILLME_E2E) && !app.isPackaged;
const kGet = (account: string) => (useMemory() ? Promise.resolve(memoryStore.get(account) ?? null) : keytar.getPassword(SERVICE, account));
const kSet = async (account: string, value: string) => {
  if (useMemory()) memoryStore.set(account, value);
  else await keytar.setPassword(SERVICE, account, value);
};
const kDelete = (account: string) =>
  useMemory() ? Promise.resolve(memoryStore.delete(account)) : keytar.deletePassword(SERVICE, account);

export type SecretKey =
  | 'smtp.password'
  | 'portal.apiKey'
  | 'resend.apiKey'
  | 'backup.webdavPassword';

export const secrets = {
  get: async (key: SecretKey): Promise<string | null> => kGet(key),
  set: async (key: SecretKey, value: string): Promise<void> => kSet(key, value),
  delete: async (key: SecretKey): Promise<boolean> => kDelete(key),
};

// Password of an encrypted data folder, per folder id (marker file). Not a
// SecretKey on purpose: it is never reachable from the renderer via IPC.
const dataAccount = (dataFolderId: string) => `data-password:${dataFolderId}`;
export const dataPasswordStore = {
  get: (dataFolderId: string) => kGet(dataAccount(dataFolderId)),
  set: (dataFolderId: string, password: string) => kSet(dataAccount(dataFolderId), password),
  delete: (dataFolderId: string) => kDelete(dataAccount(dataFolderId)),
};

