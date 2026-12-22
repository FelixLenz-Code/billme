import { DEFAULT_REVENUE_THRESHOLDS } from '../services/revenueAlerts';
import React, { useState } from 'react';
import {
  Building2, Landmark, FileDigit, Scale,
  Save, CheckCircle, HelpCircle, HardDrive, Megaphone, Globe, Tags, Plus, Trash2, AlertTriangle, Mail, Repeat,
  LayoutTemplate
} from 'lucide-react';
import { AppSettings, DunningLevel } from '../types';
import { MOCK_SETTINGS } from '../data/mockData';
import { ipc } from '../ipc/client';
import { DEFAULT_EMAIL_BODY, DEFAULT_EMAIL_SUBJECT, EMAIL_VARIABLES } from '../utils/emailTemplate';
import { useSetSettingsMutation, useSettingsQuery } from '../hooks/useSettings';
import { useQueryClient } from '@tanstack/react-query';
import { useBlocker, useNavigate } from '@tanstack/react-router';
import { v4 as uuidv4 } from 'uuid';
import { DunningResultModal } from './DunningResultModal';
import { DunningLevelPreviewModal } from './DunningLevelPreviewModal';
import { StorageLocationChooser } from './StorageLocationChooser';
import { UpdateSettingsCard } from './UpdateSettingsCard';
import { DisplayZoomCard } from './DisplayZoomCard';
import { TemplatesView } from './DashboardViews';
import { consumePendingSettingsTab, setTemplateEditorOrigin } from '../state/settingsNavigation';
import { EncryptionPanel } from './EncryptionPanel';
import { BackupRestorePanel } from './BackupRestorePanel';
import { useStorageStatusQuery } from '../hooks/useStorage';
import { isEqual, mergeEdits } from '../utils/mergeEdits';
import { NumberInput } from './NumberInput';
import { ToggleCard } from './ToggleCard';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';

type SettingsTab = 'company' | 'catalog' | 'finance' | 'numbers' | 'templates' | 'dunning' | 'legal' | 'portal' | 'system' | 'email';
const SETTINGS_TABS: readonly SettingsTab[] = ['company', 'catalog', 'finance', 'numbers', 'templates', 'dunning', 'legal', 'portal', 'system', 'email'];

const OFFSITE_LABELS: Record<string, string> = {
  ok: 'übertragen',
  failed: 'fehlgeschlagen',
  pending: 'ausstehend',
  skipped: 'übersprungen',
};

// Same rule as the settings schema: https, or http on this computer.
const isValidPortalUrl = (value: string): boolean => {
  if (!value.trim()) return true;
  try {
    const url = new URL(value.trim());
    const isLocal = ['localhost', '127.0.0.1', '::1'].includes(url.hostname.toLowerCase());
    return url.protocol === 'https:' || (url.protocol === 'http:' && isLocal);
  } catch {
    return false;
  }
};

const normalizeCategoryName = (value: string): string => value.trim();

export const SettingsView: React.FC = () => {
  const queryClient = useQueryClient();
  const { data: storageStatus } = useStorageStatusQuery();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    const pending = consumePendingSettingsTab();
    return SETTINGS_TABS.includes(pending as SettingsTab) ? (pending as SettingsTab) : 'company';
  });
  const { data: loadedSettings } = useSettingsQuery();
  const setSettingsMutation = useSetSettingsMutation();
  const [settings, setSettings] = useState<AppSettings>(loadedSettings ?? MOCK_SETTINGS);
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedVariable, setCopiedVariable] = useState<string | null>(null);
  const baseSettingsRef = React.useRef<AppSettings | null>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const dunningTextRefs = React.useRef<Array<HTMLTextAreaElement | null>>([]);
  const [auditResult, setAuditResult] = useState<
    { ok: boolean; count: number; errors: { sequence: number; message: string }[] } | null
  >(null);
  const [auditVerifying, setAuditVerifying] = useState(false);
  const [portalApiKey, setPortalApiKey] = useState('');
  const [portalApiKeyConfigured, setPortalApiKeyConfigured] = useState(false);
  const [portalApiKeyTouched, setPortalApiKeyTouched] = useState(false);
  const [portalTestStatus, setPortalTestStatus] = useState<string | null>(null);
  const [showDunningResult, setShowDunningResult] = useState(false);
  const [dunningResult, setDunningResult] = useState<{
    processedInvoices: number;
    emailsSent: number;
    feesApplied: number;
    errors: Array<{ invoiceNumber: string; error: string }>;
  } | null>(null);
  const [dunningRunning, setDunningRunning] = useState(false);
  const [smtpPassword, setSmtpPassword] = useState('');
  const [smtpPasswordConfigured, setSmtpPasswordConfigured] = useState(false);
  const [smtpPasswordTouched, setSmtpPasswordTouched] = useState(false);
  const [resendApiKey, setResendApiKey] = useState('');
  const [resendApiKeyConfigured, setResendApiKeyConfigured] = useState(false);
  const [resendApiKeyTouched, setResendApiKeyTouched] = useState(false);
  const [emailTestStatus, setEmailTestStatus] = useState<{ success: boolean; message: string } | null>(null);
  const [emailTesting, setEmailTesting] = useState(false);
  const [webdavPassword, setWebdavPassword] = useState('');
  const [webdavPasswordConfigured, setWebdavPasswordConfigured] = useState(false);
  const [webdavPasswordTouched, setWebdavPasswordTouched] = useState(false);
  const [backupBusy, setBackupBusy] = useState<null | 'run' | 'test'>(null);
  const [backupMessage, setBackupMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewLevelIndex, setPreviewLevelIndex] = useState<number | null>(null);

  React.useEffect(() => {
    if (!loadedSettings) return;
    // Keep unsaved edits when the settings are reloaded in the background.
    const base = baseSettingsRef.current;
    baseSettingsRef.current = loadedSettings;
    setSettings((prev) => (base ? mergeEdits(base, prev, loadedSettings) : loadedSettings));
  }, [loadedSettings]);

  const isDirty =
    (!!loadedSettings && !isEqual(settings, loadedSettings)) ||
    portalApiKeyTouched ||
    smtpPasswordTouched ||
    resendApiKeyTouched ||
    webdavPasswordTouched;

  React.useEffect(() => {
    if (!saveStatus?.ok) return;
    const timer = setTimeout(() => setSaveStatus(null), 4000);
    return () => clearTimeout(timer);
  }, [saveStatus]);

  const selectTab = (tab: SettingsTab) => {
    setActiveTab(tab);
    containerRef.current?.closest('main')?.scrollTo({ top: 0 });
  };

  const handleSave = async (): Promise<boolean> => {
    if (!isValidPortalUrl(settings.portal.baseUrl)) {
      selectTab('portal');
      setSaveStatus({
        ok: false,
        text: 'Nicht gespeichert: Die Portal-Adresse muss mit https:// beginnen.',
      });
      return false;
    }
    setSaving(true);
    setSaveStatus(null);
    try {
      const failedSecrets = await saveAll();
      setSaveStatus(
        failedSecrets.length === 0
          ? { ok: true, text: 'Einstellungen gespeichert!' }
          : {
              ok: false,
              text: `Einstellungen gespeichert, aber nicht im System-Schlüsselbund: ${failedSecrets.join(', ')}.`,
            },
      );
      return failedSecrets.length === 0;
    } catch (error) {
      console.error('Saving settings failed', error);
      setSaveStatus({ ok: false, text: 'Speichern fehlgeschlagen. Bitte Eingaben prüfen und erneut versuchen.' });
      return false;
    } finally {
      setSaving(false);
    }
  };

  // Ask before leaving the page with unsaved edits. Closing the window is
  // handled by the main process (will-prevent-unload).
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => isDirty && current.pathname !== next.pathname,
    enableBeforeUnload: () => isDirty,
    withResolver: true,
  });

  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const configured = await ipc.secrets.has({ key: 'portal.apiKey' });
        if (!cancelled) setPortalApiKeyConfigured(configured);
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Returns the names of credentials the keychain did not accept.
  const saveAll = async (): Promise<string[]> => {
    const normalizeCategoryList = (list: Array<{ id: string; name: string }>) => {
      const seen = new Set<string>();
      const out: Array<{ id: string; name: string }> = [];
      for (const item of list) {
        const normalized = normalizeCategoryName(item.name);
        if (!normalized) continue;
        const key = normalized.toLocaleLowerCase('de-DE');
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ ...item, name: normalized });
      }
      return out;
    };

    const prevCategories = normalizeCategoryList(loadedSettings?.catalog?.categories ?? []);
    const nextCategories = normalizeCategoryList(settings.catalog?.categories ?? []);

    const prevById = new Map(prevCategories.map((c) => [c.id, c]));
    const nextById = new Map(nextCategories.map((c) => [c.id, c]));

    const renameMap = new Map<string, string>(); // oldName -> newName
    const removedNames: string[] = [];

    for (const prev of prevCategories) {
      const next = nextById.get(prev.id);
      if (!next) {
        removedNames.push(prev.name);
        continue;
      }
      if (prev.name !== next.name) {
        renameMap.set(prev.name, next.name);
      }
    }

    const fallbackCategoryName =
      nextCategories[0]?.name?.trim() ||
      prevCategories[0]?.name?.trim() ||
      'Allgemein';
    const allowedCategoryNames = new Set(nextCategories.map((c) => c.name));

    const sanitizedSettings: AppSettings = {
      ...settings,
      catalog: {
        categories: nextCategories.length > 0
          ? nextCategories
          : [{ id: uuidv4(), name: 'Allgemein' }],
      },
    };

    setSettings(sanitizedSettings);
    await setSettingsMutation.mutateAsync(sanitizedSettings);

    // Only touch articles once the settings themselves are stored.
    if (renameMap.size > 0 || removedNames.length > 0 || allowedCategoryNames.size > 0) {
      const articles = await ipc.articles.list();
      let changed = 0;
      for (const a of articles) {
        const old = normalizeCategoryName(a.category);
        const renamed = renameMap.get(old);
        const moved = removedNames.includes(old) ? fallbackCategoryName : undefined;
        const categoryFromRules = renamed ?? moved ?? old;
        const nextCategory = allowedCategoryNames.has(categoryFromRules)
          ? categoryFromRules
          : fallbackCategoryName;
        if (!nextCategory || nextCategory === old) continue;
        changed++;
        await ipc.articles.upsert({ article: { ...a, category: nextCategory } });
      }
      if (changed > 0) {
        await queryClient.invalidateQueries({ queryKey: ['articles'] });
      }
    }

    const failed: string[] = [];
    const saveSecret = async (
      key: Parameters<typeof ipc.secrets.set>[0]['key'],
      label: string,
      value: string,
      setConfigured: (configured: boolean) => void,
      setTouched: (touched: boolean) => void,
    ) => {
      try {
        if (value.trim()) {
          await ipc.secrets.set({ key, value: value.trim() });
        } else {
          await ipc.secrets.delete({ key });
        }
        setConfigured(Boolean(value.trim()));
        setTouched(false);
      } catch {
        failed.push(label);
      }
    };
    if (portalApiKeyTouched) {
      await saveSecret('portal.apiKey', 'Portal-API-Schlüssel', portalApiKey, setPortalApiKeyConfigured, setPortalApiKeyTouched);
    }
    if (smtpPasswordTouched) {
      await saveSecret('smtp.password', 'SMTP-Passwort', smtpPassword, setSmtpPasswordConfigured, setSmtpPasswordTouched);
    }
    if (resendApiKeyTouched) {
      await saveSecret('resend.apiKey', 'Resend-API-Key', resendApiKey, setResendApiKeyConfigured, setResendApiKeyTouched);
    }
    if (webdavPasswordTouched) {
      await saveSecret('backup.webdavPassword', 'WebDAV-Passwort', webdavPassword, setWebdavPasswordConfigured, setWebdavPasswordTouched);
    }
    return failed;
  };

  const updateNested = (section: keyof AppSettings, field: string, value: any) => {
    setSettings(prev => ({
      ...prev,
      [section]: {
        ...(prev[section] as Record<string, unknown>),
        [field]: value
      }
    }));
  };

  const revenueAlerts = settings.revenueAlerts ?? {
    enabled: true,
    thresholds: DEFAULT_REVENUE_THRESHOLDS,
    acknowledged: {},
  };
  const updateRevenueAlerts = (patch: Partial<typeof revenueAlerts>) => {
    setSettings((prev) => ({
      ...prev,
      revenueAlerts: { ...revenueAlerts, ...(prev.revenueAlerts ?? {}), ...patch },
    }));
  };

  type BackupSettings = NonNullable<AppSettings['backup']>;
  const defaultBackup: BackupSettings = {
    enabled: false,
    onExit: true,
    directory: '',
    retentionCount: 10,
    minIntervalHours: 0,
    target: 'local',
  };
  const updateBackup = (patch: Partial<BackupSettings>) => {
    setSettings(prev => ({ ...prev, backup: { ...defaultBackup, ...(prev.backup ?? {}), ...patch } }));
  };
  const updateBackupWebdav = (patch: Partial<NonNullable<BackupSettings['webdav']>>) => {
    setSettings(prev => {
      const base = { ...defaultBackup, ...(prev.backup ?? {}) };
      return {
        ...prev,
        backup: { ...base, webdav: { url: '', username: '', remoteDir: '', ...(base.webdav ?? {}), ...patch } },
      };
    });
  };
  const updateBackupRclone = (patch: Partial<NonNullable<BackupSettings['rclone']>>) => {
    setSettings(prev => {
      const base = { ...defaultBackup, ...(prev.backup ?? {}) };
      return { ...prev, backup: { ...base, rclone: { remote: '', ...(base.rclone ?? {}), ...patch } } };
    });
  };

  const updateDunningLevel = (index: number, field: keyof DunningLevel, value: any) => {
      const newLevels = [...settings.dunning.levels];
      newLevels[index] = { ...newLevels[index], [field]: value };
      setSettings(prev => ({
          ...prev,
          dunning: { ...prev.dunning, levels: newLevels }
      }));
  };

  const updateAutomation = (field: string, value: any) => {
    setSettings(prev => ({
      ...prev,
      automation: {
        ...prev.automation,
        [field]: value
      }
    }));
  };

  // Calculate next scheduled dunning run time
  const calculateNextRun = (runTime: string): string => {
    const now = new Date();
    const [hours, minutes] = runTime.split(':').map(Number);
    const next = new Date();
    next.setHours(hours, minutes, 0, 0);

    if (next <= now) {
      next.setDate(next.getDate() + 1);
    }

    return next.toLocaleDateString('de-DE', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const handleManualDunningRun = async () => {
    setDunningRunning(true);
    try {
      const response = await ipc.dunning.manualRun();
      if (response.success && response.result) {
        setDunningResult(response.result);
        setShowDunningResult(true);
      } else {
        // Show error
        alert('Fehler beim Mahnlauf: ' + (response.error || 'Unbekannter Fehler'));
      }
    } catch (error) {
      alert('Fehler beim Mahnlauf: ' + String(error));
    } finally {
      setDunningRunning(false);
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
    }
  };

  const handleEmailTest = async () => {
    setEmailTesting(true);
    setEmailTestStatus(null);
    try {
      const result = await ipc.email.testConfig({
        provider: settings.email.provider as 'smtp' | 'resend',
        smtpHost: settings.email.smtpHost,
        smtpPort: settings.email.smtpPort,
        smtpSecure: settings.email.smtpSecure,
        smtpUser: settings.email.smtpUser,
        smtpPassword: smtpPassword || undefined,
        resendApiKey: resendApiKey || undefined,
      });

      setEmailTestStatus({
        success: result.success,
        message: result.success ? 'Verbindung erfolgreich!' : (result.error || 'Test fehlgeschlagen'),
      });
    } catch (error) {
      setEmailTestStatus({
        success: false,
        message: String(error),
      });
    } finally {
      setEmailTesting(false);
    }
  };

  // Load email credentials from keychain on mount
  React.useEffect(() => {
    (async () => {
      try {
        const [smtpConfigured, resendConfigured, webdavConfigured] = await Promise.all([
          ipc.secrets.has({ key: 'smtp.password' }),
          ipc.secrets.has({ key: 'resend.apiKey' }),
          ipc.secrets.has({ key: 'backup.webdavPassword' }),
        ]);
        setSmtpPasswordConfigured(smtpConfigured);
        setResendApiKeyConfigured(resendConfigured);
        setWebdavPasswordConfigured(webdavConfigured);
      } catch {
        // ignore
      }
    })();
  }, []);

  const formatPreview = (prefix: string, counter: number, length: number) => {
    const safeCounter = Number.isFinite(counter) ? Math.max(1, Math.floor(counter)) : 1;
    const safeLength = Number.isFinite(length) ? Math.max(1, Math.floor(length)) : 3;
    return prefix.replace(/%Y/g, new Date().getFullYear().toString())
      + safeCounter.toString().padStart(safeLength, '0');
  };

  const parsePositiveInteger = (value: string, fallback: number, min = 1) => {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, parsed);
  };
  const nextInvoicePreview = formatPreview(
    settings.numbers.invoicePrefix,
    settings.numbers.nextInvoiceNumber,
    settings.numbers.numberLength,
  );
  const nextOfferPreview = formatPreview(
    settings.numbers.offerPrefix,
    settings.numbers.nextOfferNumber,
    settings.numbers.numberLength,
  );
  const nextCustomerPreview = formatPreview(
    settings.numbers.customerPrefix,
    settings.numbers.nextCustomerNumber,
    settings.numbers.customerNumberLength,
  );

  const navGroups = [
    {
      label: 'Unternehmen',
      items: [
        { id: 'company', label: 'Stammdaten', icon: Building2, desc: 'Adresse & Kontakt' },
        { id: 'legal', label: 'Rechtliches', icon: Scale, desc: 'Steuern, Grenzen & Texte' },
      ],
    },
    {
      label: 'Dokumente',
      items: [
        { id: 'finance', label: 'Finanzen', icon: Landmark, desc: 'Bank & Steuern' },
        { id: 'numbers', label: 'Nummernkreise', icon: FileDigit, desc: 'Belege & Kunden' },
        { id: 'templates', label: 'Vorlagen', icon: LayoutTemplate, desc: 'Layout, Import & Export' },
        { id: 'catalog', label: 'Kategorien', icon: Tags, desc: 'Produkte & Leistungen' },
      ],
    },
    {
      label: 'Kommunikation',
      items: [
        { id: 'email', label: 'E-Mail', icon: Mail, desc: 'SMTP & Resend' },
        { id: 'dunning', label: 'Mahnwesen', icon: Megaphone, desc: 'Mahnungen & Abos' },
        { id: 'portal', label: 'Portal', icon: Globe, desc: 'Angebotslinks & Sync' },
      ],
    },
    {
      label: 'System',
      items: [
        { id: 'system', label: 'System', icon: HardDrive, desc: 'Backup & Audit' },
      ],
    },
  ];

  const renderActiveTab = () => {
    switch (activeTab) {
      case 'templates':
        return (
          <TemplatesView
            embedded
            onOpenEditor={(type, templateId) => {
              setTemplateEditorOrigin('settings');
              navigate({
                to: templateId
                  ? `/templates/${type}/editor/${encodeURIComponent(templateId)}`
                  : `/templates/${type}/editor`,
              });
            }}
          />
        );
      case 'company':
        return (
          <div className="max-w-2xl space-y-8 animate-enter">
            <div>
              <h3 className="text-xl font-bold mb-1">Unternehmensdaten</h3>
              <p className="text-gray-500 text-sm">Diese Informationen erscheinen im Kopf- und Fußbereich der Rechnung.</p>
            </div>

            <div className="grid grid-cols-1 gap-6">
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Firmenname</label>
                <input
                  type="text"
                  value={settings.company.name}
                  onChange={(e) => updateNested('company', 'name', e.target.value)}
                  className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-bold text-gray-900 focus:ring-2 focus:ring-accent outline-none transition-shadow"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Inhaber / Geschäftsführer</label>
                <input
                  type="text"
                  value={settings.company.owner}
                  onChange={(e) => updateNested('company', 'owner', e.target.value)}
                  className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                />
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div className="col-span-2">
                  <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Straße & Hausnr.</label>
                  <input
                    type="text"
                    value={settings.company.street}
                    onChange={(e) => updateNested('company', 'street', e.target.value)}
                    className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">PLZ</label>
                  <input
                    type="text"
                    value={settings.company.zip}
                    onChange={(e) => updateNested('company', 'zip', e.target.value)}
                    className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Stadt</label>
                <input
                  type="text"
                  value={settings.company.city}
                  onChange={(e) => updateNested('company', 'city', e.target.value)}
                  className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                />
              </div>
              <div className="border-t border-gray-100 my-4"></div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">E-Mail-Adresse</label>
                  <input
                    type="email"
                    value={settings.company.email}
                    onChange={(e) => updateNested('company', 'email', e.target.value)}
                    className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Telefon</label>
                  <input
                    type="text"
                    value={settings.company.phone}
                    onChange={(e) => updateNested('company', 'phone', e.target.value)}
                    className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Webseite</label>
                <input
                  type="text"
                  value={settings.company.website}
                  onChange={(e) => updateNested('company', 'website', e.target.value)}
                  className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                />
              </div>
            </div>
          </div>
        );
      case 'catalog':
        return (
          <div className="max-w-2xl space-y-8 animate-enter">
            <div>
              <h3 className="text-xl font-bold mb-1">Kategorien</h3>
              <p className="text-gray-500 text-sm">
                Kategorien für „Produkte & Leistungen“. Änderungen können beim Speichern automatisch in Artikeln
                übernommen werden.
              </p>
            </div>

            <div className="bg-gray-50 rounded-2xl p-6 border border-gray-100 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-sm uppercase flex items-center gap-2">
                  <Tags size={16} /> Kategorien
                </h4>
                <button
                  onClick={() => {
                    setSettings((prev) => ({
                      ...prev,
                      catalog: {
                        categories: [
                          ...(prev.catalog?.categories ?? []),
                          { id: uuidv4(), name: 'Neu' },
                        ],
                      },
                    }));
                  }}
                  className="px-4 py-2 bg-black text-white rounded-full text-xs font-bold hover:bg-gray-800 active:scale-95 transition-all flex items-center gap-2"
                >
                  <Plus size={16} /> Kategorie
                </button>
              </div>

              {(settings.catalog?.categories ?? []).length === 0 ? (
                <div className="p-4 bg-white rounded-2xl border border-gray-100 text-sm text-gray-500">
                  Noch keine Kategorien. Lege Kategorien an, damit du sie bei Artikeln auswählen kannst.
                </div>
              ) : (
                <div className="space-y-3">
                  {(settings.catalog?.categories ?? []).map((cat, idx) => (
                    <div key={cat.id} className="flex items-center gap-3 bg-white rounded-2xl p-3 border border-gray-100 animate-enter" style={{ animationDelay: `${idx * 50}ms` }}>
                      <div className="w-10 h-10 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-center text-xs font-bold text-gray-500">
                        {String(idx + 1).padStart(2, '0')}
                      </div>
                      <div className="flex-1">
                        <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                          Name
                        </label>
                        <input
                          value={cat.name}
                          onChange={(e) => {
                            const name = e.target.value;
                            setSettings((prev) => {
                              const list = [...(prev.catalog?.categories ?? [])];
                              list[idx] = { ...list[idx]!, name };
                              return { ...prev, catalog: { categories: list } };
                            });
                          }}
                          className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-bold outline-none focus:ring-2 focus:ring-accent"
                        />
                      </div>
                      <button
                        onClick={() => {
                          setSettings((prev) => {
                            const list = (prev.catalog?.categories ?? []).filter((c) => c.id !== cat.id);
                            return { ...prev, catalog: { categories: list } };
                          });
                        }}
                        className="w-10 h-10 rounded-full bg-error-bg text-error hover:bg-error-bg/80 transition-colors flex items-center justify-center"
                        title="Kategorie entfernen"
                      >
                        <Trash2 size={18} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      case 'finance':
        return (
          <div className="max-w-2xl space-y-8 animate-enter">
            <div>
              <h3 className="text-xl font-bold mb-1">Bankverbindung & Steuer</h3>
              <p className="text-gray-500 text-sm">Wichtig für den Zahlungsverkehr und die Pflichtangaben auf der Rechnung.</p>
            </div>

            <div className="bg-gray-50 rounded-2xl p-6 border border-gray-100">
              <h4 className="font-bold mb-4 flex items-center gap-2 text-sm uppercase">
                <Landmark size={16} /> Bankkonto
              </h4>
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2">Bankname</label>
                  <input
                    type="text"
                    value={settings.finance.bankName}
                    onChange={(e) => updateNested('finance', 'bankName', e.target.value)}
                    className="w-full bg-white border border-gray-200 rounded-xl p-3 text-sm focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-2">IBAN</label>
                    <input
                      type="text"
                      value={settings.finance.iban}
                      onChange={(e) => updateNested('finance', 'iban', e.target.value)}
                      className="w-full bg-white border border-gray-200 rounded-xl p-3 text-sm font-mono focus:ring-2 focus:ring-accent outline-none transition-shadow"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-2">BIC</label>
                    <input
                      type="text"
                      value={settings.finance.bic}
                      onChange={(e) => updateNested('finance', 'bic', e.target.value)}
                      className="w-full bg-white border border-gray-200 rounded-xl p-3 text-sm font-mono focus:ring-2 focus:ring-accent outline-none transition-shadow"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Steuernummer</label>
                <input
                  type="text"
                  value={settings.finance.taxId}
                  onChange={(e) => updateNested('finance', 'taxId', e.target.value)}
                  className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">USt-IdNr.</label>
                <input
                  type="text"
                  value={settings.finance.vatId}
                  onChange={(e) => updateNested('finance', 'vatId', e.target.value)}
                  className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Registergericht / HRB</label>
              <input
                type="text"
                value={settings.finance.registerCourt}
                onChange={(e) => updateNested('finance', 'registerCourt', e.target.value)}
                placeholder="z.B. Amtsgericht Berlin HRB 12345"
                className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
              />
            </div>
          </div>
        );
      case 'numbers':
        return (
          <div className="max-w-2xl space-y-8 animate-enter">
            <div>
              <h3 className="text-xl font-bold mb-1">Nummernkreise</h3>
              <p className="text-gray-500 text-sm">Definieren Sie das Format für Ihre Rechnungs-, Angebots- und Kundennummern.</p>
            </div>

            <div className="bg-gray-50 rounded-3xl p-6 border border-gray-100">
              <div className="flex justify-between items-start mb-6">
                <h4 className="font-bold flex items-center gap-2">
                  <FileDigit size={18} /> Rechnungen
                </h4>
                <div className="bg-white px-3 py-1 rounded-lg border border-gray-200 shadow-sm">
                  <span className="text-xs font-bold text-gray-400 uppercase mr-2">Vorschau:</span>
                  <span className="font-mono font-bold">{nextInvoicePreview}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 mb-4">
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wide">Präfix-Format</label>
                    <div className="group relative">
                      <HelpCircle size={12} className="text-gray-400 cursor-help" />
                      <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-48 bg-black text-white text-xs p-2 rounded pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity z-10">
                        %Y = aktuelles Jahr (z. B. {new Date().getFullYear()})
                      </div>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={settings.numbers.invoicePrefix}
                    onChange={(e) => updateNested('numbers', 'invoicePrefix', e.target.value)}
                    className="w-full bg-white border-gray-200 rounded-xl p-3 font-mono text-sm focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Nächste Nummer</label>
                  <NumberInput
                    integer
                    min={1}
                    value={settings.numbers.nextInvoiceNumber}
                    onValueChange={(v) => updateNested('numbers', 'nextInvoiceNumber', v)}
                    className="w-full bg-white border-gray-200 rounded-xl p-3 font-mono text-sm focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Mindestlänge (Padding)</label>
                <input
                  type="range"
                  min="1"
                  max="6"
                  step="1"
                  value={settings.numbers.numberLength}
                  onChange={(e) => updateNested(
                    'numbers',
                    'numberLength',
                    parsePositiveInteger(e.target.value, settings.numbers.numberLength),
                  )}
                  className="w-full accent-black h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer"
                />
                <div className="flex justify-between text-xs font-bold text-gray-400 mt-1">
                  <span>1</span>
                  <span>{settings.numbers.numberLength} Stellen (z. B. {'1'.padStart(settings.numbers.numberLength, '0')})</span>
                  <span>6</span>
                </div>
                <p className="text-xs text-gray-500 mt-2">Gilt auch für Angebotsnummern.</p>
              </div>
            </div>

            <div className="bg-gray-50 rounded-3xl p-6 border border-gray-100">
              <div className="flex justify-between items-start mb-6">
                <h4 className="font-bold flex items-center gap-2">
                  <FileDigit size={18} /> Angebote
                </h4>
                <div className="bg-white px-3 py-1 rounded-lg border border-gray-200 shadow-sm">
                  <span className="text-xs font-bold text-gray-400 uppercase mr-2">Vorschau:</span>
                  <span className="font-mono font-bold">{nextOfferPreview}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Präfix-Format</label>
                  <input
                    type="text"
                    value={settings.numbers.offerPrefix}
                    onChange={(e) => updateNested('numbers', 'offerPrefix', e.target.value)}
                    className="w-full bg-white border-gray-200 rounded-xl p-3 font-mono text-sm focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Nächste Nummer</label>
                  <NumberInput
                    integer
                    min={1}
                    value={settings.numbers.nextOfferNumber}
                    onValueChange={(v) => updateNested('numbers', 'nextOfferNumber', v)}
                    className="w-full bg-white border-gray-200 rounded-xl p-3 font-mono text-sm focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
              </div>
            </div>

            <div className="bg-gray-50 rounded-3xl p-6 border border-gray-100">
              <div className="flex justify-between items-start mb-6">
                <h4 className="font-bold flex items-center gap-2">
                  <FileDigit size={18} /> Kunden
                </h4>
                <div className="bg-white px-3 py-1 rounded-lg border border-gray-200 shadow-sm">
                  <span className="text-xs font-bold text-gray-400 uppercase mr-2">Vorschau:</span>
                  <span className="font-mono font-bold">{nextCustomerPreview}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Präfix-Format</label>
                  <input
                    type="text"
                    value={settings.numbers.customerPrefix}
                    onChange={(e) => updateNested('numbers', 'customerPrefix', e.target.value)}
                    className="w-full bg-white border-gray-200 rounded-xl p-3 font-mono text-sm focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Nächste Nummer</label>
                  <NumberInput
                    integer
                    min={1}
                    value={settings.numbers.nextCustomerNumber}
                    onValueChange={(v) => updateNested('numbers', 'nextCustomerNumber', v)}
                    className="w-full bg-white border-gray-200 rounded-xl p-3 font-mono text-sm focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Mindestlänge (Padding)</label>
                <input
                  type="range"
                  min="1"
                  max="8"
                  step="1"
                  value={settings.numbers.customerNumberLength}
                  onChange={(e) => updateNested(
                    'numbers',
                    'customerNumberLength',
                    parsePositiveInteger(e.target.value, settings.numbers.customerNumberLength),
                  )}
                  className="w-full accent-black h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer"
                />
                <div className="flex justify-between text-xs font-bold text-gray-400 mt-1">
                  <span>1</span>
                  <span>{settings.numbers.customerNumberLength} Stellen (z. B. {'1'.padStart(settings.numbers.customerNumberLength, '0')})</span>
                  <span>8</span>
                </div>
              </div>
            </div>
          </div>
        );
      case 'email':
        return (
          <div className="max-w-3xl space-y-8 animate-enter">
            <div>
              <h3 className="text-xl font-bold mb-1">E-Mail-Konfiguration</h3>
              <p className="text-gray-500 text-sm">Konfigurieren Sie SMTP oder Resend für den E-Mail-Versand.</p>
            </div>

            {/* Provider Selection */}
            <div className="bg-white border border-gray-200 rounded-2xl p-6">
              <h4 className="font-bold mb-4">E-Mail-Anbieter</h4>
              <div className="flex gap-3">
                <button
                  onClick={() => updateNested('email', 'provider', 'none')}
                  className={`flex-1 p-4 rounded-xl border-2 transition-all ${
                    settings.email.provider === 'none'
                      ? 'border-accent bg-accent/10'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="font-semibold">Kein Versand</div>
                  <div className="text-xs text-gray-500 mt-1">E-Mails deaktiviert</div>
                </button>
                <button
                  onClick={() => updateNested('email', 'provider', 'smtp')}
                  className={`flex-1 p-4 rounded-xl border-2 transition-all ${
                    settings.email.provider === 'smtp'
                      ? 'border-accent bg-accent/10'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="font-semibold">SMTP</div>
                  <div className="text-xs text-gray-500 mt-1">Eigener Mail-Server</div>
                </button>
                <button
                  onClick={() => updateNested('email', 'provider', 'resend')}
                  className={`flex-1 p-4 rounded-xl border-2 transition-all ${
                    settings.email.provider === 'resend'
                      ? 'border-accent bg-accent/10'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="font-semibold">Resend</div>
                  <div className="text-xs text-gray-500 mt-1">Transactional API</div>
                </button>
              </div>
            </div>

            {/* SMTP Configuration */}
            {settings.email.provider === 'smtp' && (
              <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
                <h4 className="font-bold">SMTP-Konfiguration</h4>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-2">Server (Host)</label>
                    <input
                      type="text"
                      value={settings.email.smtpHost}
                      onChange={(e) => updateNested('email', 'smtpHost', e.target.value)}
                      placeholder="smtp.example.com"
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-2">Port</label>
                    <NumberInput
                      integer
                      min={1}
                      max={65535}
                      value={settings.email.smtpPort}
                      onValueChange={(v) => updateNested('email', 'smtpPort', v)}
                      placeholder="587"
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                    />
                  </div>
                </div>
                <div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.email.smtpSecure}
                      onChange={(e) => updateNested('email', 'smtpSecure', e.target.checked)}
                      className="w-4 h-4 accent-black"
                    />
                    <span className="text-sm font-medium">SSL/TLS verwenden (empfohlen für Port 465)</span>
                  </label>
                  {settings.email.smtpSecure && settings.email.smtpPort === 587 && (
                    <p className="text-xs text-warning mt-2">
                      Port 587 nutzt meist STARTTLS. Schlägt die Verbindung fehl, diesen Haken entfernen.
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2">Benutzername</label>
                  <input
                    type="text"
                    value={settings.email.smtpUser}
                    onChange={(e) => updateNested('email', 'smtpUser', e.target.value)}
                    placeholder="user@example.com"
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2">Passwort</label>
                <input
                  type="password"
                  value={smtpPassword}
                  onChange={(e) => {
                    setSmtpPassword(e.target.value);
                    setSmtpPasswordTouched(true);
                  }}
                  placeholder={smtpPasswordConfigured ? '•••••••• (gespeichert)' : '••••••••'}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                  <p className="text-xs text-gray-500 mt-1">Wird sicher im System-Schlüsselbund gespeichert</p>
                </div>
                <div>
                  <button
                    onClick={handleEmailTest}
                    disabled={
                      emailTesting ||
                      !settings.email.smtpHost ||
                      !settings.email.smtpUser ||
                      (!smtpPassword && !smtpPasswordConfigured)
                    }
                    className="px-5 py-3 rounded-xl font-bold bg-white border border-gray-200 hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {emailTesting ? 'Teste Verbindung...' : 'Verbindung testen'}
                  </button>
                  {emailTestStatus && (
                    <div className={`mt-3 p-3 rounded-lg ${emailTestStatus.success ? 'bg-success-bg text-success' : 'bg-error-bg text-error'}`}>
                      <p className="text-sm font-medium">{emailTestStatus.message}</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Resend Configuration */}
            {settings.email.provider === 'resend' && (
              <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
                <h4 className="font-bold">Resend API-Konfiguration</h4>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2">API-Key</label>
                  <input
                    type="password"
                    value={resendApiKey}
                    onChange={(e) => {
                      setResendApiKey(e.target.value);
                      setResendApiKeyTouched(true);
                      // Real-time format validation
                      if (e.target.value && !e.target.value.startsWith('re_')) {
                        setEmailTestStatus({
                          success: false,
                          message: 'Warnung: Resend API-Keys beginnen üblicherweise mit "re_"',
                        });
                      } else {
                        setEmailTestStatus(null);
                      }
                    }}
                    placeholder={resendApiKeyConfigured ? 're_*** (gespeichert)' : 're_***'}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                  <p className="text-xs text-gray-500 mt-1">Wird sicher im System-Schlüsselbund gespeichert</p>
                </div>
                <div>
                  <button
                    onClick={handleEmailTest}
                    disabled={emailTesting || (!resendApiKey && !resendApiKeyConfigured)}
                    className="px-5 py-3 rounded-xl font-bold bg-white border border-gray-200 hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {emailTesting ? 'Teste API-Key...' : 'API-Key testen'}
                  </button>
                  {emailTestStatus && (
                    <div className={`mt-3 p-3 rounded-lg ${emailTestStatus.success ? 'bg-success-bg text-success' : 'bg-error-bg text-error'}`}>
                      <p className="text-sm font-medium">{emailTestStatus.message}</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Sender Information */}
            {settings.email.provider !== 'none' && (
              <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
                <h4 className="font-bold">Absender-Informationen</h4>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2">Absender-Name</label>
                  <input
                    type="text"
                    value={settings.email.fromName}
                    onChange={(e) => updateNested('email', 'fromName', e.target.value)}
                    placeholder={settings.company.name || 'Meine Firma'}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2">Absender-E-Mail</label>
                  <input
                    type="email"
                    value={settings.email.fromEmail}
                    onChange={(e) => updateNested('email', 'fromEmail', e.target.value)}
                    placeholder={settings.company.email || 'info@example.com'}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                  />
                </div>
              </div>
            )}

            {/* Standard-E-Mail-Text */}
            <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
              <div>
                <h4 className="font-bold">Standard-E-Mail-Text</h4>
                <p className="text-sm text-gray-500">
                  Betreff und Nachricht, die beim Versand vorausgefüllt werden. Platzhalter werden automatisch ersetzt.
                </p>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2">Betreff</label>
                <input
                  type="text"
                  value={settings.email.defaultSubject ?? ''}
                  onChange={(e) => updateNested('email', 'defaultSubject', e.target.value)}
                  placeholder={DEFAULT_EMAIL_SUBJECT}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2">Nachricht</label>
                <textarea
                  value={settings.email.defaultBody ?? ''}
                  onChange={(e) => updateNested('email', 'defaultBody', e.target.value)}
                  placeholder={DEFAULT_EMAIL_BODY}
                  rows={8}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium focus:ring-2 focus:ring-accent outline-none transition-shadow resize-y"
                />
                <p className="text-xs text-gray-500 mt-1">Leer lassen, um den Standardtext zu verwenden.</p>
              </div>
              <div>
                <p className="text-xs font-bold text-gray-500 mb-2">Verfügbare Variablen (klicken zum Kopieren):</p>
                <div className="flex flex-wrap gap-2">
                  {EMAIL_VARIABLES.map((v) => (
                    <button
                      key={v.key}
                      type="button"
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(`{{${v.key}}}`)
                          .then(() => {
                            setCopiedVariable(v.key);
                            setTimeout(() => setCopiedVariable((key) => (key === v.key ? null : key)), 1500);
                          })
                          .catch(() => {});
                      }}
                      title={`${v.label} – {{${v.key}}}`}
                      className="px-2.5 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-mono transition-colors"
                    >
                      {copiedVariable === v.key ? 'Kopiert!' : `{{${v.key}}}`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      case 'dunning': {
        const dunningEnabled = settings.automation?.dunningEnabled ?? false;
        const activeLevelCount = settings.dunning.levels.filter(l => l.enabled).length;
        const totalLevels = settings.dunning.levels.length;

        return (
          <div className="max-w-4xl space-y-6 animate-enter">
            {/* Header */}
            <div className="flex items-end justify-between">
              <div>
                <h3 className="text-xl font-bold mb-1">Mahnwesen</h3>
                <p className="text-gray-500 text-sm">Automatische Zahlungserinnerungen und Mahnungen</p>
              </div>
            </div>

            {/* Master Enable/Disable Toggle */}
            <ToggleCard
              checked={dunningEnabled}
              onChange={(v) => updateAutomation('dunningEnabled', v)}
              title="Mahnwesen aktivieren"
              description="Automatische Zahlungserinnerungen für überfällige Rechnungen"
            />

            {/* Email Provider Warning (if not configured) */}
            {dunningEnabled && settings.email.provider === 'none' && (
              <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 flex items-start gap-3">
                <AlertTriangle size={18} className="text-orange-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-orange-900">E-Mail-Provider erforderlich</p>
                  <p className="text-xs text-orange-700 mt-1">
                    Konfigurieren Sie SMTP oder Resend im E-Mail-Tab, um Mahnungen versenden zu können.
                  </p>
                </div>
              </div>
            )}

            {/* Automation Settings Card (only when enabled) */}
            {dunningEnabled && (
              <div className="bg-gray-50 border border-gray-200 rounded-2xl p-6 space-y-5">
                <h4 className="font-bold flex items-center gap-2">
                  <Megaphone size={18} /> Automatisierung
                </h4>

                {/* Schedule Time */}
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Tägliche Ausführung um</label>
                  <input
                    type="time"
                    value={settings.automation?.dunningRunTime ?? '09:00'}
                    onChange={(e) => e.target.value && updateAutomation('dunningRunTime', e.target.value)}
                    className="w-48 bg-white border border-gray-200 rounded-lg px-3 py-2 text-sm font-bold focus:ring-2 focus:ring-accent outline-none"
                  />
                </div>

                {/* Status Display */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-white border border-gray-100 rounded-lg p-3">
                    <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-1">Letzter Lauf</label>
                    <p className="text-sm font-bold text-gray-900">
                      {settings.automation?.lastDunningRun
                        ? new Date(settings.automation.lastDunningRun).toLocaleDateString('de-DE', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit'
                          })
                        : 'Noch nie'}
                    </p>
                  </div>
                  <div className="bg-white border border-gray-100 rounded-lg p-3">
                    <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-1">Nächster Lauf</label>
                    <p className="text-sm font-bold text-gray-900">
                      {calculateNextRun(settings.automation?.dunningRunTime ?? '09:00')}
                    </p>
                  </div>
                </div>

                {/* Manual Trigger */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleManualDunningRun();
                  }}
                  disabled={isDirty || dunningRunning || settings.email.provider === 'none' || activeLevelCount === 0}
                  className="w-full px-4 py-3 bg-orange-600 text-white rounded-xl hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm font-bold flex items-center justify-center gap-2"
                >
                  <Megaphone size={16} />
                  {dunningRunning ? 'Läuft...' : 'Jetzt manuell ausführen'}
                </button>
                {isDirty && <p className="text-xs text-gray-500">Bitte zuerst die Einstellungen speichern.</p>}
              </div>
            )}

            {/* Dunning Levels Configuration (only when enabled) */}
            {dunningEnabled && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold">Mahnstufen</h4>
                  <p className="text-sm text-gray-500">
                    {activeLevelCount} von {totalLevels} aktiv
                  </p>
                </div>

                {settings.dunning.levels.map((level, index) => (
                  <div
                    key={level.id}
                    className={`bg-white border rounded-xl overflow-hidden transition-all ${
                      level.enabled ? 'border-gray-200 hover:border-gray-300' : 'border-gray-100 opacity-50'
                    }`}
                  >
                    {/* Header with inline toggle */}
                    <div className="bg-gray-50 px-4 py-3 border-b border-gray-200 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        {/* Individual Enable Toggle */}
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input
                            type="checkbox"
                            checked={level.enabled}
                            onChange={(e) => updateDunningLevel(index, 'enabled', e.target.checked)}
                            className="sr-only peer"
                          />
                          <div className="w-11 h-6 bg-gray-200 peer-focus:ring-2 peer-focus:ring-accent rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-black"></div>
                        </label>

                        <span className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs ${
                          level.enabled ? 'bg-black text-white' : 'bg-gray-300 text-gray-600'
                        }`}>
                          {level.id}
                        </span>
                        <h5 className="font-bold text-sm">{level.name}</h5>
                      </div>

                      {/* Quick edit inline */}
                      <div className="flex items-center gap-4 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="text-gray-500 font-medium">nach</span>
                          <NumberInput
                            integer
                            value={level.daysAfterDueDate}
                            onValueChange={(v) => updateDunningLevel(index, 'daysAfterDueDate', v)}
                            disabled={!level.enabled}
                            className="w-14 bg-white border border-gray-200 rounded px-2 py-1 text-center font-bold focus:ring-2 focus:ring-accent outline-none disabled:opacity-50"
                          />
                          <span className="text-gray-500 font-medium">Tagen</span>
                        </div>
                        <div className="h-4 w-px bg-gray-300"></div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-gray-500 font-medium">Gebühr</span>
                          <NumberInput
                            step="0.01"
                            value={level.fee}
                            onValueChange={(v) => updateDunningLevel(index, 'fee', v)}
                            disabled={!level.enabled}
                            className="w-16 bg-white border border-gray-200 rounded px-2 py-1 text-center font-bold focus:ring-2 focus:ring-accent outline-none disabled:opacity-50"
                          />
                          <span className="text-gray-500 font-medium">€</span>
                        </div>
                      </div>
                    </div>

                    {/* Content (subject + text) */}
                    {level.enabled && (
                      <div className="p-4 space-y-3">
                        <div>
                          <label className="block text-[10px] font-bold text-gray-500 mb-1.5 uppercase tracking-wide">Betreff</label>
                          <input
                            type="text"
                            value={level.subject}
                            onChange={(e) => updateDunningLevel(index, 'subject', e.target.value)}
                            className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm font-medium focus:ring-2 focus:ring-accent outline-none"
                            placeholder="z.B. Zahlungserinnerung für Rechnung %N"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wide">Einleitungstext</label>
                            <button
                              onClick={() => {
                                setPreviewLevelIndex(index);
                                setPreviewModalOpen(true);
                              }}
                              className="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded text-[10px] font-bold transition-colors"
                            >
                              Vorschau
                            </button>
                          </div>
                          <textarea
                            ref={(el) => {
                              dunningTextRefs.current[index] = el;
                            }}
                            rows={3}
                            value={level.text}
                            onChange={(e) => updateDunningLevel(index, 'text', e.target.value)}
                            className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm font-medium focus:ring-2 focus:ring-accent outline-none resize-none"
                            placeholder="z.B. leider haben wir noch keinen Zahlungseingang für die Rechnung %N vom %D über %A erhalten..."
                          />
                          <div className="mt-1.5 flex items-center justify-between">
                            <div className="flex flex-wrap gap-1">
                              {[
                                { code: '%N', label: 'Nr.', present: level.text.includes('%N') },
                                { code: '%D', label: 'Datum', present: level.text.includes('%D') },
                                { code: '%A', label: 'Betrag', present: level.text.includes('%A') },
                                { code: '%C', label: 'Kunde', present: level.text.includes('%C') },
                              ].map((ph) => (
                                <button
                                  key={ph.code}
                                  onClick={() => {
                                    const textarea = dunningTextRefs.current[index];
                                    if (textarea) {
                                      const start = textarea.selectionStart;
                                      const end = textarea.selectionEnd;
                                      const newText = level.text.substring(0, start) + ph.code + level.text.substring(end);
                                      updateDunningLevel(index, 'text', newText);
                                      setTimeout(() => {
                                        textarea.focus();
                                        textarea.setSelectionRange(start + ph.code.length, start + ph.code.length);
                                      }, 0);
                                    }
                                  }}
                                  className={`px-1.5 py-1 rounded text-[10px] font-bold transition-colors ${
                                    ph.present
                                      ? 'bg-success-bg text-success'
                                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                                  }`}
                                  title={`${ph.label} einfügen`}
                                >
                                  {ph.code}
                                </button>
                              ))}
                            </div>
                            {(!level.text.includes('%N') || !level.text.includes('%A')) && (
                              <div className="flex items-center gap-1 text-orange-600">
                                <AlertTriangle size={12} />
                                <span className="text-[10px] font-medium">%N und %A empfohlen</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Disabled State Message */}
            {!dunningEnabled && (
              <div className="text-center py-12 text-gray-400">
                <Megaphone size={48} className="mx-auto mb-4 opacity-30" />
                <p>Aktivieren Sie das Mahnwesen, um Mahnstufen zu konfigurieren</p>
              </div>
            )}

            {/* Recurring Invoices Section */}
            <div className="border-t border-gray-200 pt-8 mt-8">
              <div className="mb-6">
                <h3 className="text-xl font-bold mb-1 flex items-center gap-2">
                  <Repeat size={22} /> Automatische Abo-Rechnungen
                </h3>
                <p className="text-gray-500 text-sm">Automatische Generierung wiederkehrender Rechnungen</p>
              </div>

              {/* Master Enable/Disable Toggle */}
              <ToggleCard
                checked={settings.automation.recurringEnabled}
                onChange={(v) => updateAutomation('recurringEnabled', v)}
                title="Automatische Generierung aktivieren"
                description="Abo-Rechnungen werden automatisch zum festgelegten Zeitpunkt erstellt"
              />

              {/* Automation Settings Card (only when enabled) */}
              {settings.automation.recurringEnabled && (
                <div className="bg-gray-50 border border-gray-200 rounded-2xl p-6 space-y-5 mt-4">
                  <h4 className="font-bold flex items-center gap-2">
                    <Repeat size={18} /> Automatisierung
                  </h4>

                  {/* Schedule Time */}
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Tägliche Ausführung um</label>
                    <input
                      type="time"
                      value={settings.automation?.recurringRunTime ?? '03:00'}
                      onChange={(e) => e.target.value && updateAutomation('recurringRunTime', e.target.value)}
                      className="w-48 bg-white border border-gray-200 rounded-lg px-3 py-2 text-sm font-bold focus:ring-2 focus:ring-accent outline-none"
                    />
                    <p className="text-xs text-gray-500 mt-2">
                      Empfohlen: 03:00 Uhr (nachts, um Konflikte mit Mahnlauf zu vermeiden)
                    </p>
                  </div>

                  {/* Status Display */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-white border border-gray-100 rounded-lg p-3">
                      <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-1">Letzter Lauf</label>
                      <p className="text-sm font-bold text-gray-900">
                        {settings.automation?.lastRecurringRun
                          ? new Date(settings.automation.lastRecurringRun).toLocaleDateString('de-DE', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit'
                            })
                          : 'Noch nie'}
                      </p>
                    </div>
                    <div className="bg-white border border-gray-100 rounded-lg p-3">
                      <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-1">Nächster Lauf</label>
                      <p className="text-sm font-bold text-gray-900">
                        {calculateNextRun(settings.automation?.recurringRunTime ?? '03:00')}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      }
      case 'legal':
        return (
          <div className="max-w-2xl space-y-8 animate-enter">
            <div>
              <h3 className="text-xl font-bold mb-1">Rechtliches & Texte</h3>
              <p className="text-gray-500 text-sm">Steuerliche Einstellungen und Standardtexte.</p>
            </div>

            <ToggleCard
              checked={settings.legal.smallBusinessRule}
              onChange={(v) => updateNested('legal', 'smallBusinessRule', v)}
              title="Kleinunternehmerregelung anwenden"
              description="Keine Umsatzsteuerberechnung gem. § 19 UStG."
            />

            <div className="bg-gray-50 rounded-3xl p-6 border border-gray-100 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h4 className="font-bold text-sm">Umsatzgrenzen</h4>
                  <p className="text-xs text-gray-500 mt-1">
                    Hinweis auf Dashboard und unter „Einnahmen“, sobald der Umsatz des laufenden Jahres (gestellte
                    Rechnungen ohne Entwürfe und Stornos) eine Grenze erreicht.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={revenueAlerts.enabled}
                    onChange={(e) => updateRevenueAlerts({ enabled: e.target.checked })}
                    className="w-4 h-4 accent-black"
                  />
                  <span className="text-sm font-bold">Aktiv</span>
                </label>
              </div>
              <div className={`grid grid-cols-2 md:grid-cols-4 gap-3 ${revenueAlerts.enabled ? '' : 'opacity-50 pointer-events-none'}`}>
                {[0, 1, 2, 3].map((idx) => (
                  <div key={idx}>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Grenze {idx + 1} (€)</label>
                    <NumberInput
                      step={500}
                      value={revenueAlerts.thresholds[idx] ?? 0}
                      onValueChange={(v) => {
                        const stored = revenueAlerts.thresholds;
                        const next = Array.from({ length: Math.max(4, stored.length) }, (_, i) => stored[i] ?? 0);
                        next[idx] = v;
                        updateRevenueAlerts({ thresholds: next });
                      }}
                      className="w-full bg-white border border-gray-200 rounded-xl p-3 text-sm font-medium outline-none focus:ring-2 focus:ring-accent"
                    />
                  </div>
                ))}
              </div>
              <div className="border-t border-gray-200 pt-4 grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
                <div>
                  <label htmlFor="monthly-revenue-limit" className="block text-xs font-bold text-gray-500 mb-1">
                    Monatsgrenze (€)
                  </label>
                  <NumberInput
                    id="monthly-revenue-limit"
                    step={50}
                    value={settings.dashboard.monthlyRevenueLimit}
                    onValueChange={(v) => updateNested('dashboard', 'monthlyRevenueLimit', v)}
                    className="w-full bg-white border border-gray-200 rounded-xl p-3 text-sm font-medium outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>
                <p className="col-span-1 md:col-span-3 text-xs text-gray-500 pb-3">
                  Hinweis auf dem Dashboard für den Umsatz des laufenden Monats (netto). 0 = aus.
                </p>
              </div>
            </div>

            <ToggleCard
              checked={settings.eInvoice.enabled}
              onChange={(v) => updateNested('eInvoice', 'enabled', v)}
              title="ZUGFeRD-Export für Rechnungen aktivieren"
              description={`Exportiert Rechnungen als ZUGFeRD EN16931 (Profil ${settings.eInvoice.profile}, Version ${settings.eInvoice.version}).`}
            />

            <div className="grid grid-cols-2 gap-6">
              <div className={settings.legal.smallBusinessRule ? 'opacity-30 pointer-events-none' : ''}>
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Standard Umsatzsteuer (%)</label>
                <NumberInput
                  max={100}
                  step="any"
                  value={settings.legal.defaultVatRate}
                  onValueChange={(v) => updateNested('legal', 'defaultVatRate', v)}
                  className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-bold text-gray-900 focus:ring-2 focus:ring-accent outline-none transition-shadow"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Zahlungsziel (Tage)</label>
                <NumberInput
                  integer
                  value={settings.legal.paymentTermsDays}
                  onValueChange={(v) => updateNested('legal', 'paymentTermsDays', v)}
                  className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-bold text-gray-900 focus:ring-2 focus:ring-accent outline-none transition-shadow"
                />
              </div>
            </div>

            <div className="bg-white border border-gray-100 rounded-3xl p-6">
              <h4 className="font-bold text-sm mb-2">Umsatzsteuer-Basis (Dashboard)</h4>
              <p className="text-xs text-gray-500 mb-4">
                Soll: basiert auf gestellten Rechnungen (Status ≠ Entwurf) nach Rechnungsdatum. Ist: basiert auf erfassten Zahlungen nach Zahlungsdatum.
              </p>
              <div className="flex items-center gap-2 bg-gray-100/80 p-1.5 rounded-full border border-gray-200 w-fit">
                {(['soll', 'ist'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => updateNested('legal', 'taxAccountingMethod', m)}
                    className={`px-5 py-2 rounded-full text-xs font-bold transition-all ${
                      (settings.legal.taxAccountingMethod ?? 'soll') === m
                        ? 'bg-black text-white shadow-md'
                        : 'text-gray-500 hover:bg-white hover:text-black hover:shadow-sm'
                    }`}
                  >
                    {m === 'soll' ? 'Soll' : 'Ist'}
                  </button>
                ))}
              </div>
            </div>

            <div className="border-t border-gray-100 pt-6">
              <h4 className="font-bold text-sm mb-4">Standardtexte</h4>

              <div className="mb-6">
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Einleitungstext (Standard)</label>
                <textarea
                  value={settings.legal.defaultIntroText}
                  onChange={(e) => updateNested('legal', 'defaultIntroText', e.target.value)}
                  rows={3}
                  className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 text-sm font-medium focus:ring-2 focus:ring-accent outline-none resize-none transition-shadow"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Fußzeilentext (Zusatz)</label>
                <textarea
                  value={settings.legal.defaultFooterText}
                  onChange={(e) => updateNested('legal', 'defaultFooterText', e.target.value)}
                  rows={2}
                  className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 text-sm font-medium focus:ring-2 focus:ring-accent outline-none resize-none transition-shadow"
                />
              </div>
            </div>
          </div>
        );
      case 'portal':
        return (
          <div className="max-w-2xl space-y-8 animate-enter">
            <div>
              <h3 className="text-xl font-bold mb-1">Angebotsportal</h3>
              <p className="text-gray-500 text-sm">Angebotslinks veröffentlichen und Status synchronisieren.</p>
            </div>

            <div className="bg-white border-2 border-gray-100 rounded-3xl p-6 space-y-6">
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Portal-Adresse (URL)</label>
                <input
                  type="text"
                  value={settings.portal.baseUrl}
                  onChange={(e) => updateNested('portal', 'baseUrl', e.target.value)}
                  placeholder="https://offers.example.com"
                  className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-bold text-gray-900 focus:ring-2 focus:ring-accent outline-none transition-shadow"
                />
                <p className="text-xs text-gray-400 mt-2">Tipp: Setup-Seite im Portal: <span className="font-mono">/admin/setup</span></p>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">API-Schlüssel (optional)</label>
                <input
                  type="password"
                  value={portalApiKey}
                  onChange={(e) => {
                    setPortalApiKey(e.target.value);
                    setPortalApiKeyTouched(true);
                  }}
                  placeholder={
                    portalApiKeyConfigured
                      ? '•••••••• (gespeichert, zum Ersetzen eingeben)'
                      : 'Wird im System-Schlüsselbund gespeichert'
                  }
                  className="w-full bg-gray-50 border-gray-200 rounded-xl p-4 font-bold text-gray-900 focus:ring-2 focus:ring-accent outline-none transition-shadow"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-3 items-center">
                <button
                  onClick={async () => {
                    try {
                      setPortalTestStatus('Prüfe Verbindung...');
                      const baseUrl = settings.portal.baseUrl.trim();
                      if (!baseUrl) throw new Error('Portal-Adresse fehlt');
                      const res = await ipc.portal.health({ baseUrl });
                      setPortalTestStatus(res.ok ? `OK (${res.ts})` : 'Fehler');
                    } catch (e) {
                      setPortalTestStatus(`Fehler: ${String(e)}`);
                    }
                  }}
                  className="px-5 py-3 rounded-xl font-bold bg-white border border-gray-200 hover:bg-gray-100 transition-colors w-full sm:w-auto"
                >
                  Verbindung testen
                </button>
                <div className="flex-1 text-sm font-medium text-gray-500 w-full">
                  {portalTestStatus}
                </div>
              </div>
            </div>
          </div>
        );
      case 'system':
        return (
          <div className="max-w-2xl space-y-10 animate-enter">
            <div>
              <h3 className="text-xl font-bold mb-1">System</h3>
              <p className="text-gray-500 text-sm">Datenordner, Updates, Audit-Log, Backup und Wiederherstellung.</p>
            </div>

            {storageStatus?.supported && (
              <div className="bg-gray-50 rounded-3xl p-6 border border-gray-100 space-y-4">
                <div>
                  <h4 className="text-lg font-bold text-gray-900">Datenordner</h4>
                  <p className="text-sm text-gray-500">
                    Hier liegen alle Billme-Daten: Datenbank mit Kunden und Dokumenten, erzeugte PDFs
                    (<code>exports</code>), Backups (<code>backups</code>) und Logs. Für mehr Datensicherheit
                    z.&nbsp;B. eine externe Festplatte oder eine verschlüsselte Partition wählen. Ist der Ordner
                    beim Start nicht erreichbar, fragt Billme nach.
                  </p>
                </div>

                <StorageLocationChooser
                  status={storageStatus}
                  idleActions={
                    <>
                      <button
                        onClick={async () => {
                          try {
                            await ipc.storage.openDataDir();
                          } catch (e) {
                            alert(`Ordner konnte nicht geöffnet werden: ${String(e)}`);
                          }
                        }}
                        className="px-5 py-3 rounded-xl font-bold bg-black text-white hover:bg-gray-800 transition-colors whitespace-nowrap"
                      >
                        Datenordner öffnen
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            await ipc.shell.openExportsDir();
                          } catch (e) {
                            alert(`Ordner konnte nicht geöffnet werden: ${String(e)}`);
                          }
                        }}
                        className="px-5 py-3 rounded-xl font-bold bg-white border border-gray-200 hover:bg-gray-100 transition-colors whitespace-nowrap"
                      >
                        Exporte öffnen
                      </button>
                    </>
                  }
                />
              </div>
            )}

            {storageStatus?.supported && (
              <div className="bg-gray-50 rounded-3xl p-6 border border-gray-100 space-y-4">
                <div>
                  <h4 className="text-lg font-bold text-gray-900">Verschlüsselung &amp; App-Passwort</h4>
                </div>
                <EncryptionPanel />
              </div>
            )}

            <DisplayZoomCard />

            <UpdateSettingsCard />

            <div className="bg-gray-50 rounded-3xl p-6 border border-gray-100 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h4 className="text-lg font-bold text-gray-900">Audit</h4>
                <p className="text-sm text-gray-500">Audit-Log prüfen und als CSV exportieren.</p>
              </div>
              <div className="flex gap-3">
                <button
                  disabled={auditVerifying}
                  onClick={async () => {
                    setAuditVerifying(true);
                    setAuditResult(null);
                    try {
                      const result = await ipc.audit.verify();
                      setAuditResult({ ok: result.ok, count: result.count, errors: result.errors ?? [] });
                    } catch (e) {
                      setAuditResult({ ok: false, count: 0, errors: [{ sequence: 0, message: String(e) }] });
                    } finally {
                      setAuditVerifying(false);
                    }
                  }}
                  className="px-5 py-3 rounded-xl font-bold bg-white border border-gray-200 hover:bg-gray-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {auditVerifying ? 'Prüfe...' : 'Prüfen'}
                </button>
                <button
                  onClick={async () => {
                    let csv: string;
                    try {
                      csv = await ipc.audit.exportCsv();
                    } catch (e) {
                      alert(`Export fehlgeschlagen: ${String(e)}`);
                      return;
                    }
                    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `audit-${new Date().toISOString().slice(0, 10)}.csv`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    URL.revokeObjectURL(url);
                  }}
                  className="px-5 py-3 rounded-xl font-bold bg-black text-white hover:bg-gray-800 transition-colors"
                >
                  CSV exportieren
                </button>
              </div>
              </div>

              {auditResult && (
                <div
                  className={`rounded-2xl p-4 text-sm ${
                    auditResult.ok ? 'bg-success-bg text-success' : 'bg-error-bg text-error'
                  }`}
                >
                  {auditResult.ok ? (
                    <p className="font-bold">
                      Audit-Log gültig – {auditResult.count} Einträge geprüft, keine Fehler gefunden.
                    </p>
                  ) : (
                    <div>
                      <p className="font-bold mb-1">
                        Audit-Log inkonsistent – {auditResult.count} Einträge geprüft.
                      </p>
                      <ul className="list-disc list-inside space-y-0.5">
                        {auditResult.errors.map((err, idx) => (
                          <li key={idx}>
                            #{err.sequence}: {err.message}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="bg-gray-50 rounded-3xl p-6 border border-gray-100 space-y-4">
              <div>
                <h4 className="text-lg font-bold text-gray-900">Backup</h4>
                <p className="text-sm text-gray-500">
                  Datenbank sichern oder aus einer Sicherung wiederherstellen.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  onClick={async () => {
                    try {
                      const res = await ipc.db.backup();
                      alert(`Backup erstellt:\n${res.path}`);
                    } catch (e) {
                      alert(`Backup fehlgeschlagen: ${String(e)}`);
                    }
                  }}
                  className="px-5 py-3 rounded-xl font-bold bg-white border border-gray-200 hover:bg-gray-100 transition-colors whitespace-nowrap"
                >
                  Backup erstellen
                </button>
                <button
                  onClick={async () => {
                    try {
                      const ts = new Date().toISOString().slice(0, 10);
                      const picked = await ipc.dialog.pickSaveFile({
                        title: 'Backup speichern unter',
                        defaultName: `billme-backup-${ts}.sqlite`,
                      });
                      if (!picked.path) return;
                      const res = await ipc.db.backupTo({ path: picked.path });
                      alert(`Backup gespeichert:\n${res.path}`);
                    } catch (e) {
                      alert(`Backup fehlgeschlagen: ${String(e)}`);
                    }
                  }}
                  className="px-5 py-3 rounded-xl font-bold bg-white border border-gray-200 hover:bg-gray-100 transition-colors whitespace-nowrap"
                >
                  Speichern unter…
                </button>
              </div>

              {storageStatus?.supported && (
                <div className="space-y-2 border-t border-gray-200 pt-4">
                  <p className="text-sm font-bold text-gray-900">Aus Backup wiederherstellen</p>
                  <BackupRestorePanel status={storageStatus} />
                </div>
              )}
            </div>

            {/* Automatisches Offsite-Backup */}
            <div className="bg-gray-50 rounded-3xl p-6 border border-gray-100 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h4 className="text-lg font-bold text-gray-900">Automatisches Backup (Offsite)</h4>
                  <p className="text-sm text-gray-500">
                    Sichert die Datenbank beim Beenden der App und überträgt sie an ein Offsite-Ziel.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.backup?.enabled ?? false}
                    onChange={(e) => updateBackup({ enabled: e.target.checked })}
                    className="w-4 h-4 accent-black"
                  />
                  <span className="text-sm font-bold">Aktiv</span>
                </label>
              </div>

              <div className={`space-y-4 ${settings.backup?.enabled ? '' : 'opacity-50 pointer-events-none'}`}>
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.backup?.onExit ?? true}
                    onChange={(e) => updateBackup({ onExit: e.target.checked })}
                    className="w-4 h-4 accent-black"
                  />
                  Beim Beenden der App sichern
                </label>

                <p className="text-xs text-gray-500">
                  Lokale Sicherungen landen im Unterordner <code>backups</code> des Datenordners.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Aufbewahrung (Anzahl)</label>
                    <NumberInput
                      integer
                      min={1}
                      max={1000}
                      value={settings.backup?.retentionCount ?? 10}
                      onValueChange={(v) => updateBackup({ retentionCount: v })}
                      className="w-full bg-white border border-gray-200 rounded-xl p-3 text-sm font-medium outline-none focus:ring-2 focus:ring-accent"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Mindestabstand (Std., 0 = immer)</label>
                    <NumberInput
                      max={8760}
                      value={settings.backup?.minIntervalHours ?? 0}
                      onValueChange={(v) => updateBackup({ minIntervalHours: v })}
                      className="w-full bg-white border border-gray-200 rounded-xl p-3 text-sm font-medium outline-none focus:ring-2 focus:ring-accent"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">Offsite-Ziel</label>
                  <select
                    value={settings.backup?.target ?? 'local'}
                    onChange={(e) => updateBackup({ target: e.target.value as 'local' | 'webdav' | 'rclone' })}
                    className="w-full bg-white border border-gray-200 rounded-xl p-3 text-sm font-medium outline-none focus:ring-2 focus:ring-accent"
                  >
                    <option value="local">Nur lokal (im Datenordner, kein Offsite)</option>
                    <option value="webdav">WebDAV (Nextcloud / ownCloud / Standard)</option>
                    <option value="rclone">rclone (S3, Google Drive, B2 …)</option>
                  </select>
                </div>

                {settings.backup?.target === 'webdav' && (
                  <div className="space-y-3 border border-gray-200 rounded-2xl p-4 bg-white">
                    <div>
                      <label className="block text-xs font-bold text-gray-500 mb-1">Server-URL</label>
                      <input
                        value={settings.backup?.webdav?.url ?? ''}
                        onChange={(e) => updateBackupWebdav({ url: e.target.value })}
                        placeholder="https://cloud.example.com/remote.php/dav/files/BENUTZER/"
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium outline-none focus:ring-2 focus:ring-accent"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-gray-500 mb-1">Benutzer</label>
                        <input
                          value={settings.backup?.webdav?.username ?? ''}
                          onChange={(e) => updateBackupWebdav({ username: e.target.value })}
                          className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium outline-none focus:ring-2 focus:ring-accent"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-500 mb-1">Passwort</label>
                        <input
                          type="password"
                          value={webdavPassword}
                          onChange={(e) => {
                            setWebdavPassword(e.target.value);
                            setWebdavPasswordTouched(true);
                          }}
                          placeholder={webdavPasswordConfigured ? '•••••••• (gespeichert)' : '••••••••'}
                          className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium outline-none focus:ring-2 focus:ring-accent"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-500 mb-1">Remote-Ordner</label>
                      <input
                        value={settings.backup?.webdav?.remoteDir ?? ''}
                        onChange={(e) => updateBackupWebdav({ remoteDir: e.target.value })}
                        placeholder="billme-backups"
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium outline-none focus:ring-2 focus:ring-accent"
                      />
                    </div>
                    <p className="text-xs text-gray-400">
                      Passwort wird im System-Schlüsselbund gespeichert. Tipp: ein App-Passwort statt des Hauptpassworts verwenden.
                    </p>
                  </div>
                )}

                {settings.backup?.target === 'rclone' && (
                  <div className="space-y-3 border border-gray-200 rounded-2xl p-4 bg-white">
                    <div>
                      <label className="block text-xs font-bold text-gray-500 mb-1">rclone-Remote</label>
                      <input
                        value={settings.backup?.rclone?.remote ?? ''}
                        onChange={(e) => updateBackupRclone({ remote: e.target.value })}
                        placeholder="nextcloud:billme-backups"
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium outline-none focus:ring-2 focus:ring-accent"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-500 mb-1">Pfad zur rclone-Binary (optional)</label>
                      <input
                        value={settings.backup?.rclone?.binaryPath ?? ''}
                        onChange={(e) => updateBackupRclone({ binaryPath: e.target.value })}
                        placeholder="rclone"
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm font-medium outline-none focus:ring-2 focus:ring-accent"
                      />
                    </div>
                    <p className="text-xs text-gray-400">
                      rclone muss installiert und mit <span className="font-mono">rclone config</span> eingerichtet sein.
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    disabled={isDirty || backupBusy !== null}
                    onClick={async () => {
                      setBackupBusy('run');
                      setBackupMessage(null);
                      try {
                        const r = await ipc.backup.runNow();
                        if (r.ok) {
                          const suffix =
                            r.offsite === 'ok'
                              ? ' inkl. Offsite-Upload'
                              : r.offsite === 'failed'
                                ? ` – Offsite fehlgeschlagen: ${r.error ?? ''}`
                                : '';
                          setBackupMessage({ ok: r.offsite !== 'failed', text: `Backup erstellt${suffix}.` });
                        } else {
                          setBackupMessage({ ok: false, text: r.error ?? 'Backup fehlgeschlagen.' });
                        }
                      } catch (e) {
                        setBackupMessage({ ok: false, text: `Backup fehlgeschlagen: ${String(e)}` });
                      } finally {
                        setBackupBusy(null);
                        void queryClient.invalidateQueries({ queryKey: ['settings'] });
                      }
                    }}
                    className="px-5 py-3 rounded-xl font-bold bg-black text-white hover:bg-gray-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {backupBusy === 'run' ? 'Sichere…' : 'Jetzt sichern'}
                  </button>
                  {settings.backup?.target !== 'local' && (
                    <button
                      disabled={isDirty || backupBusy !== null}
                      onClick={async () => {
                        setBackupBusy('test');
                        setBackupMessage(null);
                        try {
                          const r = await ipc.backup.testTarget();
                          setBackupMessage({
                            ok: r.ok,
                            text: r.ok ? 'Verbindung erfolgreich.' : `Test fehlgeschlagen: ${r.error ?? ''}`,
                          });
                        } catch (e) {
                          setBackupMessage({ ok: false, text: `Test fehlgeschlagen: ${String(e)}` });
                        } finally {
                          setBackupBusy(null);
                        }
                      }}
                      className="px-5 py-3 rounded-xl font-bold bg-white border border-gray-200 hover:bg-gray-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {backupBusy === 'test' ? 'Teste…' : 'Verbindung testen'}
                    </button>
                  )}
                </div>
                {isDirty && <p className="text-xs text-gray-500">Bitte zuerst die Einstellungen speichern.</p>}

                {backupMessage && (
                  <div
                    className={`rounded-2xl p-3 text-sm font-medium ${
                      backupMessage.ok ? 'bg-success-bg text-success' : 'bg-error-bg text-error'
                    }`}
                  >
                    {backupMessage.text}
                  </div>
                )}

                {settings.backup?.lastStatus && (
                  <p className="text-xs text-gray-500">
                    Letztes Backup: {new Date(settings.backup.lastStatus.at).toLocaleString('de-DE')}
                    {settings.backup.lastStatus.offsite ? ` · Offsite: ${OFFSITE_LABELS[settings.backup.lastStatus.offsite]}` : ''}
                    {settings.backup.lastStatus.error ? ` · ${settings.backup.lastStatus.error}` : ''}
                  </p>
                )}
              </div>
            </div>

          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div ref={containerRef} className="bg-white rounded-[2.5rem] shadow-sm min-h-full flex relative animate-enter">
      {/* Sidebar Navigation */}
      <div className="w-72 shrink-0 bg-gray-50 border-r border-gray-100 rounded-l-[2.5rem]">
       <div className="sticky -top-4 md:-top-8 max-h-[calc(100vh-8rem)] overflow-y-auto scrollbar-hide p-6">
        <h2 className="text-2xl font-black mb-5 px-1">Einstellungen</h2>
        <nav className="space-y-4">
          {navGroups.map((group) => (
            <div key={group.label}>
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2 px-1">{group.label}</p>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => selectTab(item.id as SettingsTab)}
                      className={`w-full text-left p-2 rounded-2xl flex items-center gap-3 transition-all duration-200 group ${
                        isActive
                          ? 'bg-white shadow-md ring-1 ring-black/5'
                          : 'hover:bg-white hover:shadow-sm'
                      }`}
                    >
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors shrink-0 ${
                        isActive ? 'bg-black text-accent' : 'bg-gray-200 text-gray-500 group-hover:text-gray-700'
                      }`}>
                        <Icon size={18} />
                      </div>
                      <div className="min-w-0">
                        <div className={`font-bold text-sm truncate ${isActive ? 'text-black' : 'text-gray-600'}`}>
                          {item.label}
                        </div>
                        <div className="text-[10px] font-medium text-gray-400 truncate">
                          {item.desc}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
       </div>
      </div>

      {/* Main Content Form */}
      <div className="flex-1 min-w-0 flex flex-col">
         <div className="flex-1 p-8 lg:p-12">

            {renderActiveTab()}
            
         </div>

         {/* Footer Actions: always visible, with the save result next to the button.
             The negative offset covers the padding of the scrolling <main>.
             Templates save on their own; the footer only shows there for pending edits. */}
         {(activeTab !== 'templates' || isDirty || saveStatus) && (
         <div className="sticky -bottom-4 md:-bottom-8 z-20 px-8 py-4 border-t border-gray-100 flex items-center justify-end gap-4 bg-white rounded-br-[2.5rem]">
             <div role="status" aria-live="polite" className="min-w-0 text-sm font-bold">
               {saveStatus ? (
                 <span className={`flex items-center gap-2 ${saveStatus.ok ? 'text-success' : 'text-error'}`}>
                   {saveStatus.ok ? <CheckCircle size={18} className="shrink-0" /> : <AlertTriangle size={18} className="shrink-0" />}
                   {saveStatus.text}
                 </span>
               ) : (
                 isDirty && <span className="text-gray-500">Ungespeicherte Änderungen</span>
               )}
             </div>
             <button
                onClick={() => void handleSave()}
                disabled={saving || loadedSettings === undefined}
                className="shrink-0 bg-black text-accent px-8 py-3 rounded-xl font-bold text-sm hover:bg-gray-800 active:scale-95 transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
             >
                 <Save size={18} />
                 {saving ? 'Speichert…' : 'Einstellungen speichern'}
             </button>
         </div>
         )}
      </div>

      {blocker.status === 'blocked' && (
        <UnsavedChangesDialog
          saving={saving}
          onCancel={blocker.reset}
          onDiscard={blocker.proceed}
          onSave={() => {
            void handleSave().then((saved) => (saved ? blocker.proceed() : blocker.reset()));
          }}
        />
      )}

      {/* Dunning Result Modal */}
      <DunningResultModal
        isOpen={showDunningResult}
        onClose={() => setShowDunningResult(false)}
        result={dunningResult}
      />

      {/* Dunning Level Preview Modal */}
      {previewLevelIndex !== null && (
        <DunningLevelPreviewModal
          isOpen={previewModalOpen}
          onClose={() => setPreviewModalOpen(false)}
          subject={settings.dunning.levels[previewLevelIndex]?.subject ?? ''}
          text={settings.dunning.levels[previewLevelIndex]?.text ?? ''}
          levelNumber={previewLevelIndex + 1}
        />
      )}
    </div>
  );
};
