import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calculator, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import type { Lang, TranslationKey } from '../i18n/translations.ts';
import {
  buildBatchPnL,
  calculateHatchRates,
  formatDateShort,
  formatTaka,
  getBatchTimeline,
  todayISO,
} from '../lib/farmCalculations.ts';
import type { BatchSpecies, BatchStatus, FarmStateSnapshot, IncubatorBatch } from '../types/farm.ts';
import {
  HairlineEmptyStateSketch,
  HairlineIncubatorBlueprint,
  useHairlinePointer,
} from './HairlineArtwork.tsx';
import { Modal } from './Modal.tsx';

interface IncubatorViewProps {
  data: FarmStateSnapshot;
  lang: Lang;
  t: (k: TranslationKey) => string;
  openCreateModal: boolean;
  onOpenCreateChange: (open: boolean) => void;
  onCreateBatch: (payload: Record<string, unknown>) => Promise<void>;
  onUpdateBatch: (id: number, payload: Record<string, unknown>) => Promise<void>;
  onDeleteBatch: (id: number) => Promise<void>;
}

export function IncubatorView({
  data,
  lang,
  t,
  openCreateModal,
  onOpenCreateChange,
  onCreateBatch,
  onUpdateBatch,
  onDeleteBatch,
}: IncubatorViewProps) {
  const { offset, onPointerMove, onPointerLeave } = useHairlinePointer();

  const motherFlocks = useMemo(
    () => data.flocks.filter((f) => f.status === 'active' && f.stage === 'mother_flock'),
    [data.flocks]
  );

  // Create modal state
  const [batchCode, setBatchCode] = useState('');
  const [species, setSpecies] = useState<BatchSpecies>('chicken');
  const [incubationDays, setIncubationDays] = useState(21);
  const [sourceType, setSourceType] = useState<'own_flock' | 'purchased'>('own_flock');
  const [sourceFlockId, setSourceFlockId] = useState<string>('');
  const [eggsSet, setEggsSet] = useState<string>('');
  const [setDate, setSetDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Update Candling / Hatch modal state
  const [editingBatch, setEditingBatch] = useState<IncubatorBatch | null>(null);
  const [infertileCount, setInfertileCount] = useState(0);
  const [deadLockdown, setDeadLockdown] = useState(0);
  const [hatchedChicks, setHatchedChicks] = useState(0);
  const [chicksForFlock, setChicksForFlock] = useState(0);
  const [editStatus, setEditStatus] = useState<BatchStatus>('incubating');
  const [createBrooder, setCreateBrooder] = useState(true);
  const [brooderName, setBrooderName] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState('');
  const [confirmDeleteBatch, setConfirmDeleteBatch] = useState<IncubatorBatch | null>(null);

  useEffect(() => {
    if (openCreateModal) {
      setSetDate(todayISO());
      setFormError('');
      if (motherFlocks.length > 0 && !sourceFlockId) {
        setSourceFlockId(String(motherFlocks[0].id));
      }
    }
  }, [openCreateModal, motherFlocks, sourceFlockId]);

  // Standalone quick hatch-rate calculator state
  const [calcSet, setCalcSet] = useState(188);
  const [calcInfertile, setCalcInfertile] = useState(14);
  const [calcHatched, setCalcHatched] = useState(154);

  const calcResult = calculateHatchRates(calcSet, calcInfertile, calcHatched);
  const batchFinancials = useMemo(() => {
    const map = new Map<number, ReturnType<typeof buildBatchPnL>[number]>();
    for (const row of buildBatchPnL(data.batches, data.sales, data.expenses)) {
      map.set(row.batch.id, row);
    }
    return map;
  }, [data.batches, data.sales, data.expenses]);

  const occupancyPct = Math.min(
    100,
    Math.round((data.activeEggsInIncubator / data.incubatorCapacity) * 100)
  );

  const eggsNum = Number(eggsSet) || 0;
  const exceedsCapacity = eggsNum > data.remainingIncubatorSlots;

  function handleSpeciesChange(next: BatchSpecies) {
    setSpecies(next);
    if (next === 'chicken') setIncubationDays(21);
    else if (next === 'duck') setIncubationDays(28);
  }

  function openEditModal(batch: IncubatorBatch) {
    setEditingBatch(batch);
    setInfertileCount(batch.candlingDay7Infertile);
    setDeadLockdown(batch.candlingLockdownDead);
    setHatchedChicks(batch.hatchedChicks);
    setChicksForFlock(batch.chicksForFlock);
    setEditStatus(batch.status);
    setCreateBrooder(batch.status !== 'hatched');
    setBrooderName(
      lang === 'bn'
        ? `নতুন ফ্লক (${batch.batchCode})`
        : `Brooder (${batch.batchCode})`
    );
    setEditNotes(batch.notes);
    setEditError('');
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    if (eggsNum <= 0) {
      setFormError(lang === 'bn' ? 'সঠিক ডিমের সংখ্যা দিন' : 'Enter a valid egg count');
      return;
    }
    if (exceedsCapacity) {
      setFormError(`${t('capacityWarning')} ${data.remainingIncubatorSlots}`);
      return;
    }

    const effectiveSourceType = motherFlocks.length > 0 ? sourceType : 'purchased';
    const resolvedFlockId =
      effectiveSourceType === 'own_flock'
        ? Number(sourceFlockId || motherFlocks[0]?.id || 0) || null
        : null;

    setSubmitting(true);
    try {
      await onCreateBatch({
        batchCode: batchCode.trim() || `BATCH-${data.batches.length + 1}`,
        species,
        incubationDays,
        sourceType: effectiveSourceType,
        sourceFlockId: resolvedFlockId,
        eggsSet: eggsNum,
        setDate,
        notes,
      });
      setBatchCode('');
      setEggsSet('');
      setNotes('');
      onOpenCreateChange(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error creating batch');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingBatch) return;
    setEditError('');
    const maxHatchable = Math.max(0, editingBatch.eggsSet - infertileCount - deadLockdown);
    if (hatchedChicks > maxHatchable) {
      setEditError(
        lang === 'bn'
          ? `ফোটা বাচ্চা (${hatchedChicks}) ভালো ডিমের সংখ্যার (${maxHatchable}) চেয়ে বেশি হতে পারে না`
          : `Hatched chicks (${hatchedChicks}) cannot exceed remaining eggs (${maxHatchable})`
      );
      return;
    }
    setSubmitting(true);
    try {
      const kept = Math.min(hatchedChicks, Math.max(0, chicksForFlock));
      const forSale = Math.max(0, hatchedChicks - kept);
      await onUpdateBatch(editingBatch.id, {
        candlingDay7Infertile: infertileCount,
        candlingLockdownDead: deadLockdown,
        hatchedChicks,
        chicksForFlock: kept,
        chicksForSale: forSale,
        status: editStatus,
        notes: editNotes,
        createFlockName: editStatus === 'hatched' && createBrooder && kept > 0 ? brooderName : '',
      });
      setEditingBatch(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update batch');
    } finally {
      setSubmitting(false);
    }
  }

  const editRates = editingBatch
    ? calculateHatchRates(editingBatch.eggsSet, infertileCount, hatchedChicks)
    : null;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header & Primary Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
            {t('incubatorHeading')}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">{t('incubatorSubtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => onOpenCreateChange(true)}
          className="min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          {t('newBatchBtn')}
        </button>
      </div>

      {/* Hallmark Dark 188-Egg Machine Capacity Strip with Cursor-Reactive Hairline Blueprint */}
      <div
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        className="bg-[#0D1F18] hairline-grid-bg text-white rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-center gap-3.5 sm:gap-4 min-w-0 flex-1">
          <HairlineIncubatorBlueprint
            occupancyPct={occupancyPct}
            offset={offset}
            className="w-16 h-16 sm:w-20 sm:h-20 shrink-0"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-sm font-semibold text-white">{t('incubatorStatusTitle')}</div>
              <div className="text-xs sm:text-sm font-mono tabular-nums text-emerald-100/80">
                <span className="font-semibold text-white">{data.activeEggsInIncubator}</span> /{' '}
                {data.incubatorCapacity} {t('eggsUnit')} ·{' '}
                <span className="text-emerald-300 font-semibold">
                  {data.remainingIncubatorSlots} {t('kpiIncubatorFree')}
                </span>
              </div>
            </div>
            <div className="w-full h-2.5 bg-white/10 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 rounded-full ${
                  occupancyPct >= 95 ? 'bg-amber-400' : 'bg-emerald-400'
                }`}
                style={{ width: `${occupancyPct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Batches Grid + Recessed Sage Hatch Rate Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 space-y-4">
          {data.batches.length === 0 ? (
            <div className="bg-white border border-slate-200/85 rounded-2xl p-8 text-center space-y-3">
              <HairlineEmptyStateSketch variant="incubator" className="w-24 h-18" />
              <p className="text-sm text-slate-600">{t('noDataYet')}</p>
              <button
                type="button"
                onClick={() => onOpenCreateChange(true)}
                className="min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-xl hover:bg-emerald-800 inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                {t('newBatchBtn')}
              </button>
            </div>
          ) : (
            data.batches.map((batch) => {
              const tl = getBatchTimeline(batch);
              const rates = calculateHatchRates(
                batch.eggsSet,
                batch.candlingDay7Infertile,
                batch.hatchedChicks
              );
              const sourceFlock = data.flocks.find((f) => f.id === batch.sourceFlockId);
              const speciesText =
                batch.species === 'duck'
                  ? lang === 'bn'
                    ? 'হাঁসের ডিম'
                    : 'Duck Eggs'
                  : batch.species === 'chicken'
                  ? lang === 'bn'
                    ? 'মুরগির ডিম'
                    : 'Chicken Eggs'
                  : lang === 'bn'
                  ? 'অন্যান্য'
                  : 'Other';

              return (
                <div
                  key={batch.id}
                  className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <h3 className="text-base font-semibold tracking-tight text-slate-900">
                          {batch.batchCode}
                        </h3>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs font-medium text-slate-600">
                          {speciesText} ({tl.totalDays} {t('dayLabel')})
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            batch.status === 'hatched'
                              ? 'text-emerald-700'
                              : batch.status === 'cancelled'
                              ? 'text-slate-500'
                              : 'text-amber-700'
                          }`}
                        >
                          {batch.status === 'hatched'
                            ? t('statusHatched')
                            : batch.status === 'cancelled'
                            ? t('statusCancelled')
                            : t('statusIncubating')}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-500 leading-relaxed">
                        {batch.sourceType === 'own_flock' && sourceFlock
                          ? `${t('sourceOwnFlock')}: ${sourceFlock.name}`
                          : t('sourcePurchased')}{' '}
                        · {t('setDate')}: <span className="font-mono">{formatDateShort(batch.setDate)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(batch)}
                        className="hidden sm:inline-flex min-h-[38px] px-3 py-1.5 text-xs font-semibold text-emerald-950 bg-[#EAF0EC] hover:bg-emerald-100 rounded-xl transition-colors whitespace-nowrap"
                      >
                        {t('updateCandlingHatch')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteBatch(batch)}
                        aria-label={t('delete')}
                        className="h-10 w-10 inline-flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Key numbers grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-xs">
                    <div>
                      <div className="text-slate-500 leading-snug">{t('eggsSetCount')}</div>
                      <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-slate-900">
                        {batch.eggsSet}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 leading-snug">{t('infertileDay7')}</div>
                      <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-slate-900">
                        {batch.candlingDay7Infertile}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 leading-snug">{t('hatchedChicksCount')}</div>
                      <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-emerald-700">
                        {batch.hatchedChicks}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 leading-snug">{t('overallHatchRate')}</div>
                      <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-slate-900">
                        {batch.hatchedChicks > 0 ? `${rates.overallHatchRatePct}%` : '—'}
                      </div>
                    </div>
                  </div>

                  {batch.status === 'incubating' && (
                    <div className="space-y-2.5 pt-2">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-600 font-mono tabular-nums">
                        <span className="font-semibold text-slate-800">
                          {t('dayLabel')} {tl.currentDay}/{tl.totalDays}
                        </span>
                        <span className="hidden sm:inline">
                          {t('candlingDay7')}: {formatDateShort(tl.candling1Date)} · {t('lockdownDay')}:{' '}
                          {formatDateShort(tl.lockdownDate)} · {t('hatchDay')}:{' '}
                          {formatDateShort(tl.hatchDate)}
                        </span>
                        <span className="sm:hidden text-emerald-700 font-semibold">
                          {tl.progressPct}%
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 rounded-full"
                          style={{ width: `${tl.progressPct}%` }}
                        />
                      </div>
                      {/* Borderless tonal 3-cell date breakdown on mobile */}
                      <div className="grid grid-cols-3 divide-x divide-slate-200/70 sm:hidden text-[11px] bg-slate-50/90 rounded-xl p-2.5">
                        <div className="min-w-0 pr-1.5">
                          <div className="text-slate-500 leading-tight">{t('candlingDay7')}</div>
                          <div className="font-mono font-semibold text-slate-800 mt-0.5">
                            {formatDateShort(tl.candling1Date)}
                          </div>
                        </div>
                        <div className="min-w-0 px-2">
                          <div className="text-slate-500 leading-tight">{t('lockdownDay')}</div>
                          <div className="font-mono font-semibold text-slate-800 mt-0.5">
                            {formatDateShort(tl.lockdownDate)}
                          </div>
                        </div>
                        <div className="min-w-0 pl-2">
                          <div className="text-slate-500 leading-tight">{t('hatchDay')}</div>
                          <div className="font-mono font-semibold text-emerald-700 mt-0.5">
                            {formatDateShort(tl.hatchDate)}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {batch.status === 'hatched' && (
                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-3 pt-1">
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {t('fertilityRate')}: <span className="font-mono">{rates.fertilityRatePct}%</span>
                      </span>
                      <span className="text-slate-300">·</span>
                      <span>
                        {t('hatchOfFertile')}: <span className="font-mono font-medium">{rates.hatchOfFertilePct}%</span>
                      </span>
                      <span className="text-slate-300">·</span>
                      <span>
                        {t('chicksKeepFlock')}: <span className="font-mono font-medium">{batch.chicksForFlock}</span> /{' '}
                        {t('chicksForMarket')}: <span className="font-mono font-medium">{batch.chicksForSale}</span>
                      </span>
                    </div>
                  )}

                  {(() => {
                    const fin = batchFinancials.get(batch.id);
                    if (!fin || (fin.totalCost === 0 && fin.totalSales === 0)) return null;
                    return (
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
                        <span>
                          {t('totalBatchCost')}: <strong className="text-slate-900">{formatTaka(fin.totalCost)}</strong>
                        </span>
                        <span className="text-slate-300">·</span>
                        <span>
                          {t('batchSalesLabel')}: <strong className="text-slate-900">{formatTaka(fin.totalSales)}</strong>
                        </span>
                        <span className="text-slate-300">·</span>
                        <span>
                          {t('netLabel')}:{' '}
                          <strong className={fin.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'}>
                            {fin.netProfit > 0 ? `+${formatTaka(fin.netProfit)}` : formatTaka(fin.netProfit)}
                          </strong>
                        </span>
                      </div>
                    );
                  })()}

                  {batch.notes && (
                    <p className="text-xs text-slate-500 pt-1">{batch.notes}</p>
                  )}

                  {/* Full-width thumb-friendly update button on mobile */}
                  <button
                    type="button"
                    onClick={() => openEditModal(batch)}
                    className="sm:hidden w-full min-h-[44px] px-4 py-2 text-xs font-semibold text-emerald-950 bg-[#EAF0EC] active:bg-emerald-100 rounded-xl transition-colors"
                  >
                    {t('updateCandlingHatch')}
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Hallmark Recessed Sage Side Panel: Interactive Hatching Rate Calculator */}
        <div className="lg:col-span-4">
          <div className="bg-[#EAF0EC] hairline-sage-grid rounded-2xl p-4 sm:p-5 space-y-4 lg:sticky lg:top-20">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-emerald-800 shrink-0" />
              <h2 className="text-sm font-semibold text-emerald-950">{t('hatchRateCalcTitle')}</h2>
            </div>

            <div className="space-y-2.5 sm:space-y-3">
              <div className="flex items-center justify-between gap-3 sm:block">
                <label className="block text-xs font-medium text-emerald-950/75 sm:mb-1 leading-snug">
                  {t('eggsSetCount')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={188}
                  value={calcSet}
                  onChange={(e) => setCalcSet(Math.max(1, Number(e.target.value)))}
                  className="w-24 sm:w-full h-11 px-3 bg-white border border-slate-200/85 rounded-xl text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
                />
              </div>
              <div className="flex items-center justify-between gap-3 sm:block">
                <label className="block text-xs font-medium text-emerald-950/75 sm:mb-1 leading-snug">
                  {t('infertileDay7')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={calcSet}
                  value={calcInfertile}
                  onChange={(e) => setCalcInfertile(Math.max(0, Number(e.target.value)))}
                  className="w-24 sm:w-full h-11 px-3 bg-white border border-slate-200/85 rounded-xl text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
                />
              </div>
              <div className="flex items-center justify-between gap-3 sm:block">
                <label className="block text-xs font-medium text-emerald-950/75 sm:mb-1 leading-snug">
                  {t('hatchedChicksCount')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={calcSet}
                  value={calcHatched}
                  onChange={(e) => setCalcHatched(Math.max(0, Number(e.target.value)))}
                  className="w-24 sm:w-full h-11 px-3 bg-white border border-slate-200/85 rounded-xl text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
                />
              </div>
            </div>

            <div className="bg-white rounded-xl p-3.5 space-y-2.5 text-sm shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">{t('fertilityRate')}</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {calcResult.fertilityRatePct}%
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">{t('hatchOfFertile')}</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {calcResult.hatchOfFertilePct}%
                </span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <span className="font-semibold text-slate-900">{t('overallHatchRate')}</span>
                <span className="font-mono tabular-nums text-lg font-semibold text-emerald-700">
                  {calcResult.overallHatchRatePct}%
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Create New Incubator Batch Modal */}
      <Modal
        open={openCreateModal}
        onClose={() => onOpenCreateChange(false)}
        title={t('newBatchBtn')}
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('batchCode')}
              </label>
              <input
                type="text"
                placeholder={`BATCH-${data.batches.length + 1}`}
                value={batchCode}
                onChange={(e) => setBatchCode(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('setDate')}
              </label>
              <input
                type="date"
                value={setDate}
                onChange={(e) => setSetDate(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('eggSpecies')}
              </label>
              <select
                value={species}
                onChange={(e) => handleSpeciesChange(e.target.value as BatchSpecies)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="chicken">{t('speciesChicken21')}</option>
                <option value="duck">{t('speciesDuck28')}</option>
                <option value="other">{t('speciesOtherCustom')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('incubationDaysLabel')}
              </label>
              <input
                type="number"
                min={10}
                max={45}
                value={incubationDays}
                onChange={(e) => setIncubationDays(Number(e.target.value) || 21)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('eggsSetCount')} ({t('kpiIncubatorFree')}: {data.remainingIncubatorSlots})
            </label>
            <input
              type="number"
              min={1}
              max={188}
              required
              placeholder="e.g. 60"
              value={eggsSet}
              onChange={(e) => setEggsSet(e.target.value)}
              className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            {exceedsCapacity && (
              <div className="mt-1.5 flex items-center gap-1.5 text-xs text-red-600 font-medium">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {t('capacityWarning')} {data.remainingIncubatorSlots} {t('eggsUnit')}
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('eggSource')}
              </label>
              <select
                value={motherFlocks.length > 0 ? sourceType : 'purchased'}
                onChange={(e) => setSourceType(e.target.value as 'own_flock' | 'purchased')}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {motherFlocks.length > 0 && (
                  <option value="own_flock">{t('sourceOwnFlock')}</option>
                )}
                <option value="purchased">{t('sourcePurchased')}</option>
              </select>
            </div>
            {sourceType === 'own_flock' && motherFlocks.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('selectSourceFlock')}
                </label>
                <select
                  value={sourceFlockId}
                  onChange={(e) => setSourceFlockId(e.target.value)}
                  className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="">--</option>
                  {motherFlocks.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t('notes')}</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {formError && <p className="text-xs font-medium text-red-600">{formError}</p>}

          <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2 pt-2">
            <button
              type="button"
              onClick={() => onOpenCreateChange(false)}
              className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting || exceedsCapacity}
              className="min-h-[46px] sm:min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-xl transition-colors"
            >
              {submitting ? t('saving') : t('save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Update Candling & Hatch Modal */}
      <Modal
        open={Boolean(editingBatch)}
        onClose={() => setEditingBatch(null)}
        title={
          editingBatch
            ? `${editingBatch.batchCode} — ${t('updateCandlingHatch')}`
            : t('updateCandlingHatch')
        }
      >
        {editingBatch && (
          <form onSubmit={handleUpdateSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1 leading-snug">
                  {t('infertileDay7')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={editingBatch.eggsSet}
                  value={infertileCount}
                  onChange={(e) => setInfertileCount(Math.max(0, Number(e.target.value)))}
                  className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1 leading-snug">
                  {t('deadLockdown')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={editingBatch.eggsSet}
                  value={deadLockdown}
                  onChange={(e) => setDeadLockdown(Math.max(0, Number(e.target.value)))}
                  className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1 leading-snug">
                  {t('hatchedChicksCount')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={editingBatch.eggsSet}
                  value={hatchedChicks}
                  onChange={(e) => {
                    const v = Math.max(0, Math.min(editingBatch.eggsSet, Number(e.target.value)));
                    setHatchedChicks(v);
                    if (chicksForFlock > v) setChicksForFlock(v);
                  }}
                  className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1 leading-snug">
                  {t('chicksKeepFlock')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={hatchedChicks}
                  value={chicksForFlock}
                  onChange={(e) =>
                    setChicksForFlock(Math.max(0, Math.min(hatchedChicks, Number(e.target.value))))
                  }
                  className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            {editRates && (
              <div className="bg-slate-100/80 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                <span>
                  {t('fertilityRate')}: <strong>{editRates.fertilityRatePct}%</strong>
                </span>
                <span>
                  {t('overallHatchRate')}: <strong className="text-emerald-700">{editRates.overallHatchRatePct}%</strong>
                </span>
                <span>
                  {t('chicksForMarket')}: <strong>{Math.max(0, hatchedChicks - chicksForFlock)}</strong>
                </span>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {lang === 'bn' ? 'ব্যাচের অবস্থা' : 'Batch Status'}
              </label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as BatchStatus)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="incubating">{t('statusIncubating')}</option>
                <option value="hatched">{t('statusHatched')}</option>
                <option value="cancelled">{t('statusCancelled')}</option>
              </select>
            </div>

            {editStatus === 'hatched' && chicksForFlock > 0 && editingBatch.status !== 'hatched' && (
              <div className="space-y-2.5 bg-[#EAF0EC] rounded-xl p-3">
                <label className="flex items-center gap-2.5 text-xs font-medium text-emerald-950 cursor-pointer min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={createBrooder}
                    onChange={(e) => setCreateBrooder(e.target.checked)}
                    className="w-4 h-4 accent-emerald-700 rounded"
                  />
                  <span>{t('autoCreateBrooder')}</span>
                </label>
                {createBrooder && (
                  <input
                    type="text"
                    value={brooderName}
                    onChange={(e) => setBrooderName(e.target.value)}
                    placeholder={t('newBrooderFlockName')}
                    className="w-full h-11 sm:h-10 px-3 bg-white border border-slate-200 rounded-xl text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t('notes')}</label>
              <input
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-xl text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            {editError && <p className="text-xs font-medium text-red-600">{editError}</p>}

            <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingBatch(null)}
                className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[46px] sm:min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-xl transition-colors"
              >
                {submitting ? t('saving') : t('save')}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Confirm Delete Batch Modal */}
      <Modal
        open={Boolean(confirmDeleteBatch)}
        onClose={() => setConfirmDeleteBatch(null)}
        title={t('delete')}
      >
        {confirmDeleteBatch && (
          <div className="space-y-4">
            <p className="text-sm text-slate-700">
              {lang === 'bn'
                ? `আপনি কি নিশ্চিত যে "${confirmDeleteBatch.batchCode}" ব্যাচটি মুছে ফেলতে চান?`
                : `Are you sure you want to delete batch "${confirmDeleteBatch.batchCode}"?`}
            </p>
            <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteBatch(null)}
                className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = confirmDeleteBatch.id;
                  setConfirmDeleteBatch(null);
                  await onDeleteBatch(id);
                }}
                className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-xl"
              >
                {t('delete')}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
