import { execFileSync } from 'node:child_process';

export default async function globalSetup() {
  execFileSync('pnpm', ['-C', 'apps/desktop', 'build'], {
    cwd: process.cwd(),
    stdio: 'inherit',
    // On Windows pnpm is a .cmd file, which only starts through a shell.
    shell: process.platform === 'win32',
  });
}
