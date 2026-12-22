
import React, { useMemo, useState, useRef, useEffect, useCallback } from 'react';
import { NumberInput } from './NumberInput';
import { createPortal } from 'react-dom';
import {
    Euro, TrendingUp, TrendingDown, Users, Clock, Plus, ArrowRight, FileText,
    ArrowUpRight, AlertTriangle, CheckCircle, CreditCard, MoreHorizontal, ShieldCheck,
    PieChart, ArrowLeft, ArrowDownLeft, Search, Link, X, LayoutTemplate, Settings2, Trash2,
    Copy, Pencil, Star, Download, Upload
} from 'lucide-react';
import { TemplateThumbnail } from './TemplateThumbnail';
import { Button } from '@billme/ui';
import { RevenueLimitsCard } from './RevenueLimitsCard';
import { Invoice, AppSettings } from '../types';
import { useInvoicesQuery } from '../hooks/useInvoices';
import { useQueryClient } from '@tanstack/react-query';
import { ipc } from '../ipc/client';
import { useArticlesQuery } from '../hooks/useArticles';
import { useSettingsQuery, useSetSettingsMutation } from '../hooks/useSettings';
import { useOffersQuery } from '../hooks/useOffers';
import { MOCK_SETTINGS } from '../data/mockData';
import {
  useActiveTemplateQuery,
  useDeleteTemplateMutation,
  useSetActiveTemplateMutation,
  useTemplatesQuery,
  useUpsertTemplateMutation,
} from '../hooks/useTemplates';
import type { DocumentTemplate, InvoiceElement } from '../types';
import { INITIAL_INVOICE_TEMPLATE, INITIAL_OFFER_TEMPLATE } from '../constants';
import { v4 as uuidv4 } from 'uuid';
import { getTemplatesKind, setTemplatesKind } from '../state/settingsNavigation';
import { parseTemplateFile, serializeTemplate, templateFileName, TEMPLATE_FILE_EXTENSION } from '../utils/templateTransfer';
import { getMonthlyLimitState } from '../services/revenueAlerts';
import { calculateInvoiceTaxSnapshot, resolveInvoiceTaxMode } from '../services/taxMode';

const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(amount);
};

const formatDate = (dateString: string) => {
  return new Date(dateString).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

// --- Dashboard Settings Popover (portal to body with fixed positioning) ---
const DashboardSettingsPopover: React.FC<{
  children: React.ReactNode;
  onSave: (values: Record<string, number>) => void;
  fields: Array<{ key: string; label: string; min?: number; max?: number; step?: number }>;
  values: Record<string, number>;
  dark?: boolean;
}> = ({ children, onSave, fields, values, dark }) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(values);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, right: 0 });

  // Sync draft when opening
  useEffect(() => {
    if (open) setDraft(values);
  }, [open, values]);

  // Compute position from button rect (runs every render while open)
  useEffect(() => {
    if (!open || !buttonRef.current) return;
    const update = () => {
      if (!buttonRef.current) return;
      const rect = buttonRef.current.getBoundingClientRect();
      setPos({
        top: rect.bottom + 8,
        right: window.innerWidth - rect.right,
      });
    };
    update();
    // Reposition on scroll/resize so it stays anchored
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (buttonRef.current?.contains(target) || dropdownRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
        className={`p-1.5 rounded-lg transition-colors ${dark ? 'hover:bg-white/10 text-white/40 hover:text-white/80' : 'hover:bg-gray-100 text-gray-300 hover:text-gray-600'}`}
        title="Einstellungen"
      >
        <Settings2 size={14} />
      </button>
      {open && createPortal(
        <div
          ref={dropdownRef}
          style={{ position: 'fixed', top: pos.top, right: pos.right, zIndex: 9999 }}
          className="bg-white dark:bg-gray-900 text-black dark:text-gray-100 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 p-4 min-w-[260px] animate-scale-in"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="space-y-3">
            {fields.map((f) => (
              <div key={f.key}>
                <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">{f.label}</label>
                <NumberInput
                  min={f.min ?? 1}
                  max={f.max}
                  step={f.step ?? 1}
                  value={draft[f.key] ?? 0}
                  onValueChange={(v) => setDraft({ ...draft, [f.key]: v })}
                  className="w-full bg-gray-100 border border-gray-300 rounded-xl px-3 py-2 text-sm font-mono font-bold text-gray-900 outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                />
              </div>
            ))}
          </div>
          <button
            onClick={() => { onSave(draft); setOpen(false); }}
            className="mt-3 w-full py-2 bg-black text-white rounded-xl text-xs font-bold hover:bg-gray-800 transition-colors"
          >
            Speichern
          </button>
        </div>,
        document.body,
      )}
      {children}
    </>
  );
};

interface ViewProps {
  onNavigate: (page: string) => void;
}

export const DashboardHome: React.FC<ViewProps> = ({ onNavigate }) => {
  const { data: invoices = [] } = useInvoicesQuery();
  const { data: offers = [] } = useOffersQuery();
  const { data: articles = [] } = useArticlesQuery();
  const { data: settingsFromDb } = useSettingsQuery();
  const settings = settingsFromDb ?? MOCK_SETTINGS;
  const setSettingsMutation = useSetSettingsMutation();
  const dash = settings.dashboard;

  const saveDashboardSettings = useCallback((patch: Partial<AppSettings['dashboard']>) => {
    setSettingsMutation.mutate({ ...settings, dashboard: { ...dash, ...patch } });
  }, [settings, dash, setSettingsMutation]);

  const taxMethod = settings.legal.taxAccountingMethod ?? 'soll';

  const kpis = useMemo(() => {
    const snapshotFor = (inv: Invoice) =>
      inv.taxSnapshot ??
      calculateInvoiceTaxSnapshot(
        {
          items: inv.items ?? [],
          taxMode: resolveInvoiceTaxMode(inv.taxMode, settings),
          taxMeta: inv.taxMeta,
        },
        settings,
      );

    const amountFor = (inv: Invoice) => {
      const stored = Number(inv.amount);
      if (Number.isFinite(stored)) return stored;
      return snapshotFor(inv).grossAmount;
    };

    const outstanding = invoices.filter((i) => i.status === 'open' || i.status === 'overdue');
    const overdue = outstanding.filter((i) => i.status === 'overdue');

    const outstandingTotal = outstanding.reduce((acc, inv) => acc + amountFor(inv), 0);
    const overdueTotal = overdue.reduce((acc, inv) => acc + amountFor(inv), 0);

    const now = new Date();
    const dueSoon = outstanding.filter((inv) => {
      if (!inv.dueDate) return false;
      const due = new Date(inv.dueDate);
      if (Number.isNaN(due.getTime())) return false;
      const days = (due.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
      return days >= 0 && days <= dash.dueSoonDays;
    });
    const dueSoonTotal = dueSoon.reduce((acc, inv) => acc + amountFor(inv), 0);

    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const monthIssued = invoices
      .filter((inv) => inv.status !== 'draft')
      .filter((inv) => {
        const d = new Date(inv.date);
        return d.getFullYear() === currentYear && d.getMonth() === currentMonth;
      });
    const monthRevenueNet = monthIssued.reduce(
      (acc, inv) => acc + (inv.items ?? []).reduce((s, it) => s + (Number(it.total) || 0), 0),
      0,
    );

    return {
      outstandingTotal,
      overdueCount: overdue.length,
      overdueTotal,
      dueSoonCount: dueSoon.length,
      dueSoonTotal,
      monthRevenueNet,
      monthIssuedCount: monthIssued.length,
    };
  }, [invoices, settings, dash.dueSoonDays]);

  const monthlyLimit = getMonthlyLimitState(kpis.monthRevenueNet, dash.monthlyRevenueLimit);
  // The bar ends just above the limit and grows with the revenue once that is higher.
  const monthBarMax = Math.max(dash.monthlyRevenueLimit, kpis.monthRevenueNet) * 1.05;
  const monthBarPct = (value: number) => `${Math.max(0, Math.min(100, (value / monthBarMax) * 100))}%`;

  const topCategories = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    const paidThisMonth = invoices
      .filter((inv) => inv.status === 'paid')
      .filter((inv) => {
        const d = new Date(inv.date);
        return d.getFullYear() === currentYear && d.getMonth() === currentMonth;
      });

    const byTitle = new Map<string, { category: string }>();
    for (const a of articles) {
      if (a.title) byTitle.set(a.title.trim(), { category: a.category });
    }

    const bucket = new Map<string, { amount: number; invoiceIds: Set<string> }>();

    const fallback = (settings?.catalog?.categories?.[0]?.name ?? 'Sonstiges').trim() || 'Sonstiges';

    for (const inv of paidThisMonth) {
      for (const item of inv.items ?? []) {
        const key = (item.description ?? '').trim();
        const match = byTitle.get(key);
        const category = (item.category ?? match?.category ?? fallback).trim() || fallback;
        const entry = bucket.get(category) ?? { amount: 0, invoiceIds: new Set<string>() };
        entry.amount += Number(item.total ?? 0);
        entry.invoiceIds.add(inv.id);
        bucket.set(category, entry);
      }
    }

    const list = Array.from(bucket.entries()).map(([category, data]) => ({
      category,
      amount: data.amount,
      invoiceCount: data.invoiceIds.size,
    }));

    list.sort((a, b) => b.amount - a.amount);
    return list.slice(0, dash.topCategoriesLimit);
  }, [invoices, articles, settings, dash.topCategoriesLimit]);

  const payments = useMemo(() => {
    const rows: Array<{
      invoiceId: string;
      invoiceNumber: string;
      client: string;
      date: string;
      amount: number;
      method: string;
    }> = [];

    for (const inv of invoices) {
      for (const p of inv.payments ?? []) {
        rows.push({
          invoiceId: inv.id,
          invoiceNumber: inv.number,
          client: inv.client,
          date: p.date,
          amount: Number(p.amount) || 0,
          method: p.method,
        });
      }
    }

    rows.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
    return rows;
  }, [invoices]);

  const paymentsThisMonth = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    return payments.filter((p) => {
      const d = new Date(p.date);
      return d.getFullYear() === y && d.getMonth() === m;
    });
  }, [payments]);

  const paymentsThisMonthGross = useMemo(
    () => paymentsThisMonth.reduce((acc, p) => acc + (Number(p.amount) || 0), 0),
    [paymentsThisMonth],
  );

  const paymentsLastMonthGross = useMemo(() => {
    const now = new Date();
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const y = lastMonth.getFullYear();
    const m = lastMonth.getMonth();
    return payments
      .filter((p) => {
        const d = new Date(p.date);
        return d.getFullYear() === y && d.getMonth() === m;
      })
      .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  }, [payments]);

  const paymentTrend = useMemo(() => {
    if (paymentsLastMonthGross <= 0) return null;
    const change = ((paymentsThisMonthGross - paymentsLastMonthGross) / paymentsLastMonthGross) * 100;
    return Math.round(change);
  }, [paymentsThisMonthGross, paymentsLastMonthGross]);

  const offerPipeline = useMemo(() => {
    const published = offers.filter((o) => Boolean(o.sharePublishedAt || o.shareToken));
    const declined = published.filter((o) => o.shareDecision === 'declined');
    const accepted = published.filter((o) => o.shareDecision === 'accepted');
    const active = published.filter((o) => o.shareDecision !== 'declined');

    const potentialNet = active.reduce(
      (acc, o) => acc + (o.items ?? []).reduce((s, it) => s + (Number(it.total) || 0), 0),
      0,
    );

    return {
      publishedCount: published.length,
      activeCount: active.length,
      acceptedCount: accepted.length,
      declinedCount: declined.length,
      potentialNet,
    };
  }, [offers]);

  const taxEstimate = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();

    const periodLabel = now.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    const dueDate = new Date(y, m + 1, 10);
    const dueLabel = dueDate.toLocaleDateString('de-DE', { day: '2-digit', month: 'long' });
    const snapshotFor = (inv: Invoice) =>
      inv.taxSnapshot ??
      calculateInvoiceTaxSnapshot(
        {
          items: inv.items ?? [],
          taxMode: resolveInvoiceTaxMode(inv.taxMode, settings),
          taxMeta: inv.taxMeta,
        },
        settings,
      );

    if (taxMethod === 'ist') {
      // Ist: based on payments, capped by invoice gross and split by invoice VAT ratio.
      const byInvoice = new Map<string, number>();
      for (const inv of invoices) {
        const paidInMonth = (inv.payments ?? []).filter((p) => {
          const d = new Date(p.date);
          return d.getFullYear() === y && d.getMonth() === m;
        });
        if (paidInMonth.length === 0) continue;
        const sum = paidInMonth.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
        const prev = byInvoice.get(inv.id) ?? 0;
        byInvoice.set(inv.id, prev + sum);
      }
      let gross = 0;
      let vat = 0;
      for (const inv of invoices) {
        const paid = byInvoice.get(inv.id) ?? 0;
        if (paid <= 0) continue;
        const snap = snapshotFor(inv);
        const grossCap = Math.max(0, Number(snap.grossAmount) || 0);
        const applied = Math.min(paid, Number.isFinite(grossCap) && grossCap > 0 ? grossCap : paid);
        gross += applied;
        const vatRatio = grossCap > 0 ? Math.max(0, (Number(snap.vatAmount) || 0) / grossCap) : 0;
        vat += applied * vatRatio;
      }
      vat = Math.max(0, vat);
      const net = Math.max(0, gross - vat);
      return { periodLabel, net, vat, gross, dueLabel };
    }

    // Soll: based on issued invoices in month.
    const issued = invoices
      .filter((inv) => inv.status !== 'draft')
      .filter((inv) => {
        const d = new Date(inv.date);
        return d.getFullYear() === y && d.getMonth() === m;
      });

    const net = issued.reduce((acc, inv) => acc + (snapshotFor(inv).netAmount || 0), 0);
    const vat = issued.reduce((acc, inv) => acc + (snapshotFor(inv).vatAmount || 0), 0);
    const gross = issued.reduce((acc, inv) => acc + (snapshotFor(inv).grossAmount || 0), 0);
    return { periodLabel, net, vat, gross, dueLabel };
  }, [invoices, settings, taxMethod]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pb-8">
      
      {/* 1. Dark Card - Open Invoices / Liquidity */}
      <div className="md:col-span-2 xl:col-span-3"><RevenueLimitsCard compact /></div>
      <div className="bg-[#1c1c1c] rounded-[2.5rem] p-8 text-white relative overflow-hidden min-h-[420px] flex flex-col justify-between group shadow-xl animate-enter premium-hover">
         {/* Decorative elements */}
         <div className="absolute top-0 right-0 w-64 h-64 bg-accent rounded-full blur-[100px] opacity-10 group-hover:opacity-20 transition-opacity duration-700"></div>

         <div className="relative z-10">
             <div className="flex justify-between items-start mb-12">
                 <div className="p-3 bg-white/10 rounded-2xl backdrop-blur-md border border-white/10">
                    <TrendingUp size={24} className="text-accent" />
                 </div>
                 <div className="flex gap-2 items-center">
                     <DashboardSettingsPopover
                       dark
                       fields={[{ key: 'dueSoonDays', label: 'Fällig in X Tagen', min: 1, max: 90 }]}
                       values={{ dueSoonDays: dash.dueSoonDays }}
                       onSave={(v) => saveDashboardSettings({ dueSoonDays: v.dueSoonDays })}
                     ><span /></DashboardSettingsPopover>
                     <button onClick={() => onNavigate('documents')} className="px-3 py-1.5 rounded-lg border border-white/10 flex items-center gap-2 hover:bg-white/10 transition-colors text-xs font-bold">
                         Alle ansehen <ArrowUpRight size={14} />
                     </button>
                 </div>
             </div>

             <div className="mb-4">
                 <p className="text-gray-400 text-sm font-bold uppercase tracking-wider mb-2">Offene Forderungen</p>
                 <h2 className="text-5xl font-mono font-bold tracking-tight mb-4">{formatCurrency(kpis.outstandingTotal)}</h2>
                 
                 <div className="flex flex-col gap-3">
                     <div className="flex items-center justify-between bg-white/5 p-3 rounded-xl border border-white/5 hover:bg-white/10 transition-colors">
                        <div className="flex items-center gap-3">
                            <div className="w-2 h-2 rounded-full bg-error shadow-[0_0_10px_rgba(220,38,38,0.5)]"></div>
                            <span className="text-sm font-bold text-gray-200">Überfällig ({kpis.overdueCount})</span>
                        </div>
                        <span className="font-mono font-bold text-error">{formatCurrency(kpis.overdueTotal)}</span>
                     </div>
                     <div className="flex items-center justify-between bg-white/5 p-3 rounded-xl border border-white/5 hover:bg-white/10 transition-colors">
                        <div className="flex items-center gap-3">
                            <div className="w-2 h-2 rounded-full bg-accent shadow-[0_0_10px_rgba(217,249,68,0.5)]"></div>
                            <span className="text-sm font-bold text-gray-200">Fällig in {dash.dueSoonDays} Tagen ({kpis.dueSoonCount})</span>
                        </div>
                        <span className="font-mono font-bold text-accent">{formatCurrency(kpis.dueSoonTotal)}</span>
                     </div>
                 </div>
             </div>
         </div>

         <div className="relative z-10 pt-6 border-t border-white/10">
             <div className="flex justify-between items-end">
                <div>
                     <p className="text-gray-500 text-xs font-medium">Liquiditätsprognose</p>
                     {paymentTrend !== null ? (
                       <p className="text-white text-sm font-bold flex items-center gap-2 mt-1">
                          <span className={`${paymentTrend >= 0 ? 'bg-success/20 text-success' : 'bg-error/20 text-error'} px-1.5 py-1 rounded text-[10px] flex items-center gap-0.5`}>
                            {paymentTrend >= 0 ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
                            {paymentTrend >= 0 ? '+' : ''}{paymentTrend}%
                          </span>
                          zum Vormonat
                       </p>
                     ) : (
                       <p className="text-gray-500 text-xs mt-1">Keine Vormonatsdaten</p>
                     )}
                </div>
                <button
                    onClick={() => onNavigate('documents?kind=invoice')}
                    className="bg-accent text-black px-6 py-3 rounded-xl font-bold text-sm hover:bg-accent-hover hover:scale-105 active:scale-95 transition-all shadow-lg shadow-accent/20"
                >
                    Mahnung senden
                </button>
             </div>
         </div>
      </div>

      {/* 2. White Card - Revenue / Bestsellers */}
      <div className="bg-white rounded-[2.5rem] p-8 text-black relative overflow-hidden min-h-[420px] flex flex-col shadow-sm animate-enter delay-100 premium-hover">
          <div className="flex justify-between items-start mb-8">
             <div>
                <h3 className="text-2xl font-black mb-1">Umsatz (aktueller Monat)</h3>
                <p className="text-gray-400 text-xs font-bold uppercase">Laufendes Geschäftsjahr</p>
             </div>
             <div className="flex items-center gap-2">
                 <DashboardSettingsPopover
                   fields={[
                     { key: 'monthlyRevenueLimit', label: 'Monatsgrenze (€, 0 = aus)', min: 0, step: 50 },
                     { key: 'topCategoriesLimit', label: 'Top Kategorien (Anzahl)', min: 1, max: 20 },
                   ]}
                   values={{ monthlyRevenueLimit: dash.monthlyRevenueLimit, topCategoriesLimit: dash.topCategoriesLimit }}
                   onSave={(v) => saveDashboardSettings({ monthlyRevenueLimit: Math.max(0, v.monthlyRevenueLimit ?? 0), topCategoriesLimit: v.topCategoriesLimit })}
                 ><span /></DashboardSettingsPopover>
                 <div className="p-3 bg-gray-50 rounded-2xl">
                     <Euro size={24} className="text-black" />
                 </div>
             </div>
          </div>

          <div className="mb-8">
              <h2 className="text-5xl font-mono font-bold mb-2">{formatCurrency(kpis.monthRevenueNet)}</h2>
              <p className="text-xs text-gray-400 font-bold uppercase tracking-wider mt-2">
                Gestellte Rechnungen: {kpis.monthIssuedCount}
              </p>
              {monthlyLimit && (
                <div className="relative w-full bg-gray-100 h-3 rounded-full mt-4">
                  <div
                    className={`absolute inset-y-0 left-0 rounded-full ${monthlyLimit.reached ? 'bg-error' : 'bg-black'}`}
                    style={{ width: monthBarPct(kpis.monthRevenueNet) }}
                  />
                  <div
                    className="absolute -top-1 h-5 w-0.5 bg-gray-500"
                    style={{ left: monthBarPct(monthlyLimit.limit) }}
                    title={`Monatsgrenze ${formatCurrency(monthlyLimit.limit)}`}
                  />
                </div>
              )}
              {monthlyLimit && (
                <div
                  className={`mt-4 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold ${
                    monthlyLimit.reached ? 'bg-error-bg border-error/30 text-error' : 'bg-gray-50 border-gray-100 text-gray-600'
                  }`}
                >
                  {monthlyLimit.reached ? (
                    <AlertTriangle size={16} className="shrink-0" />
                  ) : (
                    <CheckCircle size={16} className="shrink-0" />
                  )}
                  <span>
                    {!monthlyLimit.reached
                      ? `Monatsgrenze ${formatCurrency(monthlyLimit.limit)}: noch ${formatCurrency(monthlyLimit.remaining)}`
                      : monthlyLimit.exceededBy > 0
                        ? `Monatsgrenze ${formatCurrency(monthlyLimit.limit)} um ${formatCurrency(monthlyLimit.exceededBy)} überschritten`
                        : `Monatsgrenze ${formatCurrency(monthlyLimit.limit)} erreicht`}
                  </span>
                </div>
              )}
          </div>

          <div className="flex-1 flex flex-col justify-end gap-4">
              <h4 className="font-bold text-sm text-gray-900">Top Einnahmequellen</h4>
              
              <div className="space-y-3">
                  {topCategories.length === 0 ? (
                    <div className="p-3 border border-gray-100 rounded-2xl text-sm text-gray-400">
                      Noch keine Umsätze in diesem Monat.
                    </div>
                  ) : (
                    topCategories.map((row) => {
                      const initials = row.category
                        .split(/\s+/)
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((s) => s[0]!.toUpperCase())
                        .join('');

                      return (
                        <button
                          type="button"
                          key={row.category}
                          onClick={() => onNavigate(`articles?query=${encodeURIComponent(row.category)}`)}
                          className="w-full flex items-center justify-between gap-3 p-3 border border-gray-100 rounded-2xl hover:bg-gray-50 transition-colors cursor-pointer text-left"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="w-10 h-10 rounded-xl bg-gray-100 text-gray-700 flex items-center justify-center font-bold text-xs shrink-0">
                              {initials || '—'}
                            </div>
                            <div className="min-w-0">
                              <span className="font-bold text-sm block truncate">{row.category}</span>
                              <span className="text-[10px] text-gray-400 font-bold">
                                {row.invoiceCount} Rechnung(en)
                              </span>
                            </div>
                          </div>
                          <span className="font-mono font-bold text-base shrink-0 whitespace-nowrap">{formatCurrency(row.amount)}</span>
                        </button>
                      );
                    })
                  )}
              </div>

              <div className="mt-5 p-4 rounded-2xl border border-gray-100 bg-gray-50">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Pipeline (Angebote)</p>
                    <p className="text-sm font-bold text-gray-900">Potenzial (Netto)</p>
                  </div>
                  <div className="text-lg font-mono font-bold text-gray-900">{formatCurrency(offerPipeline.potentialNet)}</div>
                </div>
                <div className="text-[10px] text-gray-500 font-bold">
                  Basis: veröffentlicht/verschickt (Portal) • Offen: {offerPipeline.activeCount} • Angenommen: {offerPipeline.acceptedCount} • Abgelehnt: {offerPipeline.declinedCount}
                </div>
              </div>
          </div>
      </div>

      {/* 3. Lime Card - Recent Payments */}
      <div className="bg-accent rounded-[2.5rem] p-8 text-black min-h-[350px] flex flex-col shadow-sm relative overflow-hidden group animate-enter delay-200 premium-hover">
          <div className="absolute top-0 right-0 w-48 h-48 bg-white opacity-20 rounded-full blur-[60px] transform translate-x-10 -translate-y-10 group-hover:scale-110 transition-transform duration-700"></div>
          
          <div className="flex justify-between items-center mb-6 relative z-10">
              <h3 className="text-xl font-black flex items-center gap-2">
                 <CheckCircle size={20} className="text-black/80" />
                 Zahlungseingänge
              </h3>
              <div className="flex items-center gap-2">
                  <DashboardSettingsPopover
                    fields={[{ key: 'recentPaymentsLimit', label: 'Angezeigte Zahlungen', min: 1, max: 20 }]}
                    values={{ recentPaymentsLimit: dash.recentPaymentsLimit }}
                    onSave={(v) => saveDashboardSettings({ recentPaymentsLimit: v.recentPaymentsLimit })}
                  ><span /></DashboardSettingsPopover>
                  <button onClick={() => onNavigate('finance')} className="w-10 h-10 rounded-full bg-black/5 flex items-center justify-center hover:bg-black/10 transition-colors">
                      <ArrowUpRight size={18} />
                  </button>
              </div>
          </div>

          <div className="space-y-2 relative z-10">
              {payments.length === 0 ? (
                <div className="p-4 bg-white/40 backdrop-blur-sm rounded-2xl border border-white/20 text-sm font-bold opacity-70">
                  Noch keine Zahlungen erfasst.
                </div>
              ) : (
                payments.slice(0, dash.recentPaymentsLimit).map((item) => (
                  <div
                    key={`${item.invoiceId}:${item.date}:${item.amount}`}
                    className="flex items-center justify-between p-3 bg-white/40 backdrop-blur-sm rounded-2xl border border-white/20 hover:bg-white/60 transition-colors cursor-pointer hover:scale-[1.02]"
                    onClick={() =>
                      onNavigate(`documents?kind=invoice&id=${encodeURIComponent(item.invoiceId)}`)
                    }
                    title={`${item.invoiceNumber} — ${item.client}`}
                  >
                      <div className="min-w-0">
                          <p className="text-xs font-bold opacity-60 mb-0.5">{formatDate(item.date)}</p>
                          <p className="text-sm font-bold truncate">{item.client}</p>
                          <p className="text-[10px] font-bold opacity-50 truncate">{item.invoiceNumber}</p>
                      </div>
                      <div className="text-right">
                          <p className="text-base font-mono font-bold">{formatCurrency(item.amount)}</p>
                          <div className="flex items-center justify-end gap-1 opacity-50">
                             <CreditCard size={10} />
                             <p className="text-[10px] font-bold">{item.method}</p>
                          </div>
                      </div>
                  </div>
                ))
              )}
          </div>
          
          <div className="mt-auto pt-6 flex justify-between items-end relative z-10">
               <div>
                   <p className="text-xs font-bold opacity-50 uppercase">Dieser Monat (Zahlungen)</p>
                   <p className="text-2xl font-mono font-bold">{formatCurrency(paymentsThisMonthGross)}</p>
               </div>
          </div>
      </div>

      {/* 4. Info Card - Taxes (Umsatzsteuer) */}
      <div className="bg-info rounded-[2.5rem] p-6 text-black min-h-[350px] flex flex-col shadow-sm relative overflow-hidden animate-enter delay-300 premium-hover">
           <div className="flex justify-between items-center mb-8">
              <h3 className="text-xl font-black flex items-center gap-2">
                 <PieChart size={20} />
                 Steuerschätzung
              </h3>
              <div className="bg-white/20 px-3 py-1 rounded-full text-xs font-bold text-black/80">
                  {taxEstimate.periodLabel}
              </div>
          </div>

          <div className="flex-1 flex flex-col justify-center">
              <div className="text-center mb-8">
                  <p className="text-xs font-bold opacity-60 uppercase tracking-widest mb-2">
                    {taxEstimate.vat <= 0 ? 'Keine voraussichtliche Umsatzsteuer' : 'Voraussichtliche Umsatzsteuer'}
                  </p>
                  <h2 className="text-5xl font-mono font-bold">{formatCurrency(taxEstimate.vat)}</h2>
                  {taxEstimate.vat > 0 && (
                    <p className="text-xs font-bold mt-2 bg-black/5 inline-block px-3 py-1 rounded-full text-black/60">
                      Fällig am {taxEstimate.dueLabel}
                    </p>
                  )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                  <div className="bg-white/20 backdrop-blur-sm rounded-2xl p-4 border border-white/10 hover:bg-white/30 transition-colors">
                      <p className="text-[10px] font-bold opacity-60 uppercase mb-1">Netto-Basis ({taxMethod === 'ist' ? 'Ist' : 'Soll'})</p>
                      <p className="text-lg font-mono font-bold">{formatCurrency(taxEstimate.net)}</p>
                  </div>
                  <div className="bg-white/20 backdrop-blur-sm rounded-2xl p-4 border border-white/10 hover:bg-white/30 transition-colors">
                      <p className="text-[10px] font-bold opacity-60 uppercase mb-1">Brutto</p>
                      <p className="text-lg font-mono font-bold">{formatCurrency(taxEstimate.gross)}</p>
                  </div>
              </div>
          </div>
      </div>

    </div>
  );
};

export const TemplatesView: React.FC<{
    onOpenEditor: (type: 'invoice' | 'offer', templateId?: string) => void;
    /** Shown inside the settings: no own card, smaller heading. */
    embedded?: boolean;
}> = ({ onOpenEditor, embedded = false }) => {
    const [activeTab, setActiveTabState] = useState<'invoice' | 'offer'>(getTemplatesKind);
    const setActiveTab = (kind: 'invoice' | 'offer') => {
        setTemplatesKind(kind);
        setActiveTabState(kind);
    };
    const importInputRef = useRef<HTMLInputElement>(null);
    const [transferMessage, setTransferMessage] = useState<{ ok: boolean; text: string } | null>(null);
    const { data: templates = [], isLoading } = useTemplatesQuery(activeTab);
    const { data: activeTemplate } = useActiveTemplateQuery(activeTab);
    const setActiveTemplateMutation = useSetActiveTemplateMutation();
    const upsertTemplateMutation = useUpsertTemplateMutation();
    const deleteTemplateMutation = useDeleteTemplateMutation();

    const kindLabel = activeTab === 'offer' ? 'Angebotsvorlage' : 'Rechnungsvorlage';
    const defaultElements = (activeTab === 'offer' ? INITIAL_OFFER_TEMPLATE : INITIAL_INVOICE_TEMPLATE) as InvoiceElement[];

    const handleDeleteTemplate = async (t: { id: string; name: string }) => {
        const isDefault = t.id === activeTemplate?.id;
        const confirmed = window.confirm(
            isDefault
                ? `"${t.name}" ist die Standardvorlage. Nach dem Löschen wird das eingebaute Standardlayout verwendet. Wirklich löschen?`
                : `Vorlage "${t.name}" wirklich löschen?`,
        );
        if (!confirmed) return;
        try {
            await deleteTemplateMutation.mutateAsync(t.id);
        } catch (e) {
            alert(`Vorlage löschen fehlgeschlagen: ${String(e)}`);
        }
    };

    const saveNewTemplate = async (name: string, elements: InvoiceElement[]) => {
        const ts = new Date().toISOString();
        const template: DocumentTemplate = {
            id: uuidv4(),
            kind: activeTab,
            name,
            elements: structuredClone(elements),
            createdAt: ts,
            updatedAt: ts,
        };
        const saved = await upsertTemplateMutation.mutateAsync(template);
        // The very first template becomes the default; later ones never switch it silently.
        if (!activeTemplate) {
            await setActiveTemplateMutation.mutateAsync({ kind: activeTab, templateId: saved.id });
        }
        return saved;
    };

    const handleCreateNewTemplate = async () => {
        try {
            const saved = await saveNewTemplate(`Neue ${kindLabel}`, defaultElements);
            onOpenEditor(activeTab, saved.id);
        } catch (e) {
            alert(`Vorlage anlegen fehlgeschlagen: ${String(e)}`);
        }
    };

    const handleExportTemplate = (t: { kind: 'invoice' | 'offer'; name: string; elements: unknown }) => {
        const blob = new Blob([serializeTemplate({ kind: t.kind, name: t.name, elements: t.elements as InvoiceElement[] })], {
            type: 'application/json',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = templateFileName(t.name);
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const handleImportFile = async (file: File) => {
        setTransferMessage(null);
        try {
            const imported = parseTemplateFile(await file.text());
            const ts = new Date().toISOString();
            const template: DocumentTemplate = {
                id: uuidv4(),
                kind: imported.kind,
                name: imported.name,
                elements: imported.elements,
                createdAt: ts,
                updatedAt: ts,
            };
            await upsertTemplateMutation.mutateAsync(template);
            setActiveTab(imported.kind);
            setTransferMessage({
                ok: true,
                text: `"${imported.name}" wurde als ${imported.kind === 'offer' ? 'Angebotsvorlage' : 'Rechnungsvorlage'} importiert.`,
            });
        } catch (e) {
            setTransferMessage({
                ok: false,
                text: `Import fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`,
            });
        }
    };

    const handleDuplicateTemplate = async (t: { name: string; elements: unknown }) => {
        try {
            await saveNewTemplate(`${t.name} (Kopie)`, t.elements as InvoiceElement[]);
        } catch (e) {
            alert(`Vorlage duplizieren fehlgeschlagen: ${String(e)}`);
        }
    };

    const isBusy = upsertTemplateMutation.isPending || setActiveTemplateMutation.isPending;
    const iconAction =
        'w-9 h-9 rounded-full flex items-center justify-center bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-200 hover:border-black hover:text-black dark:hover:border-gray-300 transition-colors';

    return (
        <div className={embedded ? 'animate-enter' : 'bg-white dark:bg-gray-900 rounded-[2.5rem] shadow-sm p-8 min-h-[80vh] animate-enter'}>
            <div className="flex flex-wrap items-center justify-between mb-8 gap-4">
                <div className="min-w-0">
                    <h3 className={`font-bold text-gray-900 dark:text-gray-100 mb-1 ${embedded ? 'text-xl' : 'text-2xl'}`}>Vorlagen</h3>
                    <p className="text-sm text-gray-500">
                        Die mit <Star size={12} className="inline -mt-0.5 fill-accent text-black" /> markierte Vorlage wird für neue {activeTab === 'offer' ? 'Angebote' : 'Rechnungen'} verwendet.
                    </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                <input
                    ref={importInputRef}
                    type="file"
                    accept={`${TEMPLATE_FILE_EXTENSION},.json,application/json`}
                    className="hidden"
                    aria-label="Vorlagendatei auswählen"
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) void handleImportFile(file);
                    }}
                />
                <button
                    onClick={() => importInputRef.current?.click()}
                    disabled={isBusy}
                    className="h-9 px-4 rounded-full border border-gray-200 dark:border-gray-600 text-xs font-bold text-gray-600 dark:text-gray-200 hover:border-black dark:hover:border-gray-300 flex items-center gap-1.5 transition-colors disabled:opacity-50"
                    title="Vorlage aus Datei importieren"
                >
                    <Upload size={14} /> Importieren
                </button>
                <div className="bg-gray-100 dark:bg-gray-800 p-1 rounded-full flex items-center">
                    {(['invoice', 'offer'] as const).map((tab) => (
                        <button
                            key={tab}
                            onClick={() => setActiveTab(tab)}
                            className={`px-6 py-2 rounded-full text-xs font-bold transition-all ${activeTab === tab ? 'bg-white dark:bg-gray-700 shadow text-black dark:text-gray-100' : 'text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300'}`}
                        >
                            {tab === 'invoice' ? 'Rechnungen' : 'Angebote'}
                        </button>
                    ))}
                </div>
                </div>
            </div>

            {transferMessage && (
                <div
                    role="status"
                    className={`mb-6 rounded-2xl p-3 text-sm font-medium flex items-start justify-between gap-3 ${transferMessage.ok ? 'bg-success-bg text-success' : 'bg-error-bg text-error'}`}
                >
                    <span>{transferMessage.text}</span>
                    <button onClick={() => setTransferMessage(null)} aria-label="Hinweis schließen" className="shrink-0">
                        <X size={16} />
                    </button>
                </div>
            )}

            <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-6">
                {/* Create new */}
                <button
                    onClick={() => void handleCreateNewTemplate()}
                    disabled={isBusy}
                    className="min-h-[22rem] rounded-[2rem] border-2 border-dashed border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 flex flex-col items-center justify-center gap-4 hover:border-black dark:hover:border-gray-400 transition-colors group disabled:opacity-50"
                >
                    <span className="w-14 h-14 bg-white dark:bg-gray-700 rounded-full flex items-center justify-center shadow-sm">
                        <Plus size={22} className="text-gray-400 group-hover:text-black dark:group-hover:text-white" />
                    </span>
                    <span className="font-bold text-gray-500 group-hover:text-black dark:group-hover:text-white text-center px-4">
                        Neue {kindLabel}
                    </span>
                    <span className="text-xs text-gray-400 px-6 text-center">Startet mit dem Standardlayout</span>
                </button>

                {/* Built-in layout, shown while no own template is the default */}
                {!isLoading && !activeTemplate && (
                    <div className="rounded-[2rem] border border-gray-200 dark:border-gray-700 p-4 flex flex-col gap-3">
                        <div className="px-2 pt-2 pb-1">
                            <TemplateThumbnail elements={defaultElements} />
                        </div>
                        <div className="px-2 pb-1">
                            <div className="flex items-center gap-2">
                                <Star size={14} className="fill-accent text-black shrink-0" />
                                <h4 className="font-bold dark:text-gray-100 truncate">Standardlayout</h4>
                            </div>
                            <p className="text-xs text-gray-500 mt-0.5">Eingebaut · wird verwendet, solange keine eigene Vorlage Standard ist</p>
                        </div>
                    </div>
                )}

                {templates.map((t) => {
                    const isDefault = t.id === activeTemplate?.id;
                    return (
                        <div
                            key={t.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => onOpenEditor(activeTab, t.id)}
                            onKeyDown={(e) => { if (e.key === 'Enter') onOpenEditor(activeTab, t.id); }}
                            className={`group rounded-[2rem] border p-4 flex flex-col gap-3 cursor-pointer transition-colors ${isDefault ? 'border-black dark:border-gray-300' : 'border-gray-200 dark:border-gray-700 hover:border-gray-400'}`}
                        >
                            <div className="relative px-2 pt-2 pb-1">
                                <TemplateThumbnail elements={t.elements as InvoiceElement[]} />
                                <div className="absolute inset-0 flex flex-wrap items-end content-end justify-end gap-2 p-4 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                                    <button
                                        onClick={(e) => { e.stopPropagation(); void handleDuplicateTemplate(t); }}
                                        disabled={isBusy}
                                        title="Duplizieren"
                                        className={iconAction}
                                    >
                                        <Copy size={15} />
                                    </button>
                                    <button
                                        onClick={(e) => { e.stopPropagation(); handleExportTemplate(t); }}
                                        title="Exportieren"
                                        aria-label="Exportieren"
                                        className={iconAction}
                                    >
                                        <Download size={15} />
                                    </button>
                                    <button
                                        onClick={(e) => { e.stopPropagation(); void handleDeleteTemplate(t); }}
                                        title="Löschen"
                                        className={`${iconAction} hover:!border-error hover:!text-error`}
                                    >
                                        <Trash2 size={15} />
                                    </button>
                                    <span className="h-9 px-4 rounded-full bg-black text-white text-xs font-bold flex items-center gap-1.5">
                                        <Pencil size={13} /> Bearbeiten
                                    </span>
                                </div>
                            </div>
                            <div className="px-2 pb-1 flex items-start gap-2">
                                <div className="flex-1 min-w-0">
                                    <h4 className="font-bold dark:text-gray-100 truncate" title={t.name}>{t.name}</h4>
                                    <p className="text-xs text-gray-500 mt-0.5">
                                        Geändert {new Date(t.updatedAt).toLocaleDateString('de-DE')}
                                    </p>
                                </div>
                                {isDefault ? (
                                    <span className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full bg-accent text-black text-[11px] font-bold">
                                        <Star size={11} className="fill-black" /> Standard
                                    </span>
                                ) : (
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            void setActiveTemplateMutation.mutateAsync({ kind: activeTab, templateId: t.id });
                                        }}
                                        disabled={isBusy}
                                        className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 text-[11px] font-bold hover:border-black dark:hover:border-gray-300 transition-colors"
                                        title="Für neue Dokumente verwenden"
                                    >
                                        <Star size={11} /> Als Standard
                                    </button>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};
