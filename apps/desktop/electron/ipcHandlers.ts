import { dialog, shell, type BrowserWindow, type IpcMain } from 'electron';
import fs from 'fs';
import path from 'path';
import type Database from 'better-sqlite3';
import type { DocumentTemplateKind, Invoice } from '../types';
import { logger } from '../utils/logger';
import { closeDb, getDb, getDbPath, initDb } from '../db/connection';
import { cancelInvoice, createInvoiceFromOffer, deleteInvoice, listInvoices, upsertInvoice } from '../db/invoicesRepo';
import {
  deleteOffer,
  getOffer,
  listOffers,
  publishOfferToPortal,
  syncPublishedOfferDecisionFromPortal,
  upsertOffer,
} from '../db/offersRepo';
import { deleteClient, getClient, listClients, upsertClient } from '../db/clientsRepo';
import {
  archiveProject,
  ensureDefaultProjectForClient,
  getProject,
  listProjects,
  upsertProject,
} from '../db/projectsRepo';
import { deleteArticle, listArticles, upsertArticle } from '../db/articlesRepo';
import { deleteRecurringProfile, listRecurringProfiles, upsertRecurringProfile } from '../db/recurringRepo';
import { getSettings, setSettings, setBackupStatus } from '../db/settingsRepo';
import { runBackup, testTarget as testBackupTarget } from './backupRunner';
import { getInvoice } from '../db/invoicesRepo';
import { finalizeNumber, releaseNumber, reserveNumber } from '../db/numberingRepo';
import {
  deleteTemplate,
  getActiveTemplate,
  listTemplates,
  setActiveTemplateId,
  upsertTemplate,
} from '../db/templatesRepo';
import { exportAuditCsv, verifyAuditChain } from '../db/audit';
import { backupSqlite, ensureDir } from '../db/backup';
import { secrets } from './secrets';
import { formatAddressMultiline } from '../utils/formatters';
import { ipcRoutes, type IpcArgs, type IpcResult, type IpcRouteKey } from '../ipc/contract';
import { portalClient } from '../services/portalClient';
import crypto from 'crypto';
import { exportPdf } from './pdfExport';
import type { AppSettings } from '../types';
import { sendEmail, testEmailConfig, type SmtpConfig, type ResendConfig, type EmailOptions } from '../services/emailService';
import { logEmail } from '../db/emailRepo';
import { normalizeInvoiceForEinvoice } from '../services/einvoice/normalizeInvoiceForEinvoice';
import { buildZugferdXml } from '../services/einvoice/zugferdXml';
import { buildXRechnungXml, prepareXRechnung } from '../services/einvoice/xrechnungXml';
import { embedZugferdInPdf } from '../services/einvoice/embedZugferdInPdf';
import { manualDunningRun } from './dunningScheduler';
import { manualRecurringRun } from './recurringScheduler';
import { getCurrentUpdateStatus, checkForUpdateNow, downloadUpdate, quitAndInstall } from './updater';
import { getInvoiceDunningStatus } from '../services/dunningService';
import { PRODUCT_PROFILE } from '../productProfile';
import type { StorageController } from './storageController';
import type { SecurityController } from './securityController';
import { storeExportFile, writeViewerCopy } from './exportStore';
import { ENCRYPTED_FILE_SUFFIX, decryptBuffer } from './dataCrypto';
import { calculateInvoiceTaxSnapshot, resolveInvoiceTaxMode } from '@billme/server-core/services';
import type { DisplayZoom } from './displayZoom';

const normalizeInvoiceTaxData = (doc: Invoice, settings: AppSettings): Invoice => {
  const taxMode = resolveInvoiceTaxMode(doc.taxMode, settings);
  const taxSnapshot = calculateInvoiceTaxSnapshot(
    {
      items: doc.items ?? [],
      taxMode,
      taxMeta: doc.taxMeta,
    },
    settings,
  );
  return {
    ...doc,
    taxMode,
    taxSnapshot,
    amount: taxSnapshot.grossAmount,
  };
};

const deriveCustomerRef = (doc: Invoice): string => {
  if (doc.clientId && doc.clientId.trim()) return `client:${doc.clientId.trim()}`;
  if (doc.clientEmail && doc.clientEmail.trim()) {
    return `email:${crypto.createHash('sha256').update(doc.clientEmail.trim().toLowerCase()).digest('hex')}`;
  }
  return `anon:${crypto.createHash('sha256').update(doc.id).digest('hex').slice(0, 16)}`;
};

const requireSettings = (db: Database.Database): AppSettings => {
  const settings = getSettings(db);
  if (!settings) {
    throw new Error(
      'Einstellungen nicht konfiguriert. Bitte öffnen Sie die Einstellungen und speichern Sie diese.'
    );
  }
  return settings;
};

type DbProvider = () => Database.Database;
type DataDirProvider = () => string;

type RouteHandler<K extends IpcRouteKey> = (
  args: IpcArgs<K>,
) => Promise<IpcResult<K>> | IpcResult<K>;

const register = <K extends IpcRouteKey>(ipcMain: IpcMain, key: K, fn: RouteHandler<K>) => {
  const route = ipcRoutes[key];
  ipcMain.handle(route.channel, async (_evt, rawArgs) => {
    const args = route.args.parse(rawArgs) as IpcArgs<K>;
    const result = await fn(args);
    return route.result.parse(result) as IpcResult<K>;
  });
};

export const registerIpcHandlers = (
  ipcMain: IpcMain,
  deps: {
    requireDb: DbProvider;
    // User-selected data folder (database, backups, exports, logs).
    getDataDir: DataDirProvider;
    getStorage: () => StorageController;
    getSecurity: () => SecurityController;
    getMainWindow: () => BrowserWindow | null;
    displayZoom: DisplayZoom;
  },
) => {
  const requireDb = deps.requireDb;
  const getDataDir = deps.getDataDir;
  const getStorage = deps.getStorage;
  const getSecurity = deps.getSecurity;
  const getMainWindow = deps.getMainWindow;

  // Everything lives in the data folder; there are no separate export/backup folders.
  const resolveExportsDir = (dataDir: string): string => path.resolve(path.join(dataDir, 'exports'));
  const resolveBackupsDir = (dataDir: string): string => path.resolve(path.join(dataDir, 'backups'));

  register(ipcMain, 'invoices:list', () => {
    const db = requireDb();
    return listInvoices(db);
  });

  register(ipcMain, 'invoices:upsert', ({ invoice, reason }) => {
    const db = requireDb();
    const settings = requireSettings(db);
    return upsertInvoice(db, normalizeInvoiceTaxData(invoice as Invoice, settings), reason);
  });

  register(ipcMain, 'invoices:cancel', ({ id, reason }) => {
    const db = requireDb();
    const settings = requireSettings(db);
    return cancelInvoice(db, id, reason, (doc) => normalizeInvoiceTaxData(doc, settings));
  });

  register(ipcMain, 'einvoice:exportXRechnung', async ({ id }) => {
    const db = requireDb();
    const settings = requireSettings(db);
    const invoice = getInvoice(db, id);
    if (!invoice) throw new Error('Rechnung nicht gefunden.');
    if (invoice.status === 'draft') throw new Error('Entwürfe können nicht als XRechnung exportiert werden.');
    const client = invoice.clientId ? getClient(db, invoice.clientId) : null;
    const { doc, extras } = prepareXRechnung(invoice, settings, client);
    const xml = buildXRechnungXml(doc, extras);

    const safeName = `${invoice.number || 'xrechnung'}`.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_');
    const res = await dialog.showSaveDialog({
      title: 'XRechnung speichern unter',
      defaultPath: `${safeName}.xml`,
      filters: [{ name: 'XRechnung (XML)', extensions: ['xml'] }],
    });
    if (res.canceled || !res.filePath) return { path: null };
    fs.writeFileSync(res.filePath, xml, 'utf8');
    return { path: res.filePath };
  });

  register(ipcMain, 'invoices:delete', ({ id, reason }) => {
    const db = requireDb();
    deleteInvoice(db, id, reason);
    return { ok: true };
  });

  register(ipcMain, 'offers:list', () => {
    const db = requireDb();
    return listOffers(db);
  });

  register(ipcMain, 'offers:upsert', ({ offer, reason }) => {
    const db = requireDb();
    const settings = requireSettings(db);
    return upsertOffer(db, normalizeInvoiceTaxData(offer as Invoice, settings), reason);
  });

  register(ipcMain, 'offers:delete', ({ id, reason }) => {
    const db = requireDb();
    deleteOffer(db, id, reason);
    return { ok: true };
  });

  register(ipcMain, 'clients:list', () => {
    const db = requireDb();
    return listClients(db);
  });

  register(ipcMain, 'clients:upsert', ({ client }) => {
    const db = requireDb();
    return upsertClient(db, client);
  });

  register(ipcMain, 'clients:delete', ({ id }) => {
    const db = requireDb();
    deleteClient(db, id);
    return { ok: true };
  });

  register(ipcMain, 'projects:list', ({ clientId, includeArchived }) => {
    const db = requireDb();
    return listProjects(db, { clientId, includeArchived });
  });

  register(ipcMain, 'projects:get', ({ id }) => {
    const db = requireDb();
    return getProject(db, id);
  });

  register(ipcMain, 'projects:upsert', ({ project, reason }) => {
    const db = requireDb();
    return upsertProject(db, project, reason);
  });

  register(ipcMain, 'projects:archive', ({ id, reason }) => {
    const db = requireDb();
    return archiveProject(db, id, reason);
  });

  register(ipcMain, 'articles:list', () => {
    const db = requireDb();
    return listArticles(db);
  });

  register(ipcMain, 'articles:upsert', ({ article }) => {
    const db = requireDb();
    return upsertArticle(db, article);
  });

  register(ipcMain, 'articles:delete', ({ id }) => {
    const db = requireDb();
    deleteArticle(db, id);
    return { ok: true };
  });




  register(ipcMain, 'recurring:list', () => {
    const db = requireDb();
    return listRecurringProfiles(db);
  });

  register(ipcMain, 'recurring:upsert', ({ profile }) => {
    const db = requireDb();
    return upsertRecurringProfile(db, profile);
  });

  register(ipcMain, 'recurring:delete', ({ id }) => {
    const db = requireDb();
    deleteRecurringProfile(db, id);
    return { ok: true };
  });

  register(ipcMain, 'settings:get', () => {
    const db = requireDb();
    return getSettings(db);
  });

  register(ipcMain, 'settings:set', ({ settings }) => {
    const db = requireDb();
    setSettings(db, settings);
    return { ok: true };
  });

  register(ipcMain, 'numbers:reserve', ({ kind }) => {
    const db = requireDb();
    return reserveNumber(db, kind);
  });

  register(ipcMain, 'numbers:release', ({ reservationId }) => {
    const db = requireDb();
    return releaseNumber(db, reservationId);
  });

  register(ipcMain, 'numbers:finalize', ({ reservationId, documentId }) => {
    const db = requireDb();
    return finalizeNumber(db, reservationId, documentId);
  });

  register(ipcMain, 'documents:createFromClient', ({ kind, clientId }) => {
    const db = requireDb();
    const normalizedKind = kind === 'offer' ? 'offer' : 'invoice';
    const settings = requireSettings(db);

    const client = getClient(db, clientId);
    if (!client) throw new Error('Client not found');

    const defaultProject = ensureDefaultProjectForClient(db, clientId);

    const addresses = client.addresses ?? [];
    const emails = client.emails ?? [];

    const billingAddress =
      addresses.find((a) => a.isDefaultBilling) ??
      addresses.find((a) => a.kind === 'billing') ??
      addresses[0] ??
      null;

    const shippingAddress =
      addresses.find((a) => a.isDefaultShipping) ??
      addresses.find((a) => a.kind === 'shipping') ??
      billingAddress ??
      null;

    const billingEmail =
      emails.find((e) => e.isDefaultBilling) ??
      emails.find((e) => e.isDefaultGeneral) ??
      emails[0] ??
      null;

    const numberReservation = reserveNumber(db, normalizedKind);

    const today = new Date().toISOString().split('T')[0];
    const base: Invoice = {
      id: crypto.randomUUID(),
      clientId: client.id,
      clientNumber: client.customerNumber,
      projectId: defaultProject.id,
      number: numberReservation.number,
      numberReservationId: numberReservation.reservationId,
      client: client.company,
      clientEmail: billingEmail?.email ?? '',
      clientAddress: billingAddress ? formatAddressMultiline(billingAddress) : '',
      billingAddressJson: billingAddress ?? null,
      shippingAddressJson: shippingAddress ?? null,
      taxMode: resolveInvoiceTaxMode(undefined, settings),
      date: today,
      dueDate: normalizedKind === 'offer' ? today : '',
      amount: 0,
      status: 'draft',
      items: [],
      payments: [],
      history: [],
    };

    return normalizeInvoiceTaxData(base, settings);
  });

  register(ipcMain, 'documents:convertOfferToInvoice', ({ offerId }) => {
    const db = requireDb();
    const newInvoiceId = crypto.randomUUID();
    return createInvoiceFromOffer(db, offerId, newInvoiceId);
  });

  register(ipcMain, 'templates:list', ({ kind }) => {
    const db = requireDb();
    const normalized = kind === 'offer' ? 'offer' : kind === 'invoice' ? 'invoice' : undefined;
    return listTemplates(db, normalized as DocumentTemplateKind | undefined);
  });

  register(ipcMain, 'templates:active', ({ kind }) => {
    const db = requireDb();
    const normalized = kind === 'offer' ? 'offer' : 'invoice';
    return getActiveTemplate(db, normalized);
  });

  register(ipcMain, 'templates:upsert', ({ template }) => {
    const db = requireDb();
    return upsertTemplate(db, template);
  });

  register(ipcMain, 'templates:delete', ({ id }) => {
    const db = requireDb();
    deleteTemplate(db, id);
    return { ok: true };
  });

  register(ipcMain, 'templates:setActive', ({ kind, templateId }) => {
    const db = requireDb();
    setActiveTemplateId(db, kind, templateId);
    return { ok: true };
  });

  register(ipcMain, 'audit:verify', () => {
    const db = requireDb();
    return verifyAuditChain(db);
  });

  register(ipcMain, 'audit:exportCsv', () => {
    const db = requireDb();
    return exportAuditCsv(db);
  });

  // Renders a document as PDF; invoices get the ZUGFeRD XML embedded when
  // e-invoicing is enabled (also for e-mail and portal).
  const renderDocumentPdf = async (
    kind: 'invoice' | 'offer',
    id: string,
  ): Promise<{ fileName: string; bytes: Uint8Array }> => {
    const db = requireDb();
    if (kind === 'offer') {
      const offer = getOffer(db, id);
      if (!offer) throw new Error('Offer not found');
      return exportPdf({ kind: 'offer', id, suggestedName: `${offer.number || 'offer'}-${offer.client || id}` });
    }
    const invoice = getInvoice(db, id);
    if (!invoice) throw new Error('Invoice not found');
    const res = await exportPdf({
      kind: 'invoice',
      id,
      suggestedName: `${invoice.number || 'invoice'}-${invoice.client || id}`,
    });
    const settings = requireSettings(db);
    if (!settings.eInvoice?.enabled) return res;
    const xml = buildZugferdXml(normalizeInvoiceForEinvoice(invoice, settings));
    const bytes = await embedZugferdInPdf({ pdfBytes: res.bytes, xml, invoiceNumber: invoice.number });
    return { fileName: res.fileName, bytes };
  };

  // Stored in <data folder>/exports (encrypted when the folder is encrypted).
  register(ipcMain, 'pdf:export', async ({ kind, id }) => {
    const res = await renderDocumentPdf(kind, id);
    return { path: storeExportFile(getDataDir(), res.fileName, res.bytes, getSecurity().fileKey()) };
  });

  // Opens a (decrypted) viewer copy from a private temp folder.
  register(ipcMain, 'pdf:open', async ({ kind, id }) => {
    const res = await renderDocumentPdf(kind, id);
    const opened = await shell.openPath(writeViewerCopy(res.fileName, res.bytes));
    if (opened) throw new Error(opened);
    return { ok: true as const };
  });

  // Plaintext copy at a location the user chooses (e.g. to attach manually).
  register(ipcMain, 'pdf:saveAs', async ({ kind, id }) => {
    const res = await renderDocumentPdf(kind, id);
    const picked = await dialog.showSaveDialog({
      title: 'PDF speichern unter',
      defaultPath: res.fileName,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (picked.canceled || !picked.filePath) return { path: null };
    fs.writeFileSync(picked.filePath, res.bytes);
    return { path: picked.filePath };
  });

  register(ipcMain, 'window:minimize', () => {
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
    return { ok: true };
  });

  register(ipcMain, 'window:toggleMaximize', () => {
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
      } else {
        mainWindow.maximize();
      }
    }
    return { ok: true };
  });

  register(ipcMain, 'window:close', () => {
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
    return { ok: true };
  });

  register(ipcMain, 'window:getZoom', () => deps.displayZoom.getState(getMainWindow()));

  register(ipcMain, 'window:setZoom', ({ preference }) =>
    deps.displayZoom.setPreference(getMainWindow(), preference),
  );

  register(ipcMain, 'window:setZoomShortcuts', ({ enabled }) =>
    deps.displayZoom.setShortcuts(getMainWindow(), enabled),
  );

  register(ipcMain, 'window:setPinchZoom', ({ enabled }) =>
    deps.displayZoom.setPinch(getMainWindow(), enabled),
  );

  register(ipcMain, 'window:isMaximized', () => {
    const mainWindow = getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { isMaximized: false };
    }
    return { isMaximized: mainWindow.isMaximized() };
  });

  register(ipcMain, 'shell:openPath', async ({ path: targetPath }) => {
    const dataDir = getDataDir();
    const resolved = path.resolve(targetPath);
    const allowedRoots = [resolveExportsDir(dataDir), resolveBackupsDir(dataDir)];

    if (!allowedRoots.some((root) => resolved === root || resolved.startsWith(root + path.sep))) {
      throw new Error('Refusing to open path outside the Billme data folder');
    }

    let target = resolved;
    if (resolved.endsWith(ENCRYPTED_FILE_SUFFIX)) {
      const key = getSecurity().fileKey();
      if (!key) throw new Error('Billme ist gesperrt.');
      const plain = decryptBuffer(key, fs.readFileSync(resolved));
      target = writeViewerCopy(path.basename(resolved).slice(0, -ENCRYPTED_FILE_SUFFIX.length), plain);
    }
    const result = await shell.openPath(target);
    if (result) throw new Error(result);
    return { ok: true };
  });

  register(ipcMain, 'shell:openExportsDir', async () => {
    const exportsDir = resolveExportsDir(getDataDir());
    ensureDir(exportsDir);

    const result = await shell.openPath(exportsDir);
    if (result) throw new Error(result);
    return { ok: true };
  });

  register(ipcMain, 'shell:openExternal', async ({ url }) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('Invalid URL');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http(s) URLs are allowed');
    }
    await shell.openExternal(parsed.toString(), { activate: true });
    return { ok: true };
  });


  register(ipcMain, 'dialog:pickFile', async ({ title }) => {
    const res = await dialog.showOpenDialog({
      title: title ?? 'Datei auswählen',
      properties: ['openFile'],
      filters: [
        { name: 'Datenbank-Sicherung', extensions: ['sqlite', 'db'] },
        { name: 'Alle Dateien', extensions: ['*'] },
      ],
    });
    if (res.canceled || res.filePaths.length === 0) return { path: null };
    return { path: res.filePaths[0] ?? null };
  });

  register(ipcMain, 'dialog:pickSaveFile', async ({ title, defaultName }) => {
    const res = await dialog.showSaveDialog({
      title: title ?? 'Speichern unter',
      defaultPath: defaultName,
      filters: [
        { name: 'Datenbank-Sicherung', extensions: ['sqlite'] },
        { name: 'Alle Dateien', extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePath) return { path: null };
    return { path: res.filePath };
  });

  register(ipcMain, 'dialog:pickDirectory', async ({ title }) => {
    const res = await dialog.showOpenDialog({
      title: title ?? 'Ordner auswählen',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return { path: null };
    return { path: res.filePaths[0] ?? null };
  });



  register(ipcMain, 'portal:health', async ({ baseUrl }) => {
    return portalClient.health(baseUrl);
  });

  register(ipcMain, 'portal:publishOffer', async ({ offerId, expiresAt }) => {
    const db = requireDb();

    const offer = getOffer(db, offerId);
    if (!offer) throw new Error('Offer not found');

    const settings = getSettings(db);
    const baseUrl = settings?.portal?.baseUrl?.trim();
    if (!baseUrl) throw new Error('Portal baseUrl not configured (Settings → Portal)');

    const res = await publishOfferToPortal(db, {
      offerId,
      expiresAt,
      portalGateway: {
        publishOffer: async ({ expiresAt: publishExpiresAt }) => {
          const apiKey = await secrets.get('portal.apiKey');
          const token = crypto.randomBytes(24).toString('base64url');
          const pdf = await exportPdf({
            kind: 'offer',
            id: offerId,
            suggestedName: `${offer.number || 'offer'}-${offer.client || offerId}`,
          });

          return portalClient.publishOffer({
            baseUrl,
            apiKey,
            token,
            snapshot: offer,
            customerRef: deriveCustomerRef(offer),
            customerLabel: offer.client,
            expiresAt: publishExpiresAt ?? offer.dueDate,
            pdfBytes: pdf.bytes,
          });
        },
      },
    });

    return { ok: true, token: res.token, publicUrl: res.publicUrl };
  });

  register(ipcMain, 'portal:syncOfferStatus', async ({ offerId }) => {
    const db = requireDb();

    const settings = getSettings(db);
    const baseUrl = settings?.portal?.baseUrl?.trim();
    if (!baseUrl) throw new Error('Portal baseUrl not configured (Settings → Portal)');

    const result = await syncPublishedOfferDecisionFromPortal(db, {
      offerId,
      portalGateway: {
        getOfferStatus: (shareToken) => portalClient.getOfferStatus(baseUrl, shareToken),
      },
    });

    return { ok: true, decision: result.decision, updated: result.updated };
  });

  register(ipcMain, 'portal:publishInvoice', async ({ invoiceId, expiresAt }) => {
    const db = requireDb();

    const invoice = getInvoice(db, invoiceId);
    if (!invoice) throw new Error('Invoice not found');

    const settings = getSettings(db);
    const baseUrl = settings?.portal?.baseUrl?.trim();
    if (!baseUrl) throw new Error('Portal baseUrl not configured (Settings → Portal)');

    const apiKey = await secrets.get('portal.apiKey');
    const token = crypto.randomBytes(24).toString('base64url');

    const pdf = await exportPdf({
      kind: 'invoice',
      id: invoiceId,
      suggestedName: `${invoice.number || 'invoice'}-${invoice.client || invoiceId}`,
    });

    return portalClient.publishInvoice({
      baseUrl,
      apiKey,
      token,
      snapshot: invoice,
      customerRef: deriveCustomerRef(invoice),
      customerLabel: invoice.client,
      expiresAt: expiresAt ?? invoice.dueDate,
      pdfBytes: pdf.bytes,
    });
  });

  register(ipcMain, 'portal:createCustomerAccessLink', async ({ customerRef, customerLabel, expiresInDays }) => {
    const db = requireDb();
    const settings = getSettings(db);
    const baseUrl = settings?.portal?.baseUrl?.trim();
    if (!baseUrl) throw new Error('Portal baseUrl not configured (Settings → Portal)');
    const apiKey = await secrets.get('portal.apiKey');
    return portalClient.createCustomerAccessLink({ baseUrl, apiKey, customerRef, customerLabel, expiresInDays });
  });

  register(ipcMain, 'portal:rotateCustomerAccessLink', async ({ customerRef, customerLabel, expiresInDays }) => {
    const db = requireDb();
    const settings = getSettings(db);
    const baseUrl = settings?.portal?.baseUrl?.trim();
    if (!baseUrl) throw new Error('Portal baseUrl not configured (Settings → Portal)');
    const apiKey = await secrets.get('portal.apiKey');
    return portalClient.rotateCustomerAccessLink({ baseUrl, apiKey, customerRef, customerLabel, expiresInDays });
  });

  register(ipcMain, 'secrets:get', async ({ key }) => {
    return secrets.get(key);
  });

  register(ipcMain, 'secrets:set', async ({ key, value }) => {
    await secrets.set(key, value);
  });

  register(ipcMain, 'secrets:delete', async ({ key }) => {
    return secrets.delete(key);
  });

  register(ipcMain, 'secrets:has', async ({ key }) => {
    const value = await secrets.get(key);
    return Boolean(value && value.length > 0);
  });

  register(ipcMain, 'db:backup', async () => {
    const db = requireDb();
    const backupsDir = resolveBackupsDir(getDataDir());
    ensureDir(backupsDir);
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(backupsDir, `${PRODUCT_PROFILE.backupPrefix}-${ts}.sqlite`);
    await backupSqlite(db, dest);
    return { path: dest };
  });

  register(ipcMain, 'db:backupTo', async ({ path: targetPath }) => {
    const db = requireDb();
    const resolved = path.resolve(targetPath);
    if (!/\.(sqlite|db)$/i.test(resolved)) {
      throw new Error('Backup-Ziel muss auf .sqlite oder .db enden');
    }
    ensureDir(path.dirname(resolved));
    await backupSqlite(db, resolved);
    return { path: resolved };
  });

  register(ipcMain, 'backup:runNow', async () => {
    const db = requireDb();
    const backup = getSettings(db)?.backup;
    if (!backup) {
      return { ok: false, at: new Date().toISOString(), error: 'Backup ist nicht konfiguriert' };
    }
    const webdavPassword =
      backup.target === 'webdav' ? (await secrets.get('backup.webdavPassword')) ?? '' : '';
    const result = await runBackup(db, getDataDir(), backup, { webdavPassword });
    setBackupStatus(db, result.status, result.pendingOffsiteFile);
    return result.status;
  });

  register(ipcMain, 'backup:testTarget', async () => {
    const db = requireDb();
    const backup = getSettings(db)?.backup;
    if (!backup) return { ok: false, error: 'Backup ist nicht konfiguriert' };
    const webdavPassword =
      backup.target === 'webdav' ? (await secrets.get('backup.webdavPassword')) ?? '' : '';
    return testBackupTarget(getDataDir(), backup, { webdavPassword });
  });

  register(ipcMain, 'db:restore', ({ path: restorePath }) => {
    // Re-check the lock before closing the DB (throws while the folder moves).
    requireDb();
    if (getSecurity().dbKey()) {
      throw new Error('Bei verschlüsseltem Datenordner bitte „Aus Backup wiederherstellen“ verwenden.');
    }
    const dataDir = getDataDir();
    const resolved = path.resolve(restorePath);
    const allowedExt = /\.(sqlite|db)$/i.test(resolved);
    if (!allowedExt) throw new Error('Restore expects a .sqlite or .db backup file');
    // Die Datei darf vom Nutzer frei gewählt werden; Sicherheit wird über
    // Dateityp- und SQLite-Header-Prüfung gewährleistet (nicht über den Ordner).
    const stat = fs.lstatSync(resolved);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new Error('Restore path must be a regular file');
    }
    const header = Buffer.alloc(16);
    const fd = fs.openSync(resolved, 'r');
    try {
      fs.readSync(fd, header, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (header.toString('utf8') !== 'SQLite format 3\u0000') {
      throw new Error('Restore file is not a valid SQLite database');
    }

    // Close existing DB, overwrite it, reopen.
    try {
      closeDb();
    } catch (error) {
      logger.warn('IPC:Backup', 'Failed to close database before restore', { error: String(error) });
    }

    const destDbPath = getDbPath();
    fs.copyFileSync(resolved, destDbPath);
    initDb(dataDir, { dbFileName: PRODUCT_PROFILE.dbFileName });
    const verification = verifyAuditChain(getDb());
    return { ok: verification.ok, verification };
  });

  register(ipcMain, 'email:send', async ({
    documentType,
    documentId,
    recipientEmail,
    recipientName,
    subject,
    bodyText,
  }) => {
    const db = requireDb();
    const dataDir = getDataDir();

    // Get settings to determine email provider
    const settings = getSettings(db);
    if (!settings || !settings.email) {
      return {
        success: false,
        error: 'Email settings not configured',
      };
    }

    if (settings.email.provider === 'none') {
      return {
        success: false,
        error: 'No email provider configured. Please configure SMTP or Resend in Settings.',
      };
    }

    // Get the document
    const document = documentType === 'invoice' ? getInvoice(db, documentId) : getOffer(db, documentId);
    if (!document) {
      return {
        success: false,
        error: `${documentType === 'invoice' ? 'Invoice' : 'Offer'} not found`,
      };
    }

    // Generate PDF (with ZUGFeRD for invoices); attached from memory, so an
    // encrypted data folder never holds a plaintext copy.
    let pdfBytes: Uint8Array;
    try {
      pdfBytes = (await renderDocumentPdf(documentType, documentId)).bytes;
    } catch (e) {
      return {
        success: false,
        error: `Failed to generate PDF: ${String(e)}`,
      };
    }

    // Prepare email options
    const emailOptions: EmailOptions = {
      from: {
        name: settings.email.fromName || settings.company.name,
        email: settings.email.fromEmail || settings.company.email,
      },
      to: {
        name: recipientName,
        email: recipientEmail,
      },
      subject,
      text: bodyText,
      attachments: [
        {
          filename: `${document.number}.pdf`,
          content: pdfBytes,
        },
      ],
    };

    // Get provider credentials
    let providerConfig: SmtpConfig | ResendConfig;
    if (settings.email.provider === 'smtp') {
      const smtpPassword = await secrets.get('smtp.password');
      if (!smtpPassword) {
        return {
          success: false,
          error: 'SMTP password not set. Please configure it in Settings.',
        };
      }

      providerConfig = {
        host: settings.email.smtpHost,
        port: settings.email.smtpPort,
        secure: settings.email.smtpSecure,
        auth: {
          user: settings.email.smtpUser,
          pass: smtpPassword,
        },
      } as SmtpConfig;
    } else {
      // Resend
      const resendApiKey = await secrets.get('resend.apiKey');
      if (!resendApiKey) {
        return {
          success: false,
          error: 'Resend API key not set. Please configure it in Settings.',
        };
      }

      providerConfig = {
        apiKey: resendApiKey,
      } as ResendConfig;
    }

    // Send email
    const result = await sendEmail(settings.email.provider, providerConfig, emailOptions);

    // Log to database
    const now = new Date().toISOString();
    logEmail(db, {
      id: crypto.randomUUID(),
      documentType,
      documentId,
      documentNumber: document.number,
      recipientEmail,
      recipientName,
      subject,
      bodyText,
      provider: settings.email.provider,
      status: result.success ? 'sent' : 'failed',
      errorMessage: result.error,
      sentAt: now,
      createdAt: now,
    });

    return result;
  });

  register(ipcMain, 'email:testConfig', async ({
    provider,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPassword,
    resendApiKey,
  }) => {
    let providerConfig: SmtpConfig | ResendConfig;

    if (provider === 'smtp') {
      const resolvedSmtpPassword = smtpPassword || (await secrets.get('smtp.password')) || undefined;
      if (!smtpHost || !smtpPort || !smtpUser || !resolvedSmtpPassword) {
        return {
          success: false,
          error: 'SMTP-Konfiguration unvollständig. Bitte füllen Sie alle erforderlichen Felder aus.',
        };
      }

      providerConfig = {
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure ?? true,
        auth: {
          user: smtpUser,
          pass: resolvedSmtpPassword,
        },
      } as SmtpConfig;
    } else {
      const resolvedResendApiKey = resendApiKey || (await secrets.get('resend.apiKey')) || undefined;
      if (!resolvedResendApiKey) {
        return {
          success: false,
          error: 'Resend API-Key fehlt. Bitte geben Sie einen gültigen API-Key ein.',
        };
      }

      providerConfig = {
        apiKey: resolvedResendApiKey,
      } as ResendConfig;
    }

    return testEmailConfig(provider, providerConfig);
  });





  register(ipcMain, 'dunning:manualRun', async () => {
    return await manualDunningRun();
  });

  register(ipcMain, 'dunning:getInvoiceStatus', ({ invoiceId }) => {
    const db = requireDb();
    return getInvoiceDunningStatus(db, invoiceId);
  });

  register(ipcMain, 'recurring:manualRun', async () => {
    return await manualRecurringRun();
  });




  register(ipcMain, 'updater:getStatus', () => {
    return getCurrentUpdateStatus();
  });

  register(ipcMain, 'updater:checkNow', async () => {
    return checkForUpdateNow();
  });

  register(ipcMain, 'updater:downloadUpdate', async () => {
    await downloadUpdate();
    return { ok: true };
  });

  register(ipcMain, 'updater:quitAndInstall', () => {
    quitAndInstall();
    return { ok: true };
  });









  // --- Data folder (Speicherort) ---

  register(ipcMain, 'storage:getStatus', () => getStorage().getStatus());

  register(ipcMain, 'storage:inspect', ({ path: picked }) => getStorage().inspect(picked));

  register(ipcMain, 'storage:keepCurrent', () => {
    getStorage().keepCurrent();
    return { ok: true as const };
  });

  register(ipcMain, 'storage:relocate', async ({ path: picked, mode }) => {
    return getStorage().relocate(picked, mode);
  });

  register(ipcMain, 'storage:inspectBackup', ({ path: file, password }) => getStorage().inspectBackup(file, password));

  register(ipcMain, 'storage:restoreBackup', async ({ backupPath, targetPath, backupPassword }) => {
    return getStorage().restoreBackup(backupPath, targetPath, backupPassword);
  });

  // --- Encryption ---

  register(ipcMain, 'security:getStatus', () => getSecurity().getStatus());

  register(ipcMain, 'security:unlock', ({ password, remember }) => getSecurity().unlock(password, remember));

  register(ipcMain, 'security:enable', ({ password, askOnStart }) => getSecurity().enable(password, askOnStart));

  register(ipcMain, 'security:setAskOnStart', ({ enabled }) => getSecurity().setAskOnStart(enabled));

  register(ipcMain, 'security:changePassword', ({ current, next }) => getSecurity().changePassword(current, next));

  register(ipcMain, 'storage:openDataDir', async () => {
    await getStorage().openDataDir();
    return { ok: true as const };
  });
};
