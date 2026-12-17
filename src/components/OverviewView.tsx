import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Bird,
  Egg,
  Plus,
  Receipt,
  Scale,
  Thermometer,
} from 'lucide-react';
import type { Lang, TranslationKey } from '../i18n/translations.ts';
import {
  buildMonthlyPnL,
  formatDateShort,
  formatTaka,
  getBatchTimeline,
  todayISO,
} from '../lib/farmCalculations.ts';
import type { FarmStateSnapshot } from '../types/farm.ts';
import {
  HairlineEmptyStateSketch,
  HairlineIncubatorBlueprint,
  useHairlinePointer,
} from './HairlineArtwork.tsx';
import { LiveWeatherCard } from './LiveWeatherCard.tsx';

export type ActiveTab =
  | 'overview'
  | 'incubator'
  | 'flocks'
  | 'feedmix'
  | 'sales'
  | 'accounts';

interface OverviewViewProps {
  data: FarmStateSnapshot;
  lang: Lang;
  t: (k: TranslationKey) => string;
  onNavigate: (tab: ActiveTab) => void;
  onQuickAction: (action: 'batch' | 'flock' | 'eggs' | 'sale' | 'expense' | 'feedmix') => void;
}

export function OverviewView({
  data,
  lang,
  t,
  onNavigate,
  onQuickAction,
}: OverviewViewProps) {
  const today = todayISO();
  const { offset, onPointerMove, onPointerLeave } = useHairlinePointer();

  const activeFlocks = data.flocks.filter((f) => f.status === 'active');
  const totalBirds = activeFlocks.reduce((s, f) => s + f.femaleCount + f.maleCount, 0);
  const motherFlocksCount = activeFlocks.filter((f) => f.stage === 'mother_flock').length;
  const farmWeatherContext = {
    hasBrooderFlocks: activeFlocks.some((f) => f.stage === 'brooder'),
    hasChickens: activeFlocks.some((f) => f.species === 'chicken' || f.species === 'sonali'),
    hasDucks: activeFlocks.some((f) => f.species === 'duck'),
    activeIncubatorEggs: data.activeEggsInIncubator,
  };

  const todayEggsLogs = data.eggLogs.filter((l) => l.logDate === today);
  const todayTotalEggs = todayEggsLogs.reduce((s, l) => s + l.totalEggs, 0);
  const todayFertileEggs = todayEggsLogs.reduce((s, l) => s + l.fertileEggs, 0);

  const totalSales = data.sales.reduce((s, item) => s + item.totalAmount, 0);
  const totalCollected = data.sales.reduce((s, item) => s + item.paidAmount, 0);
  const totalDues = data.sales.reduce((s, item) => s + Math.max(0, item.totalAmount - item.paidAmount), 0);
  const totalExpenses = data.expenses.reduce((s, e) => s + e.amount, 0);
  const netProfit = totalSales - totalExpenses;

  const totalHatchedChicks = data.batches.reduce((s, b) => s + b.hatchedChicks, 0);
  const avgCostPerChick = totalHatchedChicks > 0 ? totalExpenses / totalHatchedChicks : 0;

  const incubatingBatches = data.batches.filter((b) => b.status === 'incubating');
  const occupancyPct = Math.min(
    100,
    Math.round((data.activeEggsInIncubator / data.incubatorCapacity) * 100)
  );

  const monthlyPnL = buildMonthlyPnL(data.sales, data.expenses);
  const maxBarValue = Math.max(
    1,
    ...monthlyPnL.flatMap((m) => [m.revenue, m.expenses])
  );

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Hallmark Dark Forest-Slate Incubator Command Banner + Cursor-Reactive Hairline Blueprint */}
      <section
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        aria-label={t('incubatorStatusTitle')}
        className="relative overflow-hidden bg-[#0D1F18] hairline-grid-bg text-white rounded-2xl p-4 sm:p-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-6">
          <div className="flex items-center gap-3.5 sm:gap-5 min-w-0">
            <HairlineIncubatorBlueprint
              occupancyPct={occupancyPct}
              offset={offset}
              className="w-20 h-20 sm:w-28 sm:h-28 shrink-0"
            />
            <div className="min-w-0 space-y-1">
              <div className="text-[11px] sm:text-xs font-medium uppercase tracking-wider text-emerald-300/80">
                {t('incubatorStatusTitle')}
              </div>
              <div className="flex items-baseline gap-2 font-mono tabular-nums">
                <span className="text-2xl sm:text-4xl font-semibold tracking-tight text-white">
                  {data.activeEggsInIncubator}
                </span>
                <span className="text-xs sm:text-base text-emerald-100/60">
                  / {data.incubatorCapacity} {t('eggsUnit')}
                </span>
                <span className="ml-1 text-xs sm:text-sm font-semibold text-emerald-300">
                  ({occupancyPct}%)
                </span>
              </div>
              <div className="text-xs sm:text-sm text-emerald-100/75 font-mono tabular-nums">
                {t('kpiIncubatorFree')}: {data.remainingIncubatorSlots} ·{' '}
                {incubatingBatches.length}{' '}
                {lang === 'bn' ? 'টি চলমান ব্যাচ' : 'active batches'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onQuickAction('batch')}
              className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 active:scale-[0.98] rounded-xl transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{t('quickSetEggs')}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('incubator')}
              className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-medium text-emerald-100 bg-white/10 hover:bg-white/15 active:scale-[0.98] rounded-xl transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <span>{t('navIncubator')}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </div>
      </section>

      {/* Astryx Hairline-Divided 4-Column KPI Matrix (Eliminates 4 cloned boxes) */}
      <div className="bg-white border border-slate-200/85 rounded-2xl overflow-hidden grid grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('incubator')}
          className="text-left p-3.5 sm:p-5 border-b border-r lg:border-b-0 border-slate-100 hover:bg-slate-50/75 active:bg-slate-100/70 transition-colors flex flex-col justify-between"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium text-slate-500 leading-snug">
              {t('kpiIncubatorLoad')}
            </span>
            <Thermometer className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          </div>
          <div>
            <div className="mt-2 flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-xl sm:text-3xl font-semibold tracking-tight text-slate-900">
                {data.activeEggsInIncubator}
              </span>
              <span className="text-xs sm:text-sm text-slate-400">/ {data.incubatorCapacity}</span>
            </div>
            <div className="mt-1 text-[11px] sm:text-xs text-slate-600 font-mono tabular-nums leading-snug">
              {t('kpiIncubatorFree')}: {data.remainingIncubatorSlots}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('flocks')}
          className="text-left p-3.5 sm:p-5 border-b lg:border-b-0 lg:border-r border-slate-100 hover:bg-slate-50/75 active:bg-slate-100/70 transition-colors flex flex-col justify-between"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium text-slate-500 leading-snug">
              {t('kpiActiveBirds')}
            </span>
            <Bird className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          </div>
          <div>
            <div className="mt-2 font-mono tabular-nums text-xl sm:text-3xl font-semibold tracking-tight text-slate-900">
              {totalBirds}
            </div>
            <div className="mt-1 text-[11px] sm:text-xs text-slate-600 font-mono tabular-nums leading-snug">
              {t('kpiMotherHens')}: {motherFlocksCount} · {activeFlocks.length}{' '}
              {lang === 'bn' ? 'টি ফ্লক' : 'flocks'}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('flocks')}
          className="text-left p-3.5 sm:p-5 border-r border-slate-100 hover:bg-slate-50/75 active:bg-slate-100/70 transition-colors flex flex-col justify-between"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium text-slate-500 leading-snug">
              {t('kpiTodayEggs')}
            </span>
            <Egg className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          </div>
          <div>
            <div className="mt-2 font-mono tabular-nums text-xl sm:text-3xl font-semibold tracking-tight text-slate-900">
              {todayTotalEggs}
            </div>
            <div className="mt-1 text-[11px] sm:text-xs text-emerald-700 font-mono tabular-nums leading-snug">
              {t('kpiFertileEggs')}: {todayFertileEggs}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(totalDues > 0 ? 'sales' : 'accounts')}
          className="text-left p-3.5 sm:p-5 hover:bg-slate-50/75 active:bg-slate-100/70 transition-colors flex flex-col justify-between"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium text-slate-500 leading-snug">
              {t('kpiNetProfit')}
            </span>
            <Banknote className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          </div>
          <div>
            <div
              className={`mt-2 font-mono tabular-nums text-xl sm:text-3xl font-semibold tracking-tight ${
                netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
              }`}
            >
              {formatTaka(netProfit)}
            </div>
            <div
              className={`mt-1 text-[11px] sm:text-xs font-mono tabular-nums leading-snug ${
                totalDues > 0 ? 'text-amber-700' : 'text-slate-600'
              }`}
            >
              {t('kpiBuyerDues')}: {formatTaka(totalDues)}
            </div>
          </div>
        </button>
      </div>

      {/* Hallmark Recessed Sage-Tonal Quick Actions Dock */}
      <div className="bg-[#EAF0EC] rounded-2xl p-3.5 sm:p-5">
        <div className="flex items-center justify-between gap-3 mb-2.5 sm:mb-3">
          <h2 className="text-xs sm:text-sm font-semibold text-emerald-950">
            {t('quickActionsTitle')}
          </h2>
        </div>
        <div className="grid grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={() => onQuickAction('batch')}
            className="min-h-[72px] sm:min-h-[44px] p-2 sm:px-3 sm:py-2.5 text-[11px] sm:text-xs font-semibold text-white bg-[#0D1F18] hover:bg-emerald-950 active:scale-[0.97] rounded-xl transition-all flex flex-col sm:flex-row items-center justify-center gap-1.5 text-center leading-tight sm:whitespace-nowrap"
          >
            <Thermometer className="w-5 h-5 sm:w-4 sm:h-4 text-emerald-400 shrink-0" />
            <span>{t('quickSetEggs')}</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickAction('flock')}
            className="min-h-[72px] sm:min-h-[44px] p-2 sm:px-3 sm:py-2.5 text-[11px] sm:text-xs font-semibold text-slate-800 bg-white hover:bg-white/90 shadow-2xs active:scale-[0.97] rounded-xl transition-all flex flex-col sm:flex-row items-center justify-center gap-1.5 text-center leading-tight sm:whitespace-nowrap"
          >
            <Bird className="w-5 h-5 sm:w-4 sm:h-4 shrink-0 text-emerald-700" />
            <span>{t('quickAddFlock')}</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickAction('eggs')}
            className="min-h-[72px] sm:min-h-[44px] p-2 sm:px-3 sm:py-2.5 text-[11px] sm:text-xs font-semibold text-slate-800 bg-white hover:bg-white/90 shadow-2xs active:scale-[0.97] rounded-xl transition-all flex flex-col sm:flex-row items-center justify-center gap-1.5 text-center leading-tight sm:whitespace-nowrap"
          >
            <Egg className="w-5 h-5 sm:w-4 sm:h-4 shrink-0 text-amber-600" />
            <span>{t('quickLogEggs')}</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickAction('sale')}
            className="min-h-[72px] sm:min-h-[44px] p-2 sm:px-3 sm:py-2.5 text-[11px] sm:text-xs font-semibold text-slate-800 bg-white hover:bg-white/90 shadow-2xs active:scale-[0.97] rounded-xl transition-all flex flex-col sm:flex-row items-center justify-center gap-1.5 text-center leading-tight sm:whitespace-nowrap"
          >
            <Banknote className="w-5 h-5 sm:w-4 sm:h-4 shrink-0 text-emerald-700" />
            <span>{t('quickSellChicks')}</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickAction('expense')}
            className="min-h-[72px] sm:min-h-[44px] p-2 sm:px-3 sm:py-2.5 text-[11px] sm:text-xs font-semibold text-slate-800 bg-white hover:bg-white/90 shadow-2xs active:scale-[0.97] rounded-xl transition-all flex flex-col sm:flex-row items-center justify-center gap-1.5 text-center leading-tight sm:whitespace-nowrap"
          >
            <Receipt className="w-5 h-5 sm:w-4 sm:h-4 shrink-0 text-slate-600" />
            <span>{t('quickAddExpense')}</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickAction('feedmix')}
            className="min-h-[72px] sm:min-h-[44px] p-2 sm:px-3 sm:py-2.5 text-[11px] sm:text-xs font-semibold text-emerald-950 bg-white hover:bg-white/90 shadow-2xs active:scale-[0.97] rounded-xl transition-all flex flex-col sm:flex-row items-center justify-center gap-1.5 text-center leading-tight sm:whitespace-nowrap"
          >
            <Scale className="w-5 h-5 sm:w-4 sm:h-4 shrink-0 text-emerald-700" />
            <span>{lang === 'bn' ? 'খাবার তৈরি' : 'Feed Mix'}</span>
          </button>
        </div>
      </div>

      {/* Live Farm Weather & Shed Thermal Alert */}
      <LiveWeatherCard lang={lang} t={t} farmContext={farmWeatherContext} />

      {/* Main 2-column grid: Active Incubator Milestones + Financial Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-stretch">
        {/* Incubator Status & Alerts */}
        <div className="lg:col-span-7 bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold tracking-tight text-slate-900">
                {t('upcomingMilestones')}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('incubator')}
                className="min-h-[36px] px-2 -mr-2 text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <span>{t('navIncubator')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between text-xs text-slate-600 mb-2 font-mono tabular-nums">
                <span>
                  {data.activeEggsInIncubator} / {data.incubatorCapacity} {t('eggsUnit')}
                </span>
                <span>{occupancyPct}%</span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 rounded-full ${
                    occupancyPct >= 95 ? 'bg-amber-600' : 'bg-emerald-600'
                  }`}
                  style={{ width: `${occupancyPct}%` }}
                />
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-100">
              {incubatingBatches.length === 0 ? (
                <div className="py-4 text-center space-y-2">
                  <HairlineEmptyStateSketch variant="incubator" className="w-20 h-16" />
                  <p className="text-sm text-slate-500">{t('noMilestones')}</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {incubatingBatches.map((batch) => {
                    const tl = getBatchTimeline(batch);
                    const speciesLabel =
                      batch.species === 'duck'
                        ? lang === 'bn'
                          ? 'হাঁস'
                          : 'Duck'
                        : lang === 'bn'
                        ? 'মুরগি'
                        : 'Chicken';

                    return (
                      <div key={batch.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-sm">
                            <span className="font-semibold text-slate-900">{batch.batchCode}</span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-slate-600">
                              {speciesLabel} ({batch.eggsSet} {t('eggsUnit')})
                            </span>
                          </div>
                          <div className="text-xs font-mono tabular-nums text-slate-600">
                            {t('dayLabel')} {tl.currentDay} / {tl.totalDays} · {t('hatchDay')}:{' '}
                            {formatDateShort(tl.hatchDate)}
                          </div>
                        </div>

                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-600 rounded-full"
                            style={{ width: `${tl.progressPct}%` }}
                          />
                        </div>

                        {tl.upcomingAlert && (
                          <div className="flex items-center gap-1.5 text-xs font-medium text-amber-800">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>
                              {tl.upcomingAlert === 'candling'
                                ? lang === 'bn'
                                  ? '৭ম দিনের ক্যান্ডলিং সময় — অনুর্বর ডিম পরীক্ষা করুন'
                                  : 'Day 7 Candling due — check and remove clear eggs'
                                : tl.upcomingAlert === 'lockdown'
                                ? lang === 'bn'
                                  ? `লকডাউন সময় (দিন ${tl.lockdownDayNum}) — ডিম ঘোরানো বন্ধ ও আর্দ্রতা বাড়ান`
                                  : `Lockdown (Day ${tl.lockdownDayNum}) — stop turning & raise humidity`
                                : lang === 'bn'
                                ? 'হ্যাচিংয়ের সময় হয়েছে — ফোটা বাচ্চার সংখ্যা আপডেট করুন'
                                : 'Hatch day reached — record hatched chicks'}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Financial Summary & Monthly Bar Chart */}
        <div className="lg:col-span-5 bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold tracking-tight text-slate-900">
                {t('profitOverviewTitle')}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('accounts')}
                className="min-h-[36px] px-2 -mr-2 text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <span>{t('navAccounts')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 divide-x divide-slate-100 pb-4 border-b border-slate-100">
              <div className="pr-3">
                <div className="text-xs text-slate-500">{t('totalRevenue')}</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-slate-900">
                  {formatTaka(totalSales)}
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  {t('cashCollected')}: {formatTaka(totalCollected)}
                </div>
              </div>
              <div className="pl-3.5">
                <div className="text-xs text-slate-500">{t('totalExpense')}</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-slate-900">
                  {formatTaka(totalExpenses)}
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  {t('avgCostPerChick')}: {totalHatchedChicks > 0 ? formatTaka(avgCostPerChick) : '—'}
                </div>
              </div>
            </div>

            {/* Clean Monthly Bars */}
            <div className="mt-4 space-y-3">
              {monthlyPnL.length === 0 ? (
                <div className="py-4 text-center space-y-2">
                  <HairlineEmptyStateSketch variant="ledger" className="w-20 h-16" />
                  <p className="text-sm text-slate-500">{t('noDataYet')}</p>
                </div>
              ) : (
                monthlyPnL.map((row) => {
                  const revW = Math.round((row.revenue / maxBarValue) * 100);
                  const expW = Math.round((row.expenses / maxBarValue) * 100);
                  return (
                    <div key={row.month} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                        <span className="font-medium text-slate-700">{row.month}</span>
                        <span className={row.net >= 0 ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
                          {row.net >= 0 ? '+' : ''}
                          {formatTaka(row.net)}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-600 rounded-full"
                            style={{ width: `${revW}%` }}
                          />
                        </div>
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-slate-400 rounded-full"
                            style={{ width: `${expW}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              {monthlyPnL.length > 0 && (
                <div className="flex items-center gap-4 pt-2 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                    {t('incomeLabel')}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-slate-400 inline-block" />
                    {t('expenseLabel')}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
