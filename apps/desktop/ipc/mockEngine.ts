import type {
  Account,
  AppSettings,
  Article,
  Client,
  DocumentTemplate,
  DocumentTemplateKind,
  Invoice,
  InvoiceElement,
  Project,
  RecurringProfile,
  Transaction,
} from '../types';
import type { IpcArgs, IpcInput, IpcResult, IpcRouteKey } from './contract';
import {
  assertCorrectable,
  buildCorrectionDocument,
  calculateInvoiceTaxSnapshot,
  chooseDefaultBillingAddress,
  chooseDefaultBillingEmail,
  ensureDefaultProjectForClient as ensureDefaultProjectForClientDomain,
  finalizeDocumentNumber,
  prepareClientForUpsert,
  resolveInvoiceTaxMode,
  releaseDocumentNumber,
  reserveDocumentNumber,
} from '@billme/server-core/services';
import type {
  DocumentNumberKind,
  SyncDefaultProjectPorts,
  SyncDocumentNumberingPorts,
} from '@billme/server-core/ports';
import {
  MOCK_ARTICLES,
  MOCK_CLIENTS,
  MOCK_INVOICES,
  MOCK_RECURRING_PROFILES,
  MOCK_SETTINGS,
} from '../data/mockData';
import { INITIAL_INVOICE_TEMPLATE, INITIAL_OFFER_TEMPLATE } from '../constants';
import { formatAddressMultiline } from '../utils/formatters';

export const createMockInvoke = () => {
const invoices: Invoice[] = structuredClone(MOCK_INVOICES);
const clients: Client[] = structuredClone(MOCK_CLIENTS);
const articles: Article[] = structuredClone(MOCK_ARTICLES);
const recurringProfiles: RecurringProfile[] = structuredClone(MOCK_RECURRING_PROFILES);
let settings: AppSettings = structuredClone(MOCK_SETTINGS);
const mockSecrets = new Map<string, string>();

const projects: Project[] = [];
for (const c of clients) {
  for (const p of c.projects ?? []) {
    projects.push({ ...p, clientId: c.id });
  }
}

const now = new Date().toISOString();
const templates: DocumentTemplate[] = [
  {
    id: 'default-invoice',
    kind: 'invoice',
    name: 'Standard Rechnung',
    elements: structuredClone(INITIAL_INVOICE_TEMPLATE as unknown as InvoiceElement[]),
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'default-offer',
    kind: 'offer',
    name: 'Standard Angebot',
    elements: structuredClone(INITIAL_OFFER_TEMPLATE as unknown as InvoiceElement[]),
    createdAt: now,
    updatedAt: now,
  },
];
let activeTemplateIds: { invoice: string | null; offer: string | null } = {
  invoice: 'default-invoice',
  offer: 'default-offer',
};
let mockIsMaximized = false;
let mockZoomPreference: 'auto' | number = 'auto';
let mockZoomShortcuts = true;
let mockPinchZoom = true;
type NumberReservation = {
  id: string;
  kind: DocumentNumberKind;
  number: string;
  counterValue: number;
  status: 'reserved' | 'released' | 'finalized';
  documentId: string | null;
};
const numberReservations = new Map<string, NumberReservation>();
const documentNumberingPorts: SyncDocumentNumberingPorts<AppSettings> = {
  tx: {
    inTransaction<TResult>(work: () => TResult): TResult {
      return work();
    },
  },
  getSettings: () => settings,
  saveSettings: (nextSettings) => {
    settings = structuredClone(nextSettings);
  },
  createReservation: (reservation) => {
    numberReservations.set(reservation.id, { ...reservation });
  },
  getReservationById: (reservationId) => {
    const reservation = numberReservations.get(reservationId);
    return reservation ? { ...reservation } : null;
  },
  updateReservation: (reservation) => {
    numberReservations.set(reservation.id, { ...reservation });
  },
  isNumberTaken: (kind, number) => {
    const entityTaken = kind === 'customer'
      ? clients.some((client) => client.customerNumber === number)
      : (kind === 'invoice' ? invoices : offers).some((document) => document.number === number);
    if (entityTaken) {
      return true;
    }
    return [...numberReservations.values()].some(
      (reservation) =>
        reservation.kind === kind &&
        reservation.number === number &&
        reservation.status !== 'released',
    );
  },
  generateReservationId: () => Math.random().toString(36).slice(2),
};

const reserveNumber = (kind: DocumentNumberKind): { reservationId: string; number: string } => {
  return reserveDocumentNumber(documentNumberingPorts, kind);
};

const releaseNumber = (reservationId: string): { ok: true } => {
  return releaseDocumentNumber(documentNumberingPorts, reservationId);
};

const finalizeNumber = (reservationId: string, documentId: string): { ok: true } => {
  return finalizeDocumentNumber(documentNumberingPorts, reservationId, documentId);
};

const defaultProjectPorts: SyncDefaultProjectPorts<Project & { clientId: string }> = {
  tx: {
    inTransaction<TResult>(work: () => TResult): TResult {
      return work();
    },
  },
  getActiveDefaultProjectForClient: (clientId) => {
    const project = projects.find((entry) => entry.clientId === clientId && entry.name === 'Allgemein' && !entry.archivedAt);
    return project ? project as Project & { clientId: string } : null;
  },
  listProjectCodesByPrefix: (prefix) => {
    return projects
      .map((project) => project.code)
      .filter((code): code is string => typeof code === 'string' && code.startsWith(prefix));
  },
  saveProject: (project) => {
    const saved = structuredClone(project);
    projects.unshift(saved);
    return saved;
  },
};

const ensureDefaultProject = (clientId: string): Project => {
  return ensureDefaultProjectForClientDomain(defaultProjectPorts, {
    clientId,
    createProjectId: () => `p_${Math.random().toString(36).slice(2)}`,
  }).project;
};

for (const client of clients) {
  ensureDefaultProject(client.id);
}

const offers: Invoice[] = [
  {
    id: 'o1',
    clientId: 'c1',
    clientNumber: 'KD-0001',
    number: 'ANG-2023-082',
    client: 'Musterfirma GmbH',
    clientEmail: 'info@muster.de',
    date: '2023-11-01',
    dueDate: '2023-11-15',
    amount: 5200.0,
    status: 'open',
    items: [{ description: 'Projektumfang Phase 1', quantity: 1, price: 5200, total: 5200 }],
    payments: [],
    history: [],
  },
  {
    id: 'o2',
    clientId: 'c2',
    clientNumber: 'KD-0002',
    number: 'ANG-2023-083',
    client: 'StartUp Berlin AG',
    clientEmail: 'hello@startup.io',
    date: '2023-11-03',
    dueDate: '2023-11-17',
    amount: 1850.0,
    status: 'draft',
    items: [{ description: 'Workshop Konzept', quantity: 1, price: 1850, total: 1850 }],
    payments: [],
    history: [],
  },
];

const mockDunningHistory = new Map<string, Array<{
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  dunningLevel: number;
  daysOverdue: number;
  feeApplied: number;
  emailSent: boolean;
  emailLogId?: string;
  processedAt: string;
  createdAt: string;
}>>();

const getInvoiceById = (id: string): Invoice | undefined => invoices.find((inv) => inv.id === id);

const recomputeInvoicePaymentState = (invoice: Invoice): void => {
  const paid = (invoice.payments ?? []).reduce((sum, p) => sum + Math.abs(Number(p.amount) || 0), 0);
  if (paid >= invoice.amount && invoice.amount > 0) {
    invoice.status = 'paid';
  } else if (invoice.status !== 'draft' && invoice.status !== 'cancelled') {
    invoice.status = 'open';
  }
};

const toIsoDate = (d: Date): string => d.toISOString().slice(0, 10);

const daysBetween = (from: string, to: string): number => {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((b - a) / (24 * 60 * 60 * 1000));
};

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

const normalizeInvoiceTaxData = (doc: Invoice): Invoice => {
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

const invoke = async <K extends IpcRouteKey>(key: K, args: IpcInput<K>): Promise<IpcResult<K>> => {
  switch (key) {
    case 'invoices:list':
      return structuredClone(invoices) as IpcResult<K>;
    case 'invoices:upsert': {
      const { invoice } = args as IpcArgs<'invoices:upsert'>;
      const normalized = normalizeInvoiceTaxData(structuredClone(invoice) as Invoice);
      delete normalized.numberReservationId;
      const idx = invoices.findIndex((i) => i.id === normalized.id);
      if (idx >= 0) invoices[idx] = normalized;
      else invoices.unshift(normalized);
      return structuredClone(normalized) as IpcResult<K>;
    }
    case 'invoices:delete': {
      const { id } = args as IpcArgs<'invoices:delete'>;
      const idx = invoices.findIndex((i) => i.id === id);
      if (idx >= 0 && invoices[idx]!.status !== 'draft') {
        throw new Error('Ausgestellte Rechnungen können nicht gelöscht werden. Bitte stornieren.');
      }
      if (idx >= 0) invoices.splice(idx, 1);
      return { ok: true } as IpcResult<K>;
    }
    case 'einvoice:exportXRechnung':
    case 'pdf:saveAs':
      return { path: null } as IpcResult<K>;
    case 'pdf:open':
      return { ok: true } as IpcResult<K>;
    case 'security:getStatus':
      // No local data folder in the demo: encryption is not available.
      return { supported: false, encrypted: false, locked: false, askOnStart: false } as IpcResult<K>;
    case 'security:unlock':
    case 'security:changePassword':
    case 'security:setAskOnStart':
      return { ok: false, error: 'Im Demo-Modus nicht verfügbar' } as IpcResult<K>;
    case 'security:enable':
      return { ok: false, restarting: false, error: 'Im Demo-Modus nicht verfügbar' } as IpcResult<K>;
    case 'invoices:cancel': {
      const { id } = args as IpcArgs<'invoices:cancel'>;
      const idx = invoices.findIndex((i) => i.id === id);
      if (idx < 0) throw new Error('Rechnung nicht gefunden.');
      const original = invoices[idx]!;
      assertCorrectable(original, 'cancellation');
      const reservation = reserveNumber('invoice');
      const cancellation = normalizeInvoiceTaxData(
        buildCorrectionDocument(structuredClone(original), {
          kind: 'cancellation',
          id: `storno-${Date.now()}`,
          number: reservation.number,
          date: toIsoDate(new Date()),
        }),
      );
      delete cancellation.numberReservationId;
      finalizeNumber(reservation.reservationId, cancellation.id);
      invoices[idx] = { ...original, status: 'cancelled' };
      invoices.unshift(cancellation);
      return structuredClone({ cancellation, original: invoices[idx + 1] }) as IpcResult<K>;
    }

    case 'offers:list':
      return structuredClone(offers) as IpcResult<K>;
    case 'offers:upsert': {
      const { offer } = args as IpcArgs<'offers:upsert'>;
      const normalized = normalizeInvoiceTaxData(structuredClone(offer) as Invoice);
      delete normalized.numberReservationId;
      const idx = offers.findIndex((o) => o.id === normalized.id);
      if (idx >= 0) offers[idx] = normalized;
      else offers.unshift(normalized);
      return structuredClone(normalized) as IpcResult<K>;
    }
    case 'offers:delete': {
      const { id } = args as IpcArgs<'offers:delete'>;
      const idx = offers.findIndex((o) => o.id === id);
      if (idx >= 0) offers.splice(idx, 1);
      return { ok: true } as IpcResult<K>;
    }

    case 'clients:list':
      return structuredClone(clients) as IpcResult<K>;
    case 'clients:upsert': {
      const { client } = args as IpcArgs<'clients:upsert'>;
      const normalized = structuredClone(client) as Client;
      const existingCustomerNumber = clients.find((currentClient) => currentClient.id === normalized.id)?.customerNumber ?? '';
      const prepared = prepareClientForUpsert(normalized, {
        existingCustomerNumber,
        customerNumberExists: (customerNumber: string) => {
          return clients.some((currentClient) => currentClient.id !== normalized.id && currentClient.customerNumber === customerNumber);
        },
        reserveCustomerNumber: () => reserveNumber('customer'),
      });
      const { customerNumberReservationId, ...storedClient } = prepared;
      if (customerNumberReservationId) {
        finalizeNumber(customerNumberReservationId, normalized.id);
      }
      const idx = clients.findIndex((c) => c.id === normalized.id);
      if (idx >= 0) clients[idx] = storedClient;
      else clients.unshift(storedClient);
      return structuredClone(storedClient) as IpcResult<K>;
    }
    case 'clients:delete': {
      const { id } = args as IpcArgs<'clients:delete'>;
      const idx = clients.findIndex((c) => c.id === id);
      if (idx >= 0) clients.splice(idx, 1);
      for (let i = projects.length - 1; i >= 0; i--) {
        if (projects[i]!.clientId === id) projects.splice(i, 1);
      }
      return { ok: true } as IpcResult<K>;
    }

    case 'projects:list': {
      const { clientId, includeArchived } = args as IpcArgs<'projects:list'>;
      const list = clientId ? projects.filter((p) => p.clientId === clientId) : projects;
      const filtered = includeArchived ? list : list.filter((p) => !p.archivedAt);
      return structuredClone(filtered) as IpcResult<K>;
    }
    case 'projects:get': {
      const { id } = args as IpcArgs<'projects:get'>;
      return structuredClone(projects.find((p) => p.id === id) ?? null) as IpcResult<K>;
    }
    case 'projects:upsert': {
      const { project } = args as IpcArgs<'projects:upsert'>;
      const idx = projects.findIndex((p) => p.id === project.id);
      if (idx >= 0) projects[idx] = project as any;
      else projects.unshift(project as any);
      return structuredClone(project) as IpcResult<K>;
    }
    case 'projects:archive': {
      const { id } = args as IpcArgs<'projects:archive'>;
      const idx = projects.findIndex((p) => p.id === id);
      if (idx < 0) throw new Error('Project not found');
      projects[idx] = { ...projects[idx]!, archivedAt: new Date().toISOString() };
      return structuredClone(projects[idx]!) as IpcResult<K>;
    }

    case 'articles:list':
      return structuredClone(articles) as IpcResult<K>;
    case 'articles:upsert': {
      const { article } = args as IpcArgs<'articles:upsert'>;
      const idx = articles.findIndex((a) => a.id === article.id);
      if (idx >= 0) articles[idx] = article as any;
      else articles.unshift(article as any);
      return structuredClone(article) as IpcResult<K>;
    }
    case 'articles:delete': {
      const { id } = args as IpcArgs<'articles:delete'>;
      const idx = articles.findIndex((a) => a.id === id);
      if (idx >= 0) articles.splice(idx, 1);
      return { ok: true } as IpcResult<K>;
    }

    case 'recurring:list':
      return structuredClone(recurringProfiles) as IpcResult<K>;
    case 'recurring:upsert': {
      const { profile } = args as IpcArgs<'recurring:upsert'>;
      const idx = recurringProfiles.findIndex((p) => p.id === profile.id);
      if (idx >= 0) recurringProfiles[idx] = profile as any;
      else recurringProfiles.unshift(profile as any);
      return structuredClone(profile) as IpcResult<K>;
    }
    case 'recurring:delete': {
      const { id } = args as IpcArgs<'recurring:delete'>;
      const idx = recurringProfiles.findIndex((p) => p.id === id);
      if (idx >= 0) recurringProfiles.splice(idx, 1);
      return { ok: true } as IpcResult<K>;
    }
    case 'recurring:manualRun':
      return {
        success: true,
        result: { generated: 0, deactivated: 0, errors: [] },
      } as IpcResult<K>;

    case 'settings:get':
      return structuredClone(settings) as IpcResult<K>;
    case 'settings:set': {
      const { settings: next } = args as IpcArgs<'settings:set'>;
      settings = structuredClone(next) as any;
      return { ok: true } as IpcResult<K>;
    }

    case 'numbers:reserve': {
      const { kind } = args as IpcArgs<'numbers:reserve'>;
      return reserveNumber(kind) as IpcResult<K>;
    }
    case 'numbers:release': {
      const { reservationId } = args as IpcArgs<'numbers:release'>;
      return releaseNumber(reservationId) as IpcResult<K>;
    }
    case 'numbers:finalize': {
      const { reservationId, documentId } = args as IpcArgs<'numbers:finalize'>;
      return finalizeNumber(reservationId, documentId) as IpcResult<K>;
    }

    case 'documents:createFromClient': {
      const { kind, clientId } = args as IpcArgs<'documents:createFromClient'>;
      const client = clients.find((c) => c.id === clientId);
      if (!client) throw new Error('Client not found');

      const defaultProject = ensureDefaultProject(clientId);

      const today = new Date().toISOString().split('T')[0];
      const billingAddress = chooseDefaultBillingAddress(client.addresses ?? []) ?? client.addresses?.[0] ?? null;
      const shippingAddress =
        (client.addresses ?? []).find((a: any) => a.isDefaultShipping) ?? billingAddress ?? null;
      const billingEmail = chooseDefaultBillingEmail(client.emails ?? []) ?? client.emails?.[0] ?? null;
      const numberReservation = reserveNumber(kind === 'offer' ? 'offer' : 'invoice');

      const doc: Invoice = {
        id: Math.random().toString(36).substr(2, 9),
        clientId,
        clientNumber: client.customerNumber,
        projectId: defaultProject.id,
        number: numberReservation.number,
        numberReservationId: numberReservation.reservationId,
        client: client.company,
        clientEmail: billingEmail?.email ?? client.email,
        clientAddress: billingAddress ? formatAddressMultiline(billingAddress) : client.address,
        billingAddressJson: billingAddress,
        shippingAddressJson: shippingAddress,
        taxMode: resolveInvoiceTaxMode(undefined, settings),
        date: today,
        dueDate: kind === 'offer' ? today : '',
        amount: 0,
        status: 'draft',
        items: [],
        payments: [],
        history: [],
      };

      return structuredClone(normalizeInvoiceTaxData(doc)) as IpcResult<K>;
    }
    case 'documents:convertOfferToInvoice': {
      const { offerId } = args as IpcArgs<'documents:convertOfferToInvoice'>;
      const offer = offers.find((o) => o.id === offerId);
      if (!offer) throw new Error('Offer not found');
      const reservation = reserveNumber('invoice');
      const invoice: Invoice = {
        ...structuredClone(offer),
        id: Math.random().toString(36).slice(2),
        number: reservation.number,
        numberReservationId: reservation.reservationId,
        status: 'open',
        history: [
          {
            date: toIsoDate(new Date()),
            action: `Erstellt aus Angebot ${offer.number}`,
          },
          ...(offer.history ?? []),
        ],
      };
      const normalized = normalizeInvoiceTaxData(invoice);
      invoices.unshift(normalized);
      finalizeNumber(reservation.reservationId, invoice.id);
      return structuredClone(normalized) as IpcResult<K>;
    }

    case 'templates:list': {
      const { kind } = args as IpcArgs<'templates:list'>;
      const list = kind ? templates.filter((t) => t.kind === kind) : templates;
      return structuredClone(list) as IpcResult<K>;
    }
    case 'templates:active': {
      const { kind } = args as IpcArgs<'templates:active'>;
      const id = kind === 'invoice' ? activeTemplateIds.invoice : activeTemplateIds.offer;
      if (!id) return null as IpcResult<K>;
      return structuredClone(templates.find((t) => t.id === id) ?? null) as IpcResult<K>;
    }
    case 'templates:upsert': {
      const { template } = args as IpcArgs<'templates:upsert'>;
      const idx = templates.findIndex((t) => t.id === template.id);
      const next: DocumentTemplate = {
        ...template,
        elements: template.elements as InvoiceElement[],
        createdAt: idx >= 0 ? templates[idx]!.createdAt : now,
        updatedAt: new Date().toISOString(),
      };
      if (idx >= 0) templates[idx] = next;
      else templates.unshift(next);
      return structuredClone(next) as IpcResult<K>;
    }
    case 'templates:delete': {
      const { id } = args as IpcArgs<'templates:delete'>;
      const idx = templates.findIndex((t) => t.id === id);
      if (idx >= 0) templates.splice(idx, 1);
      if (activeTemplateIds.invoice === id) activeTemplateIds.invoice = null;
      if (activeTemplateIds.offer === id) activeTemplateIds.offer = null;
      return { ok: true } as IpcResult<K>;
    }
    case 'templates:setActive': {
      const { kind, templateId } = args as IpcArgs<'templates:setActive'>;
      if (kind === 'invoice') activeTemplateIds.invoice = templateId;
      else activeTemplateIds.offer = templateId;
      return { ok: true } as IpcResult<K>;
    }

    case 'audit:verify':
      return { ok: true, errors: [], count: 0, headHash: null } as IpcResult<K>;
    case 'audit:exportCsv':
      return '\uFEFFsequence,ts,entity_type,entity_id,action,reason,prev_hash,hash,actor,before_json,after_json\n' as IpcResult<K>;
    case 'pdf:export': {
      const { kind, id } = args as IpcArgs<'pdf:export'>;
      return { path: `mock://pdf/${kind}/${id}.pdf` } as IpcResult<K>;
    }
    case 'portal:health':
      return { ok: true, ts: new Date().toISOString() } as IpcResult<K>;
    case 'portal:publishOffer':
      return {
        ok: true,
        token: 'mock-offer-token-1234567890',
        publicUrl: `${settings.portal.baseUrl.replace(/\/+$/, '')}/offers/mock-offer-token-1234567890`,
      } as IpcResult<K>;
    case 'portal:publishInvoice':
      return {
        ok: true,
        token: 'mock-invoice-token-1234567890',
        publicUrl: `${settings.portal.baseUrl.replace(/\/+$/, '')}/invoices/mock-invoice-token-1234567890`,
      } as IpcResult<K>;
    case 'portal:syncOfferStatus':
      return { ok: true, decision: null, updated: false } as IpcResult<K>;
    case 'portal:createCustomerAccessLink':
    case 'portal:rotateCustomerAccessLink': {
      const { customerRef } = args as IpcArgs<'portal:createCustomerAccessLink'>;
      const token = `mock-customer-${customerRef.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)}-token`;
      return {
        ok: true,
        token,
        publicUrl: `${settings.portal.baseUrl.replace(/\/+$/, '')}/customers/${token}`,
        expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
      } as IpcResult<K>;
    }

    case 'secrets:get': {
      const { key } = args as IpcArgs<'secrets:get'>;
      return (mockSecrets.get(key) ?? null) as IpcResult<K>;
    }
    case 'secrets:set': {
      const { key, value } = args as IpcArgs<'secrets:set'>;
      mockSecrets.set(key, value);
      return undefined as IpcResult<K>;
    }
    case 'secrets:delete': {
      const { key } = args as IpcArgs<'secrets:delete'>;
      return mockSecrets.delete(key) as IpcResult<K>;
    }
    case 'secrets:has': {
      const { key } = args as IpcArgs<'secrets:has'>;
      return mockSecrets.has(key) as IpcResult<K>;
    }

    case 'db:backup':
    case 'db:backupTo':
      return { path: 'mock://backup/billme-demo.sqlite' } as IpcResult<K>;
    case 'db:restore':
      return { ok: true, verification: { ok: true, errors: [], count: 0, headHash: null } } as IpcResult<K>;

    case 'backup:runNow':
      return {
        ok: true,
        at: new Date().toISOString(),
        path: 'mock://backup/billme-demo.sqlite',
        offsite: 'skipped',
      } as IpcResult<K>;
    case 'backup:testTarget':
      return { ok: true } as IpcResult<K>;

    case 'shell:openPath':
    case 'shell:openExportsDir':
    case 'shell:openExternal':
      return { ok: true } as IpcResult<K>;

    case 'storage:getStatus':
      // The mock/demo backend has no local data folder: the UI hides the feature.
      return {
        supported: false,
        dataDir: '',
        defaultDir: '',
        configured: true,
        isDefault: true,
      } as IpcResult<K>;
    case 'storage:inspect':
      return {
        targetDir: '',
        isCurrent: false,
        writable: false,
        hasDatabase: false,
        backups: [],
        error: 'Im Demo-Modus nicht verfügbar',
      } as IpcResult<K>;
    case 'storage:relocate':
    case 'storage:restoreBackup':
      return { ok: false, restarting: false, error: 'Im Demo-Modus nicht verfügbar' } as IpcResult<K>;
    case 'storage:inspectBackup':
      return {
        path: '',
        sizeBytes: 0,
        modifiedAt: '',
        isBillme: false,
        companyName: null,
        clients: 0,
        invoices: 0,
        offers: 0,
        lastActivity: null,
        encrypted: false,
        error: 'Im Demo-Modus nicht verfügbar',
      } as IpcResult<K>;
    case 'storage:keepCurrent':
    case 'storage:openDataDir':
      return { ok: true } as IpcResult<K>;

    case 'dialog:pickDirectory':
    case 'dialog:pickFile':
    case 'dialog:pickSaveFile':
      return { path: null } as IpcResult<K>;

    case 'email:send': {
      const payload = args as IpcArgs<'email:send'>;
      const doc = payload.documentType === 'invoice'
        ? invoices.find((inv) => inv.id === payload.documentId)
        : offers.find((off) => off.id === payload.documentId);
      if (!doc) return { success: false, error: 'Document not found' } as IpcResult<K>;
      doc.history = [
        {
          date: toIsoDate(new Date()),
          action: `Per E-Mail gesendet an ${payload.recipientEmail}`,
        },
        ...(doc.history ?? []),
      ];
      return {
        success: true,
        messageId: `mock-msg-${Math.random().toString(36).slice(2)}`,
      } as IpcResult<K>;
    }

    case 'email:testConfig': {
      const payload = args as IpcArgs<'email:testConfig'>;
      if (payload.provider === 'smtp' && (!payload.smtpHost || !payload.smtpUser)) {
        return { success: false, error: 'SMTP-Konfiguration unvollständig' } as IpcResult<K>;
      }
      if (payload.provider === 'resend' && !payload.resendApiKey) {
        return { success: false, error: 'Resend API-Key fehlt' } as IpcResult<K>;
      }
      return { success: true, messageId: 'mock-email-config-ok' } as IpcResult<K>;
    }

    case 'dunning:manualRun': {
      const today = toIsoDate(new Date());
      let processed = 0;
      let feesApplied = 0;
      for (const invoice of invoices) {
        if (!invoice.dueDate || invoice.status === 'paid' || invoice.status === 'draft' || invoice.status === 'cancelled') continue;
        const daysOverdue = daysBetween(invoice.dueDate, today);
        if (daysOverdue <= 0) continue;
        const levels = (settings.dunning.levels ?? []).filter((l) => l.enabled).sort((a, b) => a.daysAfterDueDate - b.daysAfterDueDate);
        const target = levels.filter((l) => daysOverdue >= l.daysAfterDueDate).at(-1);
        if (!target) continue;
        const current = invoice.dunningLevel ?? 0;
        if (target.id <= current) continue;
        invoice.dunningLevel = target.id;
        invoice.status = 'overdue';
        const nowIso = new Date().toISOString();
        const history = mockDunningHistory.get(invoice.id) ?? [];
        history.unshift({
          id: `du_${Math.random().toString(36).slice(2)}`,
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          dunningLevel: target.id,
          daysOverdue,
          feeApplied: target.fee,
          emailSent: true,
          processedAt: nowIso,
          createdAt: nowIso,
        });
        mockDunningHistory.set(invoice.id, history);
        processed += 1;
        feesApplied += target.fee;
      }
      return {
        success: true,
        result: {
          processedInvoices: processed,
          emailsSent: processed,
          feesApplied,
          errors: [],
        },
      } as IpcResult<K>;
    }

    case 'dunning:getInvoiceStatus': {
      const { invoiceId } = args as IpcArgs<'dunning:getInvoiceStatus'>;
      const invoice = getInvoiceById(invoiceId);
      if (!invoice) throw new Error('Invoice not found');
      const today = toIsoDate(new Date());
      const daysOverdue = invoice.dueDate ? Math.max(0, daysBetween(invoice.dueDate, today)) : 0;
      const history = mockDunningHistory.get(invoice.id) ?? [];
      return {
        currentLevel: invoice.dunningLevel ?? 0,
        daysOverdue,
        lastReminderSent: history[0]?.processedAt,
        totalFeesApplied: history.reduce((sum, entry) => sum + entry.feeApplied, 0),
        history,
      } as IpcResult<K>;
    }

    case 'window:minimize':
      return { ok: true } as IpcResult<K>;
    case 'window:toggleMaximize':
      mockIsMaximized = !mockIsMaximized;
      return { ok: true } as IpcResult<K>;
    case 'window:close':
      return { ok: true } as IpcResult<K>;
    case 'window:isMaximized':
      return { isMaximized: mockIsMaximized } as IpcResult<K>;
    case 'window:getZoom':
    case 'window:setZoom':
    case 'window:setZoomShortcuts':
    case 'window:setPinchZoom': {
      if (key === 'window:setZoom') mockZoomPreference = (args as { preference: 'auto' | number }).preference;
      if (key === 'window:setZoomShortcuts') mockZoomShortcuts = (args as { enabled: boolean }).enabled;
      if (key === 'window:setPinchZoom') mockPinchZoom = (args as { enabled: boolean }).enabled;
      return {
        preference: mockZoomPreference,
        factor: typeof mockZoomPreference === 'number' ? mockZoomPreference : 1,
        autoFactor: 1,
        shortcuts: mockZoomShortcuts,
        pinch: mockPinchZoom,
      } as IpcResult<K>;
    }

    case 'updater:getStatus':
    case 'updater:checkNow':
      return { status: 'idle' as const, supported: false } as IpcResult<K>;
    case 'updater:downloadUpdate':
      return { ok: true } as IpcResult<K>;
    case 'updater:quitAndInstall':
      return { ok: true } as IpcResult<K>;

    default:
      throw new Error(`Unsupported IPC route in mock backend: ${String(key)}`);
  }
};

  return invoke;
};
