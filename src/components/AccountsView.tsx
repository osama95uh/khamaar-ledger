import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Lang, TranslationKey } from '../i18n/translations.ts';
import {
  buildFlockPnL,
  buildMonthlyExpensesByCategory,
  buildMonthlyPnL,
  daysElapsed,
  formatDateShort,
  formatTaka,
  todayISO,
} from '../lib/farmCalculations.ts';
import type { ExpenseCategory, FarmStateSnapshot } from '../types/farm.ts';
import { HairlineEmptyStateSketch } from './HairlineArtwork.tsx';
import { Modal } from './Modal.tsx';

interface AccountsViewProps {
  data: FarmStateSnapshot;
  lang: Lang;
  t: (k: TranslationKey) => string;
  openCreateModal: boolean;
  onOpenCreateChange: (open: boolean) => void;
  onCreateExpense: (payload: Record<string, unknown>) => Promise<void>;
  onDeleteExpense: (id: number) => Promise<void>;
  onExportBackup: () => Promise<void>;
  onRestoreBackup: (payload: unknown) => Promise<void>;
  onResetData: () => Promise<void>;
  incomingBackupFile?: File | null;
  onClearIncomingBackupFile?: () => void;
}

const CATEGORIES: ExpenseCategory[] = [
  'feed',
  'electricity',
  'medicine',
  'egg_purchase',
  'bird_purchase',
  'other',
];

const CATEGORY_COLORS: Record<ExpenseCategory, string> = {
  feed: '#059669',
  electricity: '#D97706',
  medicine: '#0284C7',
  egg_purchase: '#0D9488',
  bird_purchase: '#EA580C',
  other: '#64748B',
};

function formatCompactTaka(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '';
  if (val >= 1000) {
    const k = val / 1000;
    return `৳${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `৳${Math.round(val)}`;
}

export function AccountsView({
  data,
  lang,
  t,
  openCreateModal,
  onOpenCreateChange,
  onCreateExpense,
  onDeleteExpense,
  onExportBackup,
  onRestoreBackup,
  onResetData,
  incomingBackupFile,
  onClearIncomingBackupFile,
}: AccountsViewProps) {
  const [category, setCategory] = useState<ExpenseCategory>('feed');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(todayISO());
  const [flockId, setFlockId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [description, setDescription] = useState('');
  const [expError, setExpError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [confirmDeleteExpenseId, setConfirmDeleteExpenseId] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    payload: Record<string, unknown>;
    counts: { batches: number; flocks: number; eggLogs: number; sales: number; expenses: number };
  } | null>(null);
  const [restoreError, setRestoreError] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [chartView, setChartView] = useState<'all' | 'compare' | ExpenseCategory>('all');
  const [selectedChartMonth, setSelectedChartMonth] = useState<string | null>(null);

  const totalSales = data.sales.reduce((s, x) => s + x.totalAmount, 0);
  const totalExpenses = data.expenses.reduce((s, e) => s + e.amount, 0);
  const netProfit = totalSales - totalExpenses;
  const totalHatched = data.batches.reduce((s, b) => s + b.hatchedChicks, 0);
  const avgChickCost = totalHatched > 0 ? totalExpenses / totalHatched : 0;

  const categoryTotals = useMemo(() => {
    const map = new Map<ExpenseCategory, number>();
    for (const c of CATEGORIES) map.set(c, 0);
    for (const e of data.expenses) {
      map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
    }
    return CATEGORIES.map((c) => ({ category: c, amount: map.get(c) ?? 0 })).filter(
      (row) => row.amount > 0
    );
  }, [data.expenses]);

  const maxCatAmt = Math.max(1, ...categoryTotals.map((c) => c.amount));
  const monthlyPnL = buildMonthlyPnL(data.sales, data.expenses);
  const monthlyExpensesChartData = useMemo(
    () => buildMonthlyExpensesByCategory(data.expenses, lang),
    [data.expenses, lang]
  );
  const activeChartCategories = useMemo(
    () =>
      CATEGORIES.filter((cat) =>
        monthlyExpensesChartData.some((row) => row[cat] > 0)
      ),
    [monthlyExpensesChartData]
  );
  const resolvedChartView: 'all' | 'compare' | ExpenseCategory =
    chartView === 'compare' && activeChartCategories.length <= 1
      ? 'all'
      : chartView !== 'all' &&
          chartView !== 'compare' &&
          !activeChartCategories.includes(chartView)
        ? 'all'
        : chartView;
  const focusedMonthRow = useMemo(() => {
    if (monthlyExpensesChartData.length === 0) return null;
    if (selectedChartMonth) {
      const found = monthlyExpensesChartData.find((r) => r.month === selectedChartMonth);
      if (found) return found;
    }
    return monthlyExpensesChartData[monthlyExpensesChartData.length - 1];
  }, [monthlyExpensesChartData, selectedChartMonth]);
  const flockPnL = useMemo(
    () => buildFlockPnL(data.flocks, data.sales, data.expenses),
    [data.flocks, data.sales, data.expenses]
  );

  function getCategoryLabel(cat: ExpenseCategory) {
    if (cat === 'feed') return t('catFeed');
    if (cat === 'electricity') return t('catElectricity');
    if (cat === 'medicine') return t('catMedicine');
    if (cat === 'egg_purchase') return t('catEggPurchase');
    if (cat === 'bird_purchase') return t('catBirdPurchase');
    return t('catOther');
  }

  function openExpenseForFlock(targetFlockId?: number) {
    setFlockId(targetFlockId ? String(targetFlockId) : '');
    setBatchId('');
    setExpenseDate(todayISO());
    setExpError('');
    onOpenCreateChange(true);
  }

  const inspectBackupFile = useCallback(
    async (file: File) => {
      setRestoreError('');
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          setRestoreError(t('restoreInvalidFile'));
          return;
        }
        const obj = parsed as Record<string, unknown>;
        const hasAnySection =
          Array.isArray(obj.batches) ||
          Array.isArray(obj.flocks) ||
          Array.isArray(obj.eggLogs) ||
          Array.isArray(obj.sales) ||
          Array.isArray(obj.expenses) ||
          Array.isArray(obj.feedRecipes) ||
          Array.isArray(obj.flockPhotos);
        if (!hasAnySection) {
          setRestoreError(t('restoreInvalidFile'));
          return;
        }

        setPendingRestore({
          fileName: file.name,
          payload: obj,
          counts: {
            batches: Array.isArray(obj.batches) ? obj.batches.length : 0,
            flocks: Array.isArray(obj.flocks) ? obj.flocks.length : 0,
            eggLogs: Array.isArray(obj.eggLogs) ? obj.eggLogs.length : 0,
            sales: Array.isArray(obj.sales) ? obj.sales.length : 0,
            expenses: Array.isArray(obj.expenses) ? obj.expenses.length : 0,
          },
        });
      } catch {
        setRestoreError(t('restoreInvalidFile'));
      }
    },
    [t]
  );

  useEffect(() => {
    if (!incomingBackupFile) return;
    void inspectBackupFile(incomingBackupFile);
    onClearIncomingBackupFile?.();
  }, [incomingBackupFile, inspectBackupFile, onClearIncomingBackupFile]);

  async function handleBackupFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await inspectBackupFile(file);
  }

  async function handleCreateExpense(e: React.FormEvent) {
    e.preventDefault();
    setExpError('');
    const amt = Number(amount) || 0;
    if (amt <= 0) {
      setExpError(lang === 'bn' ? 'সঠিক টাকার পরিমাণ দিন' : 'Enter a valid amount');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateExpense({
        category,
        amount: amt,
        expenseDate,
        flockId: flockId ? Number(flockId) : null,
        batchId: batchId ? Number(batchId) : null,
        description: description.trim(),
      });
      setAmount('');
      setFlockId('');
      setBatchId('');
      setDescription('');
      onOpenCreateChange(false);
    } catch (err) {
      setExpError(err instanceof Error ? err.message : 'Failed to save expense');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
            {t('accountsHeading')}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">{t('accountsSubtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => openExpenseForFlock()}
          className="min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          {t('addExpenseBtn')}
        </button>
      </div>

      {/* Astryx Hairline-Divided 4-Column Financial Summary Matrix */}
      <div className="bg-white border border-slate-200/85 rounded-2xl overflow-hidden grid grid-cols-2 lg:grid-cols-4">
        <div className="p-3.5 sm:p-5 border-b border-r lg:border-b-0 border-slate-100">
          <div className="text-xs font-medium text-slate-500 leading-snug">{t('totalRevenue')}</div>
          <div className="mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-semibold tracking-tight text-slate-900">
            {formatTaka(totalSales)}
          </div>
        </div>
        <div className="p-3.5 sm:p-5 border-b lg:border-b-0 lg:border-r border-slate-100">
          <div className="text-xs font-medium text-slate-500 leading-snug">{t('totalExpense')}</div>
          <div className="mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-semibold tracking-tight text-slate-900">
            {formatTaka(totalExpenses)}
          </div>
        </div>
        <div className="p-3.5 sm:p-5 border-r border-slate-100">
          <div className="text-xs font-medium text-slate-500 leading-snug">{t('kpiNetProfit')}</div>
          <div
            className={`mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-semibold tracking-tight ${
              netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {formatTaka(netProfit)}
          </div>
        </div>
        <div className="p-3.5 sm:p-5">
          <div className="text-xs font-medium text-slate-500 leading-snug">{t('avgCostPerChick')}</div>
          <div className="mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-semibold tracking-tight text-slate-900">
            {totalHatched > 0 ? formatTaka(avgChickCost) : '—'}
          </div>
        </div>
      </div>

      {/* Category Breakdown + Monthly P&L */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5 items-stretch">
        <div className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-5 space-y-4">
          <h2 className="text-base font-semibold tracking-tight text-slate-900">
            {t('expenseBreakdownTitle')}
          </h2>
          {categoryTotals.length === 0 ? (
            <div className="py-4 text-center space-y-2">
              <HairlineEmptyStateSketch variant="ledger" className="w-20 h-16" />
              <p className="text-sm text-slate-500">{t('noDataYet')}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {categoryTotals.map((item) => (
                <div key={item.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{getCategoryLabel(item.category)}</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatTaka(item.amount)}
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 rounded-full"
                      style={{ width: `${Math.round((item.amount / maxCatAmt) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-5 space-y-4">
          <h2 className="text-base font-semibold tracking-tight text-slate-900">
            {t('monthlyPnLTitle')}
          </h2>
          {monthlyPnL.length === 0 ? (
            <div className="py-4 text-center space-y-2">
              <HairlineEmptyStateSketch variant="ledger" className="w-20 h-16" />
              <p className="text-sm text-slate-500">{t('noDataYet')}</p>
            </div>
          ) : (
            <>
              {/* Mobile stacked monthly P&L list (avoids horizontal scroll) */}
              <div className="md:hidden divide-y divide-slate-100">
                {monthlyPnL.map((row) => (
                  <div key={row.month} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-slate-900">{row.month}</span>
                      <span
                        className={`font-mono tabular-nums text-sm font-semibold ${
                          row.net >= 0 ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {row.net > 0 ? `+${formatTaka(row.net)}` : formatTaka(row.net)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500 font-mono tabular-nums">
                      <span>
                        {t('incomeLabel')}: <strong className="text-slate-800">{formatTaka(row.revenue)}</strong>
                      </span>
                      <span>
                        {t('expenseLabel')}: <strong className="text-slate-700">{formatTaka(row.expenses)}</strong>
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-medium">{lang === 'bn' ? 'মাস' : 'Month'}</th>
                      <th className="py-2 px-3 text-right font-medium">{t('incomeLabel')}</th>
                      <th className="py-2 px-3 text-right font-medium">{t('expenseLabel')}</th>
                      <th className="py-2 pl-3 text-right font-medium">{t('netLabel')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {monthlyPnL.map((row) => (
                      <tr key={row.month}>
                        <td className="py-2.5 pr-3 font-medium text-slate-700">{row.month}</td>
                        <td className="py-2.5 px-3 text-right text-slate-900">{formatTaka(row.revenue)}</td>
                        <td className="py-2.5 px-3 text-right text-slate-600">{formatTaka(row.expenses)}</td>
                        <td
                          className={`py-2.5 pl-3 text-right font-semibold ${
                            row.net >= 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {formatTaka(row.net)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Monthly Expenses by Category Visual Chart */}
      <div className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900">
              {t('monthlyExpensesChartTitle')}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{t('monthlyExpensesChartSubtitle')}</p>
          </div>
          {totalExpenses > 0 && (
            <div className="text-xs font-mono tabular-nums text-slate-600">
              {t('totalExpense')}:{' '}
              <strong className="text-slate-900">{formatTaka(totalExpenses)}</strong>
            </div>
          )}
        </div>

        {monthlyExpensesChartData.length === 0 || activeChartCategories.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <HairlineEmptyStateSketch variant="ledger" className="w-20 h-16" />
            <p className="text-sm text-slate-500">{t('noDataYet')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Astryx Clean Segmented Category / Mode Selector */}
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto no-scrollbar sm:inline-flex">
              <button
                type="button"
                onClick={() => setChartView('all')}
                className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 ${
                  resolvedChartView === 'all'
                    ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lang === 'bn' ? 'মোট খরচ' : 'Total Spend'}
              </button>

              {activeChartCategories.length > 1 && (
                <button
                  type="button"
                  onClick={() => setChartView('compare')}
                  className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 ${
                    resolvedChartView === 'compare'
                      ? 'bg-[#0D1F18] text-white shadow-2xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang === 'bn' ? 'খাত তুলনা' : 'Compare'}
                </button>
              )}

              {activeChartCategories.map((cat) => {
                const isSelected = resolvedChartView === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setChartView(cat)}
                    className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: CATEGORY_COLORS[cat] }}
                    />
                    <span>{getCategoryLabel(cat)}</span>
                  </button>
                );
              })}
            </div>

            {resolvedChartView === 'compare' ? (
              <>
                <div className="w-full h-56 sm:h-68 pt-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={monthlyExpensesChartData}
                      margin={{ top: 16, right: 8, left: 0, bottom: 2 }}
                      barGap={4}
                      barCategoryGap="24%"
                    >
                      <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="#F1F5F9" />
                      <XAxis
                        dataKey="monthLabel"
                        tick={{ fill: '#475569', fontSize: 11, fontWeight: 500 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(val: number) => formatCompactTaka(val) || '৳0'}
                        tick={{ fill: '#94A3B8', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={46}
                      />
                      <Tooltip
                        cursor={{ fill: '#F8FAFC' }}
                        content={({ active, payload }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const row = payload[0]?.payload as
                            | (typeof monthlyExpensesChartData)[number]
                            | undefined;
                          if (!row) return null;
                          return (
                            <div className="bg-white border border-slate-200 rounded-xl shadow-lg p-3 text-xs space-y-1.5 min-w-[180px]">
                              <div className="font-semibold text-slate-900 border-b border-slate-100 pb-1">
                                {row.monthLabel}
                              </div>
                              {activeChartCategories.map((cat) => {
                                const val = row[cat];
                                if (!val) return null;
                                return (
                                  <div
                                    key={cat}
                                    className="flex items-center justify-between gap-4 font-mono tabular-nums"
                                  >
                                    <span className="inline-flex items-center gap-1.5 font-sans text-slate-600">
                                      <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{ backgroundColor: CATEGORY_COLORS[cat] }}
                                      />
                                      {getCategoryLabel(cat)}
                                    </span>
                                    <span className="font-semibold text-slate-900">
                                      {formatTaka(val)}
                                    </span>
                                  </div>
                                );
                              })}
                              <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100 font-mono tabular-nums">
                                <span className="font-sans font-medium text-slate-700">
                                  {t('totalExpense')}
                                </span>
                                <span className="font-bold text-slate-900">{formatTaka(row.total)}</span>
                              </div>
                            </div>
                          );
                        }}
                      />
                      {activeChartCategories.map((cat) => (
                        <Bar
                          key={cat}
                          dataKey={cat}
                          name={cat}
                          fill={CATEGORY_COLORS[cat]}
                          radius={[5, 5, 0, 0]}
                          maxBarSize={22}
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* Clean HTML Category Legend */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 border-t border-slate-100 text-xs text-slate-600">
                  {activeChartCategories.map((cat) => (
                    <span key={cat} className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: CATEGORY_COLORS[cat] }}
                      />
                      <span>{getCategoryLabel(cat)}</span>
                    </span>
                  ))}
                </div>
              </>
            ) : (
              (() => {
                const activeKey = resolvedChartView === 'all' ? 'total' : resolvedChartView;
                const activeColor =
                  resolvedChartView === 'all' ? '#059669' : CATEGORY_COLORS[resolvedChartView];
                const gradId = `expBarGrad_${activeKey}`;

                return (
                  <>
                    <div className="w-full h-56 sm:h-68 pt-1">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={monthlyExpensesChartData}
                          margin={{ top: 24, right: 10, left: 0, bottom: 2 }}
                          onClick={(state) => {
                            const activeLabel = state?.activeLabel;
                            if (typeof activeLabel === 'string') {
                              const matched = monthlyExpensesChartData.find(
                                (r) => r.monthLabel === activeLabel
                              );
                              if (matched) setSelectedChartMonth(matched.month);
                            }
                          }}
                        >
                          <defs>
                            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={activeColor} stopOpacity={0.95} />
                              <stop offset="100%" stopColor={activeColor} stopOpacity={0.55} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="#F1F5F9" />
                          <XAxis
                            dataKey="monthLabel"
                            tick={{ fill: '#475569', fontSize: 11, fontWeight: 500 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            tickFormatter={(val: number) => formatCompactTaka(val) || '৳0'}
                            tick={{ fill: '#94A3B8', fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            width={46}
                          />
                          <Tooltip
                            cursor={{ fill: '#F8FAFC' }}
                            content={({ active, payload }) => {
                              if (!active || !payload || payload.length === 0) return null;
                              const row = payload[0]?.payload as
                                | (typeof monthlyExpensesChartData)[number]
                                | undefined;
                              if (!row) return null;
                              const shownVal =
                                resolvedChartView === 'all' ? row.total : row[resolvedChartView];
                              return (
                                <div className="bg-white border border-slate-200 rounded-xl shadow-lg p-3 text-xs space-y-1.5 min-w-[175px]">
                                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1">
                                    <span className="font-semibold text-slate-900">
                                      {row.monthLabel}
                                    </span>
                                    <span className="font-mono font-bold text-slate-900">
                                      {formatTaka(shownVal)}
                                    </span>
                                  </div>
                                  {resolvedChartView === 'all' &&
                                    activeChartCategories.map((cat) => {
                                      const val = row[cat];
                                      if (!val) return null;
                                      return (
                                        <div
                                          key={cat}
                                          className="flex items-center justify-between gap-4 font-mono tabular-nums"
                                        >
                                          <span className="inline-flex items-center gap-1.5 font-sans text-slate-600">
                                            <span
                                              className="w-2 h-2 rounded-full shrink-0"
                                              style={{ backgroundColor: CATEGORY_COLORS[cat] }}
                                            />
                                            {getCategoryLabel(cat)}
                                          </span>
                                          <span className="font-semibold text-slate-800">
                                            {formatTaka(val)}
                                          </span>
                                        </div>
                                      );
                                    })}
                                </div>
                              );
                            }}
                          />
                          <Bar
                            dataKey={activeKey}
                            radius={[8, 8, 2, 2]}
                            maxBarSize={44}
                            className="cursor-pointer"
                            onClick={(barData) => {
                              const payloadRow = (
                                barData as unknown as {
                                  payload?: (typeof monthlyExpensesChartData)[number];
                                }
                              )?.payload;
                              if (payloadRow?.month) {
                                setSelectedChartMonth(payloadRow.month);
                              }
                            }}
                          >
                            {monthlyExpensesChartData.map((entry) => {
                              const isFocused = focusedMonthRow?.month === entry.month;
                              return (
                                <Cell
                                  key={entry.month}
                                  fill={`url(#${gradId})`}
                                  fillOpacity={
                                    monthlyExpensesChartData.length === 1 || isFocused ? 1 : 0.6
                                  }
                                />
                              );
                            })}
                            <LabelList
                              dataKey={activeKey}
                              position="top"
                              formatter={(val) => formatCompactTaka(Number(val) || 0)}
                              style={{
                                fill: '#334155',
                                fontSize: 11,
                                fontWeight: 600,
                                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                              }}
                            />
                          </Bar>
                          {monthlyExpensesChartData.length >= 2 && (
                            <Line
                              type="monotone"
                              dataKey={activeKey}
                              stroke={activeColor}
                              strokeWidth={2}
                              dot={{
                                r: 3.5,
                                fill: '#FFFFFF',
                                stroke: activeColor,
                                strokeWidth: 2,
                              }}
                              activeDot={{ r: 5, fill: activeColor, stroke: '#FFFFFF', strokeWidth: 2 }}
                            />
                          )}
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>

                    {/* Interactive Focused Month Breakdown Strip (Recessed Sage Tonal Tray) */}
                    {focusedMonthRow && (
                      <div className="bg-[#EAF0EC]/80 rounded-xl p-3 sm:p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                            <span className="text-xs font-semibold text-emerald-950 shrink-0">
                              {focusedMonthRow.monthLabel}:
                            </span>
                            {monthlyExpensesChartData.length > 1 && (
                              <div className="inline-flex items-center gap-1">
                                {monthlyExpensesChartData.map((m) => (
                                  <button
                                    key={m.month}
                                    type="button"
                                    onClick={() => setSelectedChartMonth(m.month)}
                                    className={`px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                                      focusedMonthRow.month === m.month
                                        ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                                        : 'text-emerald-950/65 hover:text-slate-900'
                                    }`}
                                  >
                                    {m.monthLabel}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          <span className="font-mono tabular-nums text-xs font-bold text-slate-900">
                            {t('totalExpense')}: {formatTaka(focusedMonthRow.total)}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {activeChartCategories
                            .filter((cat) => focusedMonthRow[cat] > 0)
                            .map((cat) => {
                              const val = focusedMonthRow[cat];
                              const pct =
                                focusedMonthRow.total > 0
                                  ? Math.round((val / focusedMonthRow.total) * 100)
                                  : 0;
                              return (
                                <div
                                  key={cat}
                                  className="bg-white rounded-xl px-3 py-2 space-y-1 shadow-2xs"
                                >
                                  <div className="flex items-center justify-between gap-1.5 text-[11px]">
                                    <span className="inline-flex items-center gap-1.5 text-slate-600 truncate">
                                      <span
                                        className="w-2 h-2 rounded-xs shrink-0"
                                        style={{ backgroundColor: CATEGORY_COLORS[cat] }}
                                      />
                                      <span className="truncate">{getCategoryLabel(cat)}</span>
                                    </span>
                                    <span className="font-mono text-slate-500 shrink-0">{pct}%</span>
                                  </div>
                                  <div className="font-mono tabular-nums text-xs font-semibold text-slate-900">
                                    {formatTaka(val)}
                                  </div>
                                </div>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()
            )}
          </div>
        )}
      </div>

      {/* Flock-Wise Profit & Loss Report */}
      <div className="bg-white border border-slate-200/85 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900">
              {t('flockPnLTitle')}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{t('flockPnLSubtitle')}</p>
          </div>
          <button
            type="button"
            onClick={() => openExpenseForFlock(data.flocks[0]?.id)}
            className="min-h-[36px] self-start sm:self-auto text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('addExpenseBtn')}
          </button>
        </div>

        {flockPnL.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <HairlineEmptyStateSketch variant="ledger" className="w-20 h-16" />
            <p className="text-sm text-slate-500">{t('noDataYet')}</p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">{t('flockName')}</th>
                    <th className="py-3 px-3 text-right">{t('feedCost')}</th>
                    <th className="py-3 px-3 text-right">{t('birdPurchaseCost')}</th>
                    <th className="py-3 px-3 text-right">{t('medicineCost')}</th>
                    <th className="py-3 px-3 text-right">{t('otherCost')}</th>
                    <th className="py-3 px-3 text-right">{t('totalBatchCost')}</th>
                    <th className="py-3 px-3 text-right">{t('flockSalesLabel')}</th>
                    <th className="py-3 px-3 text-right">{t('netLabel')}</th>
                    <th className="py-3 px-4 text-right">{t('actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {flockPnL.map((row) => {
                    const ageDays = daysElapsed(row.flock.startDate);
                    return (
                      <tr key={row.flock.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{row.flock.name}</div>
                          <div className="text-xs text-slate-500 font-mono tabular-nums">
                            {row.aliveBirds} {t('birdsUnit')} · {ageDays} {t('ageDays')}
                            {row.costPerBird !== null && row.totalCost > 0
                              ? ` · ${t('costPerBird')}: ${formatTaka(row.costPerBird)}`
                              : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatTaka(row.feedCost)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatTaka(row.birdPurchaseCost)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatTaka(row.medicineCost)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatTaka(row.otherCost)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatTaka(row.totalCost)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          <div className="font-semibold text-slate-900">{formatTaka(row.totalSales)}</div>
                          {row.soldQuantity > 0 && (
                            <div className="text-xs text-slate-500">
                              {row.soldQuantity} {t('birdsUnit')}
                            </div>
                          )}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono tabular-nums font-semibold ${
                            row.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {row.netProfit > 0 ? `+${formatTaka(row.netProfit)}` : formatTaka(row.netProfit)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openExpenseForFlock(row.flock.id)}
                            className="px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md whitespace-nowrap"
                          >
                            + {t('expenseLabel')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-100">
              {flockPnL.map((row) => {
                const ageDays = daysElapsed(row.flock.startDate);
                return (
                  <div key={row.flock.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{row.flock.name}</div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                          {row.aliveBirds} {t('birdsUnit')} · {ageDays} {t('ageDays')}
                          {row.costPerBird !== null && row.totalCost > 0
                            ? ` · ${t('costPerBird')}: ${formatTaka(row.costPerBird)}`
                            : ''}
                        </div>
                      </div>
                      <div
                        className={`text-sm font-mono tabular-nums font-semibold ${
                          row.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {row.netProfit > 0 ? `+${formatTaka(row.netProfit)}` : formatTaka(row.netProfit)}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs font-mono tabular-nums text-slate-600 pt-1">
                      <div className="flex justify-between">
                        <span>{t('feedCost')}:</span>
                        <span className="text-slate-900">{formatTaka(row.feedCost)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>{t('birdPurchaseCost')}:</span>
                        <span className="text-slate-900">{formatTaka(row.birdPurchaseCost)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>{t('medicineCost')}:</span>
                        <span className="text-slate-900">{formatTaka(row.medicineCost)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>{t('otherCost')}:</span>
                        <span className="text-slate-900">{formatTaka(row.otherCost)}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs font-mono tabular-nums">
                      <span>
                        {t('totalBatchCost')}: <strong className="text-slate-900">{formatTaka(row.totalCost)}</strong>
                      </span>
                      <span>
                        {t('flockSalesLabel')}: <strong className="text-slate-900">{formatTaka(row.totalSales)}</strong>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => openExpenseForFlock(row.flock.id)}
                      className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-semibold text-emerald-950 bg-[#EAF0EC] hover:bg-emerald-100 rounded-xl inline-flex items-center justify-center gap-1 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5 text-emerald-700" />
                      {t('addExpenseBtn')} ({row.flock.name})
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Expenses Ledger */}
      <div className="bg-white border border-slate-200/85 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-base font-semibold tracking-tight text-slate-900">
            {t('expenseLabel')}
          </h2>
        </div>

        {data.expenses.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <HairlineEmptyStateSketch variant="ledger" className="w-20 h-16" />
            <p className="text-sm text-slate-500">{t('noDataYet')}</p>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">{t('date')}</th>
                    <th className="py-3 px-4">{t('expenseCategory')}</th>
                    <th className="py-3 px-4">{t('description')}</th>
                    <th className="py-3 px-4 text-right">{t('amountTaka')}</th>
                    <th className="py-3 px-4 text-right">{t('actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.expenses.map((exp) => {
                    const linkedFlock = exp.flockId
                      ? data.flocks.find((f) => f.id === exp.flockId)
                      : undefined;
                    const linkedBatch = exp.batchId
                      ? data.batches.find((b) => b.id === exp.batchId)
                      : undefined;
                    return (
                      <tr key={exp.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                          {formatDateShort(exp.expenseDate)}
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-medium text-slate-900">
                            {getCategoryLabel(exp.category)}
                          </span>
                          {linkedFlock && (
                            <span className="text-xs text-emerald-700 font-medium ml-2">
                              · {linkedFlock.name}
                            </span>
                          )}
                          {linkedBatch && (
                            <span className="text-xs text-slate-500 font-mono ml-2">
                              · {linkedBatch.batchCode}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600">{exp.description || '—'}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatTaka(exp.amount)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExpenseId(exp.id)}
                            aria-label={t('delete')}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-slate-100">
              {data.expenses.map((exp) => {
                const linkedFlock = exp.flockId
                  ? data.flocks.find((f) => f.id === exp.flockId)
                  : undefined;
                const linkedBatch = exp.batchId
                  ? data.batches.find((b) => b.id === exp.batchId)
                  : undefined;
                return (
                  <div key={exp.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900">
                        {getCategoryLabel(exp.category)}
                        {linkedFlock ? (
                          <span className="text-xs text-emerald-700 font-medium ml-1.5">
                            · {linkedFlock.name}
                          </span>
                        ) : null}
                        {linkedBatch ? (
                          <span className="text-xs text-slate-500 font-mono ml-1.5">
                            · {linkedBatch.batchCode}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        <span className="font-mono">{formatDateShort(exp.expenseDate)}</span>
                        {exp.description ? ` · ${exp.description}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                        {formatTaka(exp.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteExpenseId(exp.id)}
                        aria-label={t('delete')}
                        className="h-10 w-10 inline-flex items-center justify-center text-slate-400 hover:text-red-600 rounded-xl"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Data Backup & Restore Card */}
      <div className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl min-w-0">
          <h3 className="text-sm font-semibold tracking-tight text-slate-900">{t('supabaseTipTitle')}</h3>
          <p className="text-xs text-slate-600 leading-relaxed">{t('supabaseTipBody')}</p>
          {restoreError && <p className="text-xs font-medium text-red-600 pt-1">{restoreError}</p>}
        </div>
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2.5 xl:shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleBackupFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => void onExportBackup()}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200/80 rounded-xl inline-flex items-center justify-center gap-1.5 text-center leading-snug sm:whitespace-nowrap transition-colors"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{t('exportBackup')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setRestoreError('');
              fileInputRef.current?.click();
            }}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-semibold text-emerald-950 bg-[#EAF0EC] hover:bg-emerald-100 rounded-xl inline-flex items-center justify-center gap-1.5 text-center leading-snug sm:whitespace-nowrap transition-colors"
          >
            <Upload className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{t('restoreBackup')}</span>
          </button>
          <button
            type="button"
            onClick={() => setConfirmingReset(true)}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-xl inline-flex items-center justify-center gap-1.5 text-center leading-snug sm:whitespace-nowrap transition-colors"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>{t('resetAllData')}</span>
          </button>
        </div>
      </div>

      {/* Add Expense Modal */}
      <Modal
        open={openCreateModal}
        onClose={() => onOpenCreateChange(false)}
        title={t('addExpenseBtn')}
      >
        <form onSubmit={handleCreateExpense} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('expenseCategory')}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {getCategoryLabel(c)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t('date')}</label>
              <input
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('amountTaka')}
              </label>
              <input
                type="number"
                min={1}
                step="1"
                required
                placeholder="e.g. 1200"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('linkFlockExpense')}
              </label>
              <select
                value={flockId}
                onChange={(e) => setFlockId(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="">{t('unassignedFlockWide')}</option>
                {data.flocks.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.femaleCount + f.maleCount} {t('birdsUnit')})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {data.batches.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('linkBatchExpense')}
              </label>
              <select
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="">{t('unassignedFarmWide')}</option>
                {data.batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchCode} ({b.eggsSet} {t('eggsUnit')})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('description')}
            </label>
            <input
              type="text"
              placeholder={lang === 'bn' ? 'যেমন: লেয়ার ফিড ১ বস্তা' : 'e.g. 50kg Layer Feed'}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {expError && <p className="text-xs font-medium text-red-600">{expError}</p>}

          <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2 pt-2">
            <button
              type="button"
              onClick={() => onOpenCreateChange(false)}
              className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl sm:rounded-lg"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[46px] sm:min-h-[42px] px-5 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-xl sm:rounded-lg"
            >
              {submitting ? t('saving') : t('save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Reset Confirmation Modal (instead of window.confirm) */}
      <Modal
        open={confirmingReset}
        onClose={() => setConfirmingReset(false)}
        title={t('resetAllData')}
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700">{t('confirmReset')}</p>
          <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setConfirmingReset(false)}
              className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl sm:rounded-lg"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={async () => {
                await onResetData();
                setConfirmingReset(false);
              }}
              className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-xl sm:rounded-lg"
            >
              {t('resetAllData')}
            </button>
          </div>
        </div>
      </Modal>

      {/* Confirm Delete Expense Modal */}
      <Modal
        open={confirmDeleteExpenseId !== null}
        onClose={() => setConfirmDeleteExpenseId(null)}
        title={t('delete')}
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700">
            {lang === 'bn'
              ? 'আপনি কি নিশ্চিত যে এই খরচের হিসাবটি মুছে ফেলতে চান?'
              : 'Are you sure you want to delete this expense record?'}
          </p>
          <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setConfirmDeleteExpenseId(null)}
              className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl sm:rounded-lg"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={async () => {
                if (confirmDeleteExpenseId !== null) {
                  const id = confirmDeleteExpenseId;
                  setConfirmDeleteExpenseId(null);
                  await onDeleteExpense(id);
                }
              }}
              className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-xl sm:rounded-lg"
            >
              {t('delete')}
            </button>
          </div>
        </div>
      </Modal>

      {/* Restore Backup Confirmation Modal */}
      <Modal
        open={Boolean(pendingRestore)}
        onClose={() => {
          if (!restoring) setPendingRestore(null);
        }}
        title={t('restoreConfirmTitle')}
      >
        {pendingRestore && (
          <div className="space-y-4">
            <p className="text-sm text-slate-700">{t('restoreConfirmDesc')}</p>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5 text-xs">
              <div className="font-medium text-slate-900 truncate">{pendingRestore.fileName}</div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono tabular-nums text-slate-600 pt-1">
                <span>
                  {lang === 'bn' ? 'ফ্লক' : 'Flocks'}:{' '}
                  <strong className="text-slate-900">{pendingRestore.counts.flocks}</strong>
                </span>
                <span>
                  {lang === 'bn' ? 'ব্যাচ' : 'Batches'}:{' '}
                  <strong className="text-slate-900">{pendingRestore.counts.batches}</strong>
                </span>
                <span>
                  {lang === 'bn' ? 'ডিমের লগ' : 'Egg Logs'}:{' '}
                  <strong className="text-slate-900">{pendingRestore.counts.eggLogs}</strong>
                </span>
                <span>
                  {lang === 'bn' ? 'বিক্রি' : 'Sales'}:{' '}
                  <strong className="text-slate-900">{pendingRestore.counts.sales}</strong>
                </span>
                <span>
                  {lang === 'bn' ? 'খরচ' : 'Expenses'}:{' '}
                  <strong className="text-slate-900">{pendingRestore.counts.expenses}</strong>
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2">
              <button
                type="button"
                disabled={restoring}
                onClick={() => setPendingRestore(null)}
                className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl sm:rounded-lg"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={async () => {
                  setRestoring(true);
                  try {
                    await onRestoreBackup(pendingRestore.payload);
                    setPendingRestore(null);
                  } catch (err) {
                    setRestoreError(err instanceof Error ? err.message : t('restoreInvalidFile'));
                    setPendingRestore(null);
                  } finally {
                    setRestoring(false);
                  }
                }}
                className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-xl sm:rounded-lg"
              >
                {restoring ? t('saving') : t('restoreBackup')}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
