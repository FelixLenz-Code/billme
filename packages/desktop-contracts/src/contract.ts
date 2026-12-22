import { z } from 'zod';
import {
  deleteByIdSchema,
  listTemplatesParamsSchema,
  setActiveTemplatePayloadSchema,
  setSettingsPayloadSchema,
  templateKindSchema,
  templateSchema,
  upsertAccountPayloadSchema,
  upsertArticlePayloadSchema,
  upsertClientPayloadSchema,
  financeImportCommitSchema,
  financeImportPreviewSchema,
  csvMappingSchema,
  upsertOfferPayloadSchema,
  upsertPayloadSchema,
  upsertRecurringPayloadSchema,
  upsertTemplatePayloadSchema,
  invoiceSchema,
  projectSchema,
  clientSchema,
  articleSchema,
  accountSchema,
  recurringProfileSchema,
  appSettingsSchema,
  eurGetReportArgsSchema,
  eurReportResultSchema,
  eurListItemsArgsSchema,
  eurListItemSchema,
  eurUpsertClassificationArgsSchema,
  eurClassificationSchema,
  eurExportCsvArgsSchema,
  eurExportPdfArgsSchema,
  eurExportPdfResultSchema,
  eurRuleSchema,
  eurListRulesArgsSchema,
  eurUpsertRuleArgsSchema,
  eurDeleteRuleArgsSchema,
} from './schemas';

const okSchema = z.object({ ok: z.literal(true) });
const windowMaximizedStateSchema = z.object({
  isMaximized: z.boolean(),
});
// UI zoom: 'auto' fits the layout to the screen (display scaling), a number is fixed.
const windowZoomPreferenceSchema = z.union([z.literal('auto'), z.number().min(0.5).max(2)]);
const windowZoomStateSchema = z.object({
  preference: windowZoomPreferenceSchema,
  // Zoom factor in effect now.
  factor: z.number(),
  // Factor 'auto' would use on the window's current screen.
  autoFactor: z.number(),
  // Ctrl + / Ctrl − / Ctrl 0 and Ctrl + mouse wheel zoom the app.
  shortcuts: z.boolean().default(true),
  // Two-finger pinch on the touchpad magnifies the view.
  pinch: z.boolean().default(true),
});
const updateStatusSchema = z.object({
  status: z.enum(['idle', 'checking', 'available', 'downloading', 'downloaded', 'error']),
  version: z.string().optional(),
  error: z.string().optional(),
  progress: z.number().optional(),
  // Version of the running app.
  currentVersion: z.string().optional(),
  // false when updates cannot be installed (dev build, not started as AppImage).
  supported: z.boolean().optional(),
  // ISO timestamp of the last completed check.
  lastChecked: z.string().optional(),
});

const deleteWithReasonSchema = z.object({
  id: z.string().min(1),
  reason: z.string().min(1),
});

const createFromClientSchema = z.object({
  kind: z.enum(['invoice', 'offer']),
  clientId: z.string().min(1),
});

const numberKindSchema = z.enum(['invoice', 'offer', 'customer']);
const numbersReserveArgsSchema = z.object({
  kind: numberKindSchema,
});
const numbersReserveResultSchema = z.object({
  reservationId: z.string().min(1),
  number: z.string().min(1),
});
const numbersReleaseArgsSchema = z.object({
  reservationId: z.string().min(1),
});
const numbersFinalizeArgsSchema = z.object({
  reservationId: z.string().min(1),
  documentId: z.string().min(1),
});

const convertOfferToInvoiceSchema = z.object({
  offerId: z.string().min(1),
});

const sendEmailSchema = z.object({
  documentType: z.enum(['invoice', 'offer']),
  documentId: z.string().min(1),
  recipientEmail: z.string().email(),
  recipientName: z.string().min(1),
  subject: z.string().min(1),
  bodyText: z.string().min(1),
});

const sendEmailResultSchema = z.object({
  success: z.boolean(),
  messageId: z.string().optional(),
  error: z.string().optional(),
});

const testEmailConfigSchema = z.object({
  provider: z.enum(['smtp', 'resend']),
  smtpHost: z.string().optional(),
  smtpPort: z.number().optional(),
  smtpSecure: z.boolean().optional(),
  smtpUser: z.string().optional(),
  smtpPassword: z.string().optional(),
  resendApiKey: z.string().optional(),
});

const transactionSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  date: z.string(),
  amount: z.number(),
  type: z.enum(['income', 'expense']),
  counterparty: z.string(),
  purpose: z.string(),
  linkedInvoiceId: z.string().optional(),
  status: z.enum(['pending', 'booked']),
  dedupHash: z.string().optional(),
  importBatchId: z.string().optional(),
});

const invoiceMatchSuggestionSchema = z.object({
  invoice: invoiceSchema,
  confidence: z.enum(['high', 'medium', 'low']),
  matchReasons: z.array(z.string()),
  amountDiff: z.number(),
});

const findMatchesForTransactionSchema = z.object({
  transactionId: z.string().min(1),
});

const findMatchesResultSchema = z.object({
  transaction: transactionSchema,
  suggestions: z.array(invoiceMatchSuggestionSchema),
});

const linkTransactionSchema = z.object({
  transactionId: z.string().min(1),
  invoiceId: z.string().min(1),
});

const linkTransactionResultSchema = z.object({
  success: z.boolean(),
  invoice: invoiceSchema.optional(),
});

const unlinkTransactionSchema = z.object({
  transactionId: z.string().min(1),
});

const listTransactionsFiltersSchema = z.object({
  accountId: z.string().optional(),
  type: z.enum(['income', 'expense']).optional(),
  linkedOnly: z.boolean().optional(),
  unlinkedOnly: z.boolean().optional(),
});

const dunningRunResultSchema = z.object({
  success: z.boolean(),
  result: z
    .object({
      processedInvoices: z.number(),
      emailsSent: z.number(),
      feesApplied: z.number(),
      errors: z.array(
        z.object({
          invoiceNumber: z.string(),
          error: z.string(),
        }),
      ),
    })
    .optional(),
  error: z.string().optional(),
});

const invoiceDunningStatusSchema = z.object({
  invoiceId: z.string().min(1),
});

const dunningHistoryEntrySchema = z.object({
  id: z.string(),
  invoiceId: z.string(),
  invoiceNumber: z.string(),
  dunningLevel: z.number(),
  daysOverdue: z.number(),
  feeApplied: z.number(),
  emailSent: z.boolean(),
  emailLogId: z.string().optional(),
  processedAt: z.string(),
  createdAt: z.string(),
});

const invoiceDunningStatusResultSchema = z.object({
  currentLevel: z.number(),
  daysOverdue: z.number(),
  lastReminderSent: z.string().optional(),
  totalFeesApplied: z.number(),
  history: z.array(dunningHistoryEntrySchema),
});

const recurringManualRunResultSchema = z.object({
  success: z.boolean(),
  result: z
    .object({
      generated: z.number(),
      deactivated: z.number(),
      errors: z.array(
        z.object({
          profileName: z.string(),
          error: z.string(),
        }),
      ),
    })
    .optional(),
  error: z.string().optional(),
});

const projectsListArgsSchema = z.object({
  clientId: z.string().min(1).optional(),
  includeArchived: z.boolean().optional(),
});

const projectsGetArgsSchema = z.object({
  id: z.string().min(1),
});

const projectsUpsertArgsSchema = z.object({
  reason: z.string().min(1),
  project: projectSchema,
});

const getActiveTemplateParamsSchema = z.object({
  kind: templateKindSchema,
});

const auditVerifyResultSchema = z.object({
  ok: z.boolean(),
  errors: z.array(z.object({ sequence: z.number(), message: z.string() })),
  count: z.number(),
  headHash: z.string().nullable(),
});

const portalHealthArgsSchema = z.object({
  baseUrl: z.string().min(1),
});

const portalHealthResultSchema = z.object({
  ok: z.boolean(),
  ts: z.string(),
});

const portalPublishOfferArgsSchema = z.object({
  offerId: z.string().min(1),
  expiresAt: z.string().optional(),
});

const portalPublishInvoiceArgsSchema = z.object({
  invoiceId: z.string().min(1),
  expiresAt: z.string().optional(),
});

const portalPublishOfferResultSchema = z.object({
  ok: z.literal(true),
  token: z.string().min(16),
  publicUrl: z.string().min(1),
});

const portalDecisionSchema = z.object({
  decidedAt: z.string(),
  decision: z.enum(['accepted', 'declined']),
  acceptedName: z.string(),
  acceptedEmail: z.string(),
  decisionTextVersion: z.string(),
});

const portalSyncOfferStatusArgsSchema = z.object({
  offerId: z.string().min(1),
});

const portalSyncOfferStatusResultSchema = z.object({
  ok: z.literal(true),
  decision: portalDecisionSchema.nullable(),
  updated: z.boolean(),
});

const portalCustomerLinkArgsSchema = z.object({
  customerRef: z.string().min(1),
  customerLabel: z.string().optional(),
  expiresInDays: z.number().int().positive().max(365).optional(),
});

const portalCustomerLinkResultSchema = z.object({
  ok: z.literal(true),
  token: z.string().min(16),
  publicUrl: z.string().min(1),
  expiresAt: z.string().min(1),
});

const listImportBatchesArgsSchema = z.object({
  accountId: z.string().optional(),
  limit: z.number().int().positive().optional(),
});

const importBatchSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  profile: z.string(),
  fileName: z.string(),
  fileSha256: z.string(),
  mappingJson: z.unknown(),
  importedCount: z.number().int(),
  skippedCount: z.number().int(),
  errorCount: z.number().int(),
  createdAt: z.string(),
  rolledBackAt: z.string().optional(),
  rollbackReason: z.string().optional(),
});

const getImportBatchDetailsArgsSchema = z.object({
  batchId: z.string().min(1),
});

const importBatchDetailsSchema = z.object({
  batch: importBatchSchema,
  transactions: z.array(
    z.object({
      id: z.string(),
      date: z.string(),
      amount: z.number(),
      type: z.enum(['income', 'expense']),
      counterparty: z.string(),
      purpose: z.string(),
      linkedInvoiceId: z.string().optional(),
      status: z.enum(['pending', 'booked']),
    }),
  ),
  canRollback: z.boolean(),
  linkedInvoiceCount: z.number().int(),
});

const rollbackImportBatchArgsSchema = z.object({
  batchId: z.string().min(1),
  reason: z.string().min(1),
});

const rollbackImportBatchResultSchema = z.object({
  success: z.boolean(),
  deletedCount: z.number().int(),
});

const secretKeySchema = z.enum(['smtp.password', 'portal.apiKey', 'resend.apiKey', 'backup.webdavPassword']);

const secretGetSchema = z.object({ key: secretKeySchema });
const secretSetSchema = z.object({ key: secretKeySchema, value: z.string().min(1) });
const secretDeleteSchema = z.object({ key: secretKeySchema });
const secretHasSchema = z.object({ key: secretKeySchema });

const dbRestoreSchema = z.object({ path: z.string().min(1) });
const dbBackupToSchema = z.object({ path: z.string().min(1) });
const dbBackupResultSchema = z.object({ path: z.string().min(1) });
const dbRestoreResultSchema = z.object({ ok: z.boolean(), verification: auditVerifyResultSchema });

const backupRunNowResultSchema = z.object({
  ok: z.boolean(),
  at: z.string(),
  path: z.string().optional(),
  offsite: z.enum(['ok', 'failed', 'pending', 'skipped']).optional(),
  error: z.string().optional(),
});
const backupTestResultSchema = z.object({ ok: z.boolean(), error: z.string().optional() });

const pdfExportArgsSchema = z.object({
  kind: z.enum(['invoice', 'offer']),
  id: z.string().min(1),
});
const pdfExportResultSchema = z.object({
  path: z.string().min(1),
});

const shellOpenPathArgsSchema = z.object({
  path: z.string().min(1),
});
const shellOpenPathResultSchema = z.object({
  ok: z.literal(true),
});

const shellOpenExternalArgsSchema = z.object({
  url: z.string().min(1),
});
const shellOpenExternalResultSchema = z.object({
  ok: z.literal(true),
});

const dialogPickCsvArgsSchema = z.object({
  title: z.string().optional(),
});
const dialogPickCsvResultSchema = z.object({
  path: z.string().nullable(),
});

const dialogPickDirectoryArgsSchema = z.object({
  title: z.string().optional(),
});
const dialogPickDirectoryResultSchema = z.object({
  path: z.string().nullable(),
});

const dialogPickFileArgsSchema = z.object({
  title: z.string().optional(),
});
const dialogPickFileResultSchema = z.object({
  path: z.string().nullable(),
});

const dialogPickSaveFileArgsSchema = z.object({
  title: z.string().optional(),
  defaultName: z.string().optional(),
});
const dialogPickSaveFileResultSchema = z.object({
  path: z.string().nullable(),
});

const financeImportPreviewResultSchema = z.object({
  path: z.string(),
  fileName: z.string(),
  fileSha256: z.string(),
  delimiter: z.string(),
  headers: z.array(z.string()),
  profile: z.enum(['fints', 'paypal', 'stripe', 'generic']),
  suggestedMapping: csvMappingSchema,
  rows: z.array(
    z.object({
      rowIndex: z.number().int(),
      raw: z.record(z.string(), z.string()),
      parsed: z.object({
        date: z.string().optional(),
        amount: z.number().optional(),
        type: z.enum(['income', 'expense']).optional(),
        counterparty: z.string().optional(),
        purpose: z.string().optional(),
        status: z.enum(['pending', 'booked']).optional(),
        externalId: z.string().optional(),
        currency: z.string().optional(),
      }),
      errors: z.array(z.string()),
      dedupHash: z.string().optional(),
    }),
  ),
  stats: z.object({
    totalRows: z.number().int(),
    previewRows: z.number().int(),
    validRows: z.number().int(),
    errorRows: z.number().int(),
  }),
});

const financeImportCommitResultSchema = z.object({
  batchId: z.string(),
  imported: z.number().int(),
  skipped: z.number().int(),
  errors: z.array(z.object({ rowIndex: z.number().int(), message: z.string() })),
  fileSha256: z.string(),
});

// Data folder (database, backups, exports, logs). `supported: false` means the
// runtime (web / mock) has no local data folder and the UI hides the feature.
const storageStatusSchema = z.object({
  supported: z.boolean(),
  dataDir: z.string(),
  defaultDir: z.string(),
  configured: z.boolean(),
  isDefault: z.boolean(),
});
const storageInspectArgsSchema = z.object({
  path: z.string().min(1),
});
// What a Billme database (live DB or backup file) contains.
const storageDatabaseSummarySchema = z.object({
  path: z.string(),
  sizeBytes: z.number(),
  modifiedAt: z.string(),
  // false: readable SQLite file but not a Billme database (or unreadable).
  isBillme: z.boolean(),
  companyName: z.string().nullable(),
  clients: z.number().int(),
  invoices: z.number().int(),
  offers: z.number().int(),
  // Last audit log entry (last change made in Billme), if any.
  lastActivity: z.string().nullable(),
  // Encrypted with a password other than the current one (ask for it).
  encrypted: z.boolean().default(false),
  error: z.string().optional(),
});
const storageBackupFileSchema = z.object({
  path: z.string(),
  name: z.string(),
  sizeBytes: z.number(),
  modifiedAt: z.string(),
});
const storageInspectResultSchema = z.object({
  // Folder the data would actually live in (may be a "Billme" subfolder of the
  // picked folder when that one already contains unrelated files).
  targetDir: z.string(),
  isCurrent: z.boolean(),
  writable: z.boolean(),
  hasDatabase: z.boolean(),
  // Details of the database in targetDir (only when hasDatabase).
  database: storageDatabaseSummarySchema.optional(),
  // Backup files found in the folder and its backups/ subfolder, newest first.
  backups: z.array(storageBackupFileSchema).default([]),
  error: z.string().optional(),
});
const storageInspectBackupArgsSchema = z.object({
  path: z.string().min(1),
  // Password of an encrypted backup made with another password.
  password: z.string().optional(),
});
const storageRestoreBackupArgsSchema = z.object({
  backupPath: z.string().min(1),
  // Data folder to restore into; omitted = current data folder (its database
  // is replaced, a safety copy is kept in backups/).
  targetPath: z.string().min(1).optional(),
  backupPassword: z.string().optional(),
});
const storageRelocateArgsSchema = z.object({
  path: z.string().min(1),
  // move: copy current data to the target, verify, restart, then delete old files.
  // useExisting: switch to a Billme database that already exists in the target.
  mode: z.enum(['move', 'useExisting']),
});
const storageRelocateResultSchema = z.object({
  ok: z.boolean(),
  restarting: z.boolean(),
  error: z.string().optional(),
  // Restore: the backup is encrypted with another password.
  needsPassword: z.boolean().optional(),
});

export type RouteDef<Args extends z.ZodTypeAny, Result extends z.ZodTypeAny> = {
  channel: string;
  args: Args;
  result: Result;
};

export const ipcRoutes = {
  'invoices:list': {
    channel: 'invoices:list',
    args: z.undefined(),
    result: z.array(invoiceSchema),
  },
  'invoices:upsert': {
    channel: 'invoices:upsert',
    args: upsertPayloadSchema,
    result: invoiceSchema,
  },
  // Stornorechnung: creates the cancellation invoice and voids the original.
  'invoices:cancel': {
    channel: 'invoices:cancel',
    args: z.object({ id: z.string().min(1), reason: z.string().trim().min(1) }),
    result: z.object({ cancellation: invoiceSchema, original: invoiceSchema }),
  },
  // XRechnung 3.0 (CII) for an invoice, saved where the user chooses.
  'einvoice:exportXRechnung': {
    channel: 'einvoice:export-xrechnung',
    args: z.object({ id: z.string().min(1) }),
    result: z.object({ path: z.string().nullable() }),
  },
  'invoices:delete': {
    channel: 'invoices:delete',
    args: deleteWithReasonSchema,
    result: okSchema,
  },

  'offers:list': {
    channel: 'offers:list',
    args: z.undefined(),
    result: z.array(invoiceSchema),
  },
  'offers:upsert': {
    channel: 'offers:upsert',
    args: upsertOfferPayloadSchema,
    result: invoiceSchema,
  },
  'offers:delete': {
    channel: 'offers:delete',
    args: deleteWithReasonSchema,
    result: okSchema,
  },

  'clients:list': {
    channel: 'clients:list',
    args: z.undefined(),
    result: z.array(clientSchema),
  },
  'clients:upsert': {
    channel: 'clients:upsert',
    args: upsertClientPayloadSchema,
    result: clientSchema,
  },
  'clients:delete': {
    channel: 'clients:delete',
    args: deleteByIdSchema,
    result: okSchema,
  },

  'projects:list': {
    channel: 'projects:list',
    args: projectsListArgsSchema,
    result: z.array(projectSchema),
  },
  'projects:get': {
    channel: 'projects:get',
    args: projectsGetArgsSchema,
    result: projectSchema.nullable(),
  },
  'projects:upsert': {
    channel: 'projects:upsert',
    args: projectsUpsertArgsSchema,
    result: projectSchema,
  },
  'projects:archive': {
    channel: 'projects:archive',
    args: deleteWithReasonSchema,
    result: projectSchema,
  },

  'articles:list': {
    channel: 'articles:list',
    args: z.undefined(),
    result: z.array(articleSchema),
  },
  'articles:upsert': {
    channel: 'articles:upsert',
    args: upsertArticlePayloadSchema,
    result: articleSchema,
  },
  'articles:delete': {
    channel: 'articles:delete',
    args: deleteByIdSchema,
    result: okSchema,
  },


  'recurring:list': {
    channel: 'recurring:list',
    args: z.undefined(),
    result: z.array(recurringProfileSchema),
  },
  'recurring:upsert': {
    channel: 'recurring:upsert',
    args: upsertRecurringPayloadSchema,
    result: recurringProfileSchema,
  },
  'recurring:delete': {
    channel: 'recurring:delete',
    args: deleteByIdSchema,
    result: okSchema,
  },

  'settings:get': {
    channel: 'settings:get',
    args: z.undefined(),
    result: appSettingsSchema.nullable(),
  },
  'settings:set': {
    channel: 'settings:set',
    args: setSettingsPayloadSchema,
    result: okSchema,
  },

  'numbers:reserve': {
    channel: 'numbers:reserve',
    args: numbersReserveArgsSchema,
    result: numbersReserveResultSchema,
  },
  'numbers:release': {
    channel: 'numbers:release',
    args: numbersReleaseArgsSchema,
    result: okSchema,
  },
  'numbers:finalize': {
    channel: 'numbers:finalize',
    args: numbersFinalizeArgsSchema,
    result: okSchema,
  },

  'documents:createFromClient': {
    channel: 'documents:createFromClient',
    args: createFromClientSchema,
    result: invoiceSchema,
  },
  'documents:convertOfferToInvoice': {
    channel: 'documents:convertOfferToInvoice',
    args: convertOfferToInvoiceSchema,
    result: invoiceSchema,
  },

  'templates:list': {
    channel: 'templates:list',
    args: listTemplatesParamsSchema,
    result: z.array(templateSchema),
  },
  'templates:active': {
    channel: 'templates:active',
    args: getActiveTemplateParamsSchema,
    result: templateSchema.nullable(),
  },
  'templates:upsert': {
    channel: 'templates:upsert',
    args: upsertTemplatePayloadSchema,
    result: templateSchema,
  },
  'templates:delete': {
    channel: 'templates:delete',
    args: deleteByIdSchema,
    result: okSchema,
  },
  'templates:setActive': {
    channel: 'templates:setActive',
    args: setActiveTemplatePayloadSchema,
    result: okSchema,
  },

  'audit:verify': {
    channel: 'audit:verify',
    args: z.undefined(),
    result: auditVerifyResultSchema,
  },
  'audit:exportCsv': {
    channel: 'audit:exportCsv',
    args: z.undefined(),
    result: z.string(),
  },

  'pdf:export': {
    channel: 'pdf:export',
    args: pdfExportArgsSchema,
    result: pdfExportResultSchema,
  },
  // Opens a temporary (decrypted) viewer copy.
  'pdf:open': {
    channel: 'pdf:open',
    args: pdfExportArgsSchema,
    result: okSchema,
  },
  // Plaintext copy at a location chosen in a save dialog.
  'pdf:saveAs': {
    channel: 'pdf:save-as',
    args: pdfExportArgsSchema,
    result: z.object({ path: z.string().nullable() }),
  },

  // Encryption of the data folder (database, backups, PDFs).
  'security:getStatus': {
    channel: 'security:get-status',
    args: z.undefined(),
    result: z.object({
      supported: z.boolean(),
      encrypted: z.boolean(),
      locked: z.boolean(),
      askOnStart: z.boolean().default(false),
    }),
  },
  'security:unlock': {
    channel: 'security:unlock',
    args: z.object({ password: z.string().min(1), remember: z.boolean().default(true) }),
    result: z.object({ ok: z.boolean(), error: z.string().optional() }),
  },
  'security:enable': {
    channel: 'security:enable',
    args: z.object({ password: z.string().min(1), askOnStart: z.boolean().default(false) }),
    result: z.object({ ok: z.boolean(), restarting: z.boolean(), error: z.string().optional() }),
  },
  'security:setAskOnStart': {
    channel: 'security:set-ask-on-start',
    args: z.object({ enabled: z.boolean() }),
    result: z.object({ ok: z.boolean(), error: z.string().optional() }),
  },
  'security:changePassword': {
    channel: 'security:change-password',
    args: z.object({ current: z.string().min(1), next: z.string().min(1) }),
    result: z.object({ ok: z.boolean(), error: z.string().optional() }),
  },

  'window:minimize': {
    channel: 'window:minimize',
    args: z.undefined(),
    result: okSchema,
  },
  'window:toggleMaximize': {
    channel: 'window:toggle-maximize',
    args: z.undefined(),
    result: okSchema,
  },
  'window:close': {
    channel: 'window:close',
    args: z.undefined(),
    result: okSchema,
  },
  'window:isMaximized': {
    channel: 'window:is-maximized',
    args: z.undefined(),
    result: windowMaximizedStateSchema,
  },
  'window:getZoom': {
    channel: 'window:get-zoom',
    args: z.undefined(),
    result: windowZoomStateSchema,
  },
  'window:setZoom': {
    channel: 'window:set-zoom',
    args: z.object({ preference: windowZoomPreferenceSchema }),
    result: windowZoomStateSchema,
  },
  'window:setZoomShortcuts': {
    channel: 'window:set-zoom-shortcuts',
    args: z.object({ enabled: z.boolean() }),
    result: windowZoomStateSchema,
  },
  'window:setPinchZoom': {
    channel: 'window:set-pinch-zoom',
    args: z.object({ enabled: z.boolean() }),
    result: windowZoomStateSchema,
  },

  'shell:openPath': {
    channel: 'shell:openPath',
    args: shellOpenPathArgsSchema,
    result: shellOpenPathResultSchema,
  },
  'shell:openExportsDir': {
    channel: 'shell:openExportsDir',
    args: z.undefined(),
    result: shellOpenPathResultSchema,
  },
  'shell:openExternal': {
    channel: 'shell:openExternal',
    args: shellOpenExternalArgsSchema,
    result: shellOpenExternalResultSchema,
  },


  'dialog:pickDirectory': {
    channel: 'dialog:pickDirectory',
    args: dialogPickDirectoryArgsSchema,
    result: dialogPickDirectoryResultSchema,
  },

  'dialog:pickFile': {
    channel: 'dialog:pickFile',
    args: dialogPickFileArgsSchema,
    result: dialogPickFileResultSchema,
  },

  'dialog:pickSaveFile': {
    channel: 'dialog:pickSaveFile',
    args: dialogPickSaveFileArgsSchema,
    result: dialogPickSaveFileResultSchema,
  },



  'portal:health': {
    channel: 'portal:health',
    args: portalHealthArgsSchema,
    result: portalHealthResultSchema,
  },
  'portal:publishOffer': {
    channel: 'portal:publishOffer',
    args: portalPublishOfferArgsSchema,
    result: portalPublishOfferResultSchema,
  },
  'portal:publishInvoice': {
    channel: 'portal:publishInvoice',
    args: portalPublishInvoiceArgsSchema,
    result: portalPublishOfferResultSchema,
  },
  'portal:syncOfferStatus': {
    channel: 'portal:syncOfferStatus',
    args: portalSyncOfferStatusArgsSchema,
    result: portalSyncOfferStatusResultSchema,
  },
  'portal:createCustomerAccessLink': {
    channel: 'portal:createCustomerAccessLink',
    args: portalCustomerLinkArgsSchema,
    result: portalCustomerLinkResultSchema,
  },
  'portal:rotateCustomerAccessLink': {
    channel: 'portal:rotateCustomerAccessLink',
    args: portalCustomerLinkArgsSchema,
    result: portalCustomerLinkResultSchema,
  },

  'secrets:get': {
    channel: 'secrets:get',
    args: secretGetSchema,
    result: z.string().nullable(),
  },
  'secrets:set': {
    channel: 'secrets:set',
    args: secretSetSchema,
    result: z.void(),
  },
  'secrets:delete': {
    channel: 'secrets:delete',
    args: secretDeleteSchema,
    result: z.boolean(),
  },
  'secrets:has': {
    channel: 'secrets:has',
    args: secretHasSchema,
    result: z.boolean(),
  },

  'db:backup': {
    channel: 'db:backup',
    args: z.undefined(),
    result: dbBackupResultSchema,
  },
  'db:backupTo': {
    channel: 'db:backupTo',
    args: dbBackupToSchema,
    result: dbBackupResultSchema,
  },
  'backup:runNow': {
    channel: 'backup:runNow',
    args: z.undefined(),
    result: backupRunNowResultSchema,
  },
  'backup:testTarget': {
    channel: 'backup:testTarget',
    args: z.undefined(),
    result: backupTestResultSchema,
  },
  'db:restore': {
    channel: 'db:restore',
    args: dbRestoreSchema,
    result: dbRestoreResultSchema,
  },

  'email:send': {
    channel: 'email:send',
    args: sendEmailSchema,
    result: sendEmailResultSchema,
  },
  'email:testConfig': {
    channel: 'email:testConfig',
    args: testEmailConfigSchema,
    result: sendEmailResultSchema,
  },


  'dunning:manualRun': {
    channel: 'dunning:manualRun',
    args: z.undefined(),
    result: dunningRunResultSchema,
  },
  'dunning:getInvoiceStatus': {
    channel: 'dunning:getInvoiceStatus',
    args: invoiceDunningStatusSchema,
    result: invoiceDunningStatusResultSchema,
  },

  'recurring:manualRun': {
    channel: 'recurring:manualRun',
    args: z.undefined(),
    result: recurringManualRunResultSchema,
  },

  'updater:getStatus': {
    channel: 'updater:get-status',
    args: z.undefined(),
    result: updateStatusSchema,
  },
  'updater:checkNow': {
    channel: 'updater:check-now',
    args: z.undefined(),
    result: updateStatusSchema,
  },
  'updater:downloadUpdate': {
    channel: 'updater:download-update',
    args: z.undefined(),
    result: okSchema,
  },
  'updater:quitAndInstall': {
    channel: 'updater:quit-and-install',
    args: z.undefined(),
    result: okSchema,
  },

  'storage:getStatus': {
    channel: 'storage:get-status',
    args: z.undefined(),
    result: storageStatusSchema,
  },
  'storage:inspect': {
    channel: 'storage:inspect',
    args: storageInspectArgsSchema,
    result: storageInspectResultSchema,
  },
  'storage:keepCurrent': {
    channel: 'storage:keep-current',
    args: z.undefined(),
    result: okSchema,
  },
  'storage:relocate': {
    channel: 'storage:relocate',
    args: storageRelocateArgsSchema,
    result: storageRelocateResultSchema,
  },
  'storage:inspectBackup': {
    channel: 'storage:inspect-backup',
    args: storageInspectBackupArgsSchema,
    result: storageDatabaseSummarySchema,
  },
  'storage:restoreBackup': {
    channel: 'storage:restore-backup',
    args: storageRestoreBackupArgsSchema,
    result: storageRelocateResultSchema,
  },
  'storage:openDataDir': {
    channel: 'storage:open-data-dir',
    args: z.undefined(),
    result: okSchema,
  },
} as const satisfies Record<string, RouteDef<z.ZodTypeAny, z.ZodTypeAny>>;

export type IpcRouteKey = keyof typeof ipcRoutes;
// Output (post-parse) shape handlers receive after defaults/transforms are applied.
export type IpcArgs<K extends IpcRouteKey> = z.infer<(typeof ipcRoutes)[K]['args']>;
// Input shape callers provide: fields with schema defaults are optional here.
export type IpcInput<K extends IpcRouteKey> = z.input<(typeof ipcRoutes)[K]['args']>;
export type IpcResult<K extends IpcRouteKey> = z.infer<(typeof ipcRoutes)[K]['result']>;
