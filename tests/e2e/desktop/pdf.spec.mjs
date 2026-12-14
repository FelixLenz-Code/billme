import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { invokeDesktopIpc, launchDesktopApp, seedDesktopData } from '../support.mjs';

// Invoice/offer PDF export through Electron's printToPDF: the file lands in
// <data folder>/exports and is a real PDF.
test('exports invoice and offer PDFs into the data folder', async () => {
  const desktop = await launchDesktopApp();
  try {
    await seedDesktopData(desktop.page);
    const status = await invokeDesktopIpc(desktop.page, 'storage:getStatus');
    const exportsDir = path.join(status.dataDir, 'exports');

    for (const kind of ['invoice', 'offer']) {
      const docs = await invokeDesktopIpc(desktop.page, kind === 'invoice' ? 'invoices:list' : 'offers:list');
      test.skip(docs.length === 0, `no ${kind} seeded`);
      const res = await invokeDesktopIpc(desktop.page, 'pdf:export', { kind, id: docs[0].id });

      expect(path.dirname(res.path)).toBe(exportsDir);
      const bytes = fs.readFileSync(res.path);
      expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(bytes.length).toBeGreaterThan(5_000);
    }
  } finally {
    await desktop.close();
  }
});
