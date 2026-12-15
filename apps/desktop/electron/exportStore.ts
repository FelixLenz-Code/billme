// Where exported documents go:
// - <data folder>/exports: encrypted (.enc) when the folder is encrypted
// - viewer copies: decrypted into a private temp folder, deleted on quit
// - "Speichern unter": plaintext at a location the user chose
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ENCRYPTED_FILE_SUFFIX, encryptBuffer } from './dataCrypto';

export const exportsDir = (dataDir: string): string => path.join(dataDir, 'exports');

// Stores an export in the data folder; returns the stored path.
export const storeExportFile = (
  dataDir: string,
  fileName: string,
  bytes: Uint8Array,
  fileKey: Buffer | null,
): string => {
  const dir = exportsDir(dataDir);
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, fileKey ? fileName + ENCRYPTED_FILE_SUFFIX : fileName);
  const tmp = `${target}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, fileKey ? encryptBuffer(fileKey, bytes) : bytes, { mode: 0o600 });
  fs.renameSync(tmp, target);
  // An older plaintext copy of the same document must not stay behind.
  if (fileKey) fs.rmSync(path.join(dir, fileName), { force: true });
  return target;
};

// Private folder for decrypted viewer copies. $XDG_RUNTIME_DIR is a per-user
// tmpfs (RAM) on Linux; otherwise the OS temp folder is used.
export const viewerDir = (): string => {
  const base = process.env.XDG_RUNTIME_DIR && fs.existsSync(process.env.XDG_RUNTIME_DIR)
    ? process.env.XDG_RUNTIME_DIR
    : os.tmpdir();
  const dir = path.join(base, `billme-view-${process.getuid?.() ?? 'u'}`);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  return dir;
};

export const writeViewerCopy = (fileName: string, bytes: Uint8Array): string => {
  const target = path.join(viewerDir(), fileName);
  fs.writeFileSync(target, bytes, { mode: 0o600 });
  return target;
};

export const cleanupViewerCopies = (): void => {
  try {
    fs.rmSync(viewerDir(), { recursive: true, force: true });
  } catch {
    // best effort
  }
};
