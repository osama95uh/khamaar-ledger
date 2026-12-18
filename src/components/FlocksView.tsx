import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Camera, Egg, Layers, Plus, Receipt, Skull, Trash2, X } from 'lucide-react';
import type { Lang, TranslationKey } from '../i18n/translations.ts';
import {
  addDaysISO,
  daysElapsed,
  formatDateShort,
  formatTaka,
  todayISO,
  weeksElapsed,
} from '../lib/farmCalculations.ts';
import type {
  AcquisitionType,
  BirdSpecies,
  ExpenseCategory,
  FarmStateSnapshot,
  Flock,
  FlockPhoto,
  FlockStage,
} from '../types/farm.ts';
import { FlockGalleryModal } from './FlockGalleryModal.tsx';
import { Modal } from './Modal.tsx';

interface FlocksViewProps {
  data: FarmStateSnapshot;
  lang: Lang;
  t: (k: TranslationKey) => string;
  openAddFlockModal: boolean;
  onOpenAddFlockChange: (open: boolean) => void;
  openLogEggsModal: boolean;
  onOpenLogEggsChange: (open: boolean) => void;
  onCreateFlock: (payload: Record<string, unknown>) => Promise<void>;
  onUpdateFlock: (id: number, payload: Record<string, unknown>) => Promise<void>;
  onDeleteFlock: (id: number) => Promise<void>;
  onCreateEggLog: (payload: Record<string, unknown>) => Promise<void>;
  onDeleteEggLog: (id: number) => Promise<void>;
  onCreateExpense: (payload: Record<string, unknown>) => Promise<void>;
  onCreateFlockPhoto: (payload: Record<string, unknown>) => Promise<void>;
  onDeleteFlockPhoto: (id: number) => Promise<void>;
}

export function FlocksView({
  data,
  lang,
  t,
  openAddFlockModal,
  onOpenAddFlockChange,
  openLogEggsModal,
  onOpenLogEggsChange,
  onCreateFlock,
  onUpdateFlock,
  onDeleteFlock,
  onCreateEggLog,
  onDeleteEggLog,
  onCreateExpense,
  onCreateFlockPhoto,
  onDeleteFlockPhoto,
}: FlocksViewProps) {
  const [filter, setFilter] = useState<'all' | 'mother_flock' | 'young' | 'duck'>('all');

  // Add Flock Form State
  const [name, setName] = useState('');
  const [species, setSpecies] = useState<BirdSpecies>('chicken');
  const [breedLabel, setBreedLabel] = useState('');
  const [stage, setStage] = useState<FlockStage>('mother_flock');
  const [birdCount, setBirdCount] = useState('25');
  const [ageDays, setAgeDays] = useState('0');
  const [startDate, setStartDate] = useState(todayISO());
  const [acquisitionType, setAcquisitionType] = useState<AcquisitionType>('purchased');
  const [vaccineNotes, setVaccineNotes] = useState('');
  const [flockError, setFlockError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Refresh daily age display automatically when date rolls over or app returns to foreground
  const [todayTick, setTodayTick] = useState(() => todayISO());
  useEffect(() => {
    const syncDate = () => {
      const current = todayISO();
      setTodayTick((prev) => (prev === current ? prev : current));
    };
    const intervalId = window.setInterval(syncDate, 60_000);
    document.addEventListener('visibilitychange', syncDate);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', syncDate);
    };
  }, []);

  // Daily Egg Log Form State
  const activeFlocks = useMemo(
    () => data.flocks.filter((f) => f.status === 'active'),
    [data.flocks]
  );
  const [eggFlockId, setEggFlockId] = useState<string>('');
  const [logDate, setLogDate] = useState(todayISO());
  const [totalEggs, setTotalEggs] = useState('');
  const [crackedEggs, setCrackedEggs] = useState('0');
  const [fertileEggs, setFertileEggs] = useState('');
  const [eggNotes, setEggNotes] = useState('');
  const [eggError, setEggError] = useState('');

  // Stage / Mortality Edit Modal
  const [editingFlock, setEditingFlock] = useState<Flock | null>(null);
  const [editName, setEditName] = useState('');
  const [editBirdCount, setEditBirdCount] = useState('0');
  const [editAgeDays, setEditAgeDays] = useState('0');
  const [editStartDate, setEditStartDate] = useState(todayISO());
  const [editStage, setEditStage] = useState<FlockStage>('mother_flock');
  const [editStatus, setEditStatus] = useState<'active' | 'sold_out'>('active');
  const [mortCount, setMortCount] = useState('0');
  const [editVaccine, setEditVaccine] = useState('');
  const [confirmDeleteFlock, setConfirmDeleteFlock] = useState<Flock | null>(null);
  const [confirmDeleteEggLogId, setConfirmDeleteEggLogId] = useState<number | null>(null);

  // Quick Inline Card Actions (No Modal)
  const [quickPanel, setQuickPanel] = useState<{
    flockId: number;
    mode: 'mortality' | 'expense';
  } | null>(null);
  const [quickMortInput, setQuickMortInput] = useState('1');
  const [quickExpCategory, setQuickExpCategory] = useState<ExpenseCategory>('feed');
  const [quickExpAmount, setQuickExpAmount] = useState('');
  const [quickExpDesc, setQuickExpDesc] = useState('');
  const [quickBusyFlockId, setQuickBusyFlockId] = useState<number | null>(null);
  const [quickError, setQuickError] = useState('');

  const flockExpenseTotals = useMemo(() => {
    const map = new Map<number, number>();
    for (const exp of data.expenses) {
      if (exp.flockId) {
        map.set(exp.flockId, (map.get(exp.flockId) ?? 0) + exp.amount);
      }
    }
    return map;
  }, [data.expenses]);

  const [galleryFlockId, setGalleryFlockId] = useState<number | null>(null);
  const galleryFlock = useMemo(
    () => (galleryFlockId ? data.flocks.find((f) => f.id === galleryFlockId) ?? null : null),
    [data.flocks, galleryFlockId]
  );

  const photosByFlock = useMemo(() => {
    const map = new Map<number, FlockPhoto[]>();
    for (const p of data.flockPhotos ?? []) {
      const list = map.get(p.flockId) ?? [];
      list.push(p);
      map.set(p.flockId, list);
    }
    return map;
  }, [data.flockPhotos]);

  const filteredFlocks = useMemo(() => {
    return data.flocks.filter((f) => {
      if (filter === 'mother_flock') return f.stage === 'mother_flock';
      if (filter === 'young') return f.stage === 'brooder' || f.stage === 'grower';
      if (filter === 'duck') return f.species === 'duck';
      return true;
    });
  }, [data.flocks, filter]);

  function toggleQuickPanel(flockId: number, mode: 'mortality' | 'expense') {
    setQuickError('');
    setQuickPanel((cur) => {
      if (cur && cur.flockId === flockId && cur.mode === mode) {
        return null;
      }
      if (mode === 'mortality') {
        setQuickMortInput('1');
      } else {
        setQuickExpCategory('feed');
        setQuickExpAmount('');
        setQuickExpDesc('');
      }
      return { flockId, mode };
    });
  }

  async function submitQuickMortality(flock: Flock, count: number) {
    const alive = flock.femaleCount + flock.maleCount;
    const clamped = Math.max(0, Math.min(alive, Math.trunc(count)));
    if (clamped <= 0) {
      setQuickError(lang === 'bn' ? 'সঠিক মৃত্যু সংখ্যা দিন' : 'Enter a valid mortality count');
      return;
    }
    setQuickError('');
    setQuickBusyFlockId(flock.id);
    try {
      await onUpdateFlock(flock.id, { addMortalityTotal: clamped });
      setQuickPanel(null);
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : 'Failed to update mortality');
    } finally {
      setQuickBusyFlockId(null);
    }
  }

  async function submitQuickExpense(e: React.FormEvent, flockId: number) {
    e.preventDefault();
    const amt = Number(quickExpAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setQuickError(lang === 'bn' ? 'সঠিক টাকার পরিমাণ লিখুন' : 'Enter a valid expense amount');
      return;
    }
    setQuickError('');
    setQuickBusyFlockId(flockId);
    try {
      await onCreateExpense({
        category: quickExpCategory,
        amount: amt,
        expenseDate: todayISO(),
        flockId,
        description: quickExpDesc.trim(),
      });
      setQuickExpAmount('');
      setQuickExpDesc('');
      setQuickPanel(null);
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : 'Failed to save expense');
    } finally {
      setQuickBusyFlockId(null);
    }
  }

  function getSpeciesText(s: BirdSpecies) {
    if (s === 'duck') return t('speciesDuck');
    if (s === 'sonali') return t('speciesSonali');
    if (s === 'other') return t('speciesOther');
    return t('speciesChicken');
  }

  function getStageText(st: FlockStage) {
    if (st === 'brooder') return t('stageBrooder');
    if (st === 'grower') return t('stageGrower');
    return t('stageMotherFlock');
  }

  function openEggModalForFlock(flockId?: number) {
    const defaultId =
      flockId ??
      activeFlocks.find((f) => f.stage === 'mother_flock')?.id ??
      activeFlocks[0]?.id ??
      0;
    setEggFlockId(defaultId ? String(defaultId) : '');
    setLogDate(todayISO());
    setTotalEggs('');
    setCrackedEggs('0');
    setFertileEggs('');
    setEggNotes('');
    setEggError('');
    onOpenLogEggsChange(true);
  }

  function openEditModal(flock: Flock) {
    setEditingFlock(flock);
    setEditName(flock.name);
    setEditBirdCount(String(flock.femaleCount + flock.maleCount));
    setEditStartDate(flock.startDate);
    setEditAgeDays(String(daysElapsed(flock.startDate)));
    setEditStage(flock.stage);
    setEditStatus(flock.status);
    setMortCount('0');
    setEditVaccine(flock.vaccineNotes);
  }

  function handleAgeDaysChange(val: string) {
    setAgeDays(val);
    if (val.trim() !== '') {
      const days = Math.max(0, Math.floor(Number(val) || 0));
      setStartDate(addDaysISO(todayISO(), -days));
    }
  }

  function handleStartDateChange(val: string) {
    setStartDate(val);
    if (val) {
      setAgeDays(String(daysElapsed(val)));
    }
  }

  async function handleCreateFlock(e: React.FormEvent) {
    e.preventDefault();
    setFlockError('');
    const totalCount = Math.max(0, Number(birdCount) || 0);
    if (!name.trim()) {
      setFlockError(lang === 'bn' ? 'ফ্লকের নাম লিখুন' : 'Please enter a flock name');
      return;
    }
    if (totalCount <= 0) {
      setFlockError(lang === 'bn' ? 'কমপক্ষে ১টি মুরগি বা হাঁস দিন' : 'At least 1 bird is required');
      return;
    }

    const effectiveStartDate = startDate || todayISO();

    setSubmitting(true);
    try {
      await onCreateFlock({
        name: name.trim(),
        species,
        breedLabel: breedLabel.trim(),
        stage,
        femaleCount: totalCount,
        maleCount: 0,
        acquisitionType,
        startDate: effectiveStartDate,
        vaccineNotes: vaccineNotes.trim(),
      });
      setName('');
      setBreedLabel('');
      setAgeDays('0');
      setStartDate(todayISO());
      setVaccineNotes('');
      onOpenAddFlockChange(false);
    } catch (err) {
      setFlockError(err instanceof Error ? err.message : 'Failed to create flock');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogEggsSubmit(e: React.FormEvent) {
    e.preventDefault();
    setEggError('');
    const selectedId = Number(eggFlockId) || activeFlocks[0]?.id || 0;
    const total = Math.max(0, Number(totalEggs) || 0);
    const cracked = Math.max(0, Math.min(total, Number(crackedEggs) || 0));
    const fertile =
      fertileEggs.trim() === ''
        ? Math.max(0, total - cracked)
        : Math.max(0, Math.min(total - cracked, Number(fertileEggs) || 0));

    if (!selectedId) {
      setEggError(lang === 'bn' ? 'আগে একটি ফ্লক যোগ করুন' : 'Please add a flock first');
      return;
    }
    if (total <= 0) {
      setEggError(lang === 'bn' ? 'মোট ডিমের সংখ্যা লিখুন' : 'Enter total eggs collected');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateEggLog({
        flockId: selectedId,
        logDate,
        totalEggs: total,
        crackedEggs: cracked,
        fertileEggs: fertile,
        notes: eggNotes.trim(),
      });
      onOpenLogEggsChange(false);
    } catch (err) {
      setEggError(err instanceof Error ? err.message : 'Failed to log eggs');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateFlockSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingFlock) return;
    setSubmitting(true);
    try {
      const updatedTotal = Math.max(0, Number(editBirdCount) || 0);
      const lost = Math.max(0, Number(mortCount) || 0);
      const nextCount = Math.max(0, updatedTotal - lost);
      await onUpdateFlock(editingFlock.id, {
        name: editName.trim() || editingFlock.name,
        stage: editStage,
        status: editStatus,
        femaleCount: nextCount,
        maleCount: 0,
        startDate: editStartDate || editingFlock.startDate,
        mortalityCount: editingFlock.mortalityCount + Math.min(updatedTotal, lost),
        vaccineNotes: editVaccine.trim(),
      });
      setEditingFlock(null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-slate-900">{t('flocksHeading')}</h1>
          <p className="text-sm text-slate-600 mt-0.5">{t('flocksSubtitle')}</p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => openEggModalForFlock()}
            className="min-h-[44px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium text-emerald-900 bg-[#EAF0EC] hover:bg-emerald-100/80 rounded-xl transition-colors inline-flex items-center justify-center gap-1.5 sm:gap-2 leading-snug text-center"
          >
            <Egg className="w-4 h-4 shrink-0 text-emerald-700" />
            <span>{t('logDailyEggsBtn')}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenAddFlockChange(true)}
            className="min-h-[44px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors inline-flex items-center justify-center gap-1.5 sm:gap-2 leading-snug text-center shadow-xs"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{t('addFlockBtn')}</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex sm:inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto no-scrollbar">
        {(
          [
            ['all', t('all')],
            ['mother_flock', t('kpiMotherHens')],
            ['young', lang === 'bn' ? 'বাচ্চা ও গ্রোয়ার' : 'Chicks & Grower'],
            ['duck', t('speciesDuck')],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`min-h-[40px] sm:min-h-[34px] px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              filter === key
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Flock Cards Grid */}
      {filteredFlocks.length === 0 ? (
        <div className="bg-white border border-slate-200/85 rounded-2xl p-8 text-center space-y-3">
          <p className="text-sm text-slate-600">{t('noDataYet')}</p>
          <button
            type="button"
            onClick={() => onOpenAddFlockChange(true)}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-emerald-700 rounded-xl hover:bg-emerald-800 inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            {t('addFlockBtn')}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredFlocks.map((flock) => {
            const totalAlive = flock.femaleCount + flock.maleCount;
            void todayTick;
            const ageDays = daysElapsed(flock.startDate);
            const ageWks = weeksElapsed(flock.startDate);
            const flockEggsTotal = data.eggLogs
              .filter((l) => l.flockId === flock.id)
              .reduce((s, l) => s + l.totalEggs, 0);

            return (
              <div
                key={flock.id}
                className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">{flock.name}</h3>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      <span className="font-medium text-slate-700">{getSpeciesText(flock.species)}</span>
                      {flock.breedLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{flock.breedLabel}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          flock.stage === 'mother_flock'
                            ? 'text-emerald-700 font-medium'
                            : 'text-amber-700 font-medium'
                        }
                      >
                        {getStageText(flock.stage)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums font-medium text-slate-700">
                        {ageDays} {t('ageDays')}
                        {ageWks > 0 ? ` (${ageWks} ${t('ageWeeks')})` : ''}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteFlock(flock)}
                    aria-label={t('delete')}
                    className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Stats Row */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-slate-100 text-xs">
                  <div>
                    <div className="text-slate-500">{lang === 'bn' ? 'মোট সংখ্যা' : 'Total Birds'}</div>
                    <div className="mt-0.5 font-mono tabular-nums text-base font-semibold text-slate-900">
                      {totalAlive}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{t('flockAgeLabel')}</div>
                    <div className="mt-0.5 font-mono tabular-nums text-base font-semibold text-emerald-700">
                      {ageDays} <span className="text-xs font-medium text-slate-500">{t('ageDays')}</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{t('mortalityCount')}</div>
                    <div className="mt-0.5 font-mono tabular-nums text-base font-semibold text-slate-900">
                      {flock.mortalityCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{lang === 'bn' ? 'ডিম' : 'Eggs'}</div>
                    <div className="mt-0.5 font-mono tabular-nums text-base font-semibold text-emerald-700">
                      {flockEggsTotal}
                    </div>
                  </div>
                </div>

                {flock.vaccineNotes && (
                  <div className="text-xs text-slate-600">
                    {t('vaccineNotes')}: {flock.vaccineNotes}
                  </div>
                )}

                {(() => {
                  const fPhotos = photosByFlock.get(flock.id) ?? [];
                  if (fPhotos.length === 0) return null;

                  // Group photos by day so days with > 1 photo render stacked thumbnails
                  const dayClusterMap = new Map<
                    string,
                    { takenDate: string; ageDays: number; cover: FlockPhoto; count: number }
                  >();
                  const sortedPhotos = [...fPhotos].sort(
                    (a, b) => b.takenDate.localeCompare(a.takenDate) || b.id - a.id
                  );
                  for (const ph of sortedPhotos) {
                    const existing = dayClusterMap.get(ph.takenDate);
                    if (existing) {
                      existing.count += 1;
                    } else {
                      dayClusterMap.set(ph.takenDate, {
                        takenDate: ph.takenDate,
                        ageDays: ph.ageDays,
                        cover: ph,
                        count: 1,
                      });
                    }
                  }
                  const clusters = Array.from(dayClusterMap.values());

                  return (
                    <button
                      type="button"
                      onClick={() => setGalleryFlockId(flock.id)}
                      className="flex items-center gap-3 pt-1 text-left group"
                    >
                      <div className="flex items-center gap-2">
                        {clusters.slice(0, 3).map((cluster) => (
                          <div key={cluster.takenDate} className="relative shrink-0">
                            {cluster.count > 1 && (
                              <div
                                aria-hidden="true"
                                className="absolute -top-1 -right-1 w-12 h-10 rounded-lg bg-[#EAF0EC] border border-emerald-700/20"
                              />
                            )}
                            <div className="relative w-12 h-10 rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
                              <img
                                src={cluster.cover.photoData}
                                alt={cluster.cover.caption || flock.name}
                                className="w-full h-full object-cover"
                              />
                              {cluster.count > 1 && (
                                <span className="absolute top-0.5 right-0.5 px-1 rounded bg-emerald-700 text-white text-[9px] font-mono font-semibold leading-tight">
                                  ×{cluster.count}
                                </span>
                              )}
                              <span className="absolute bottom-0 inset-x-0 bg-slate-900/70 text-white text-[9px] font-mono text-center leading-tight">
                                {cluster.ageDays}d
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 group-hover:underline">
                        {clusters.length < fPhotos.length && (
                          <Layers className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {lang === 'bn'
                            ? `${fPhotos.length}টি ছবি (${clusters.length} দিন)`
                            : `${fPhotos.length} photo${fPhotos.length > 1 ? 's' : ''} · ${clusters.length} day${clusters.length > 1 ? 's' : ''}`}
                        </span>
                      </span>
                    </button>
                  );
                })()}

                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      {t('flockExpenseTotal')}: {formatTaka(flockExpenseTotals.get(flock.id) ?? 0)} ·{' '}
                      {flock.acquisitionType === 'purchased'
                        ? t('acquiredPurchased')
                        : t('acquiredHatched')}
                    </span>
                  </div>

                  {/* Mobile 2-tier thumb-friendly borderless tonal action grid */}
                  <div className="sm:hidden space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => openEggModalForFlock(flock.id)}
                        className="min-h-[44px] px-3 py-2 text-xs font-semibold text-emerald-900 bg-[#EAF0EC] active:bg-emerald-100 rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Egg className="w-4 h-4 shrink-0 text-emerald-700" />
                        <span>{t('quickLogEggs')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={quickBusyFlockId === flock.id}
                        onClick={() => toggleQuickPanel(flock.id, 'expense')}
                        className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-40 ${
                          quickPanel?.flockId === flock.id && quickPanel.mode === 'expense'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-slate-100/90 text-slate-700 active:bg-amber-50'
                        }`}
                      >
                        <Receipt className="w-4 h-4 shrink-0" />
                        <span>{t('quickExpenseBtn')}</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={totalAlive <= 0 || quickBusyFlockId === flock.id}
                        onClick={() => toggleQuickPanel(flock.id, 'mortality')}
                        className={`min-h-[54px] px-2 py-2 text-[11px] font-medium rounded-xl transition-colors flex flex-col items-center justify-center gap-1 leading-tight text-center disabled:opacity-40 ${
                          quickPanel?.flockId === flock.id && quickPanel.mode === 'mortality'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-slate-100/90 text-slate-700 active:bg-red-50'
                        }`}
                      >
                        <Skull className="w-4 h-4 shrink-0" />
                        <span>{t('quickMortalityBtn')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setGalleryFlockId(flock.id)}
                        className="min-h-[54px] px-2 py-2 text-[11px] font-medium text-slate-700 bg-slate-100/90 active:bg-slate-200/80 rounded-xl transition-colors flex flex-col items-center justify-center gap-1 leading-tight text-center"
                      >
                        <Camera className="w-4 h-4 shrink-0" />
                        <span>
                          {t('flockGalleryBtn')}
                          {(photosByFlock.get(flock.id)?.length ?? 0) > 0 && (
                            <span className="font-mono text-emerald-700 ml-0.5">
                              ({photosByFlock.get(flock.id)?.length})
                            </span>
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(flock)}
                        className="min-h-[54px] px-2 py-2 text-[11px] font-medium text-slate-700 bg-slate-100/90 active:bg-slate-200/80 rounded-xl transition-colors flex flex-col items-center justify-center gap-1 leading-tight text-center"
                      >
                        <ArrowUpRight className="w-4 h-4 shrink-0" />
                        <span>{t('promoteStage')}</span>
                      </button>
                    </div>
                  </div>

                  {/* Desktop horizontal borderless tonal action strip */}
                  <div className="hidden sm:flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={totalAlive <= 0 || quickBusyFlockId === flock.id}
                      onClick={() => toggleQuickPanel(flock.id, 'mortality')}
                      className={`min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-40 ${
                        quickPanel?.flockId === flock.id && quickPanel.mode === 'mortality'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-slate-100/90 text-slate-700 hover:bg-red-50 hover:text-red-700'
                      }`}
                    >
                      <Skull className="w-3.5 h-3.5" />
                      {t('quickMortalityBtn')}
                    </button>
                    <button
                      type="button"
                      disabled={quickBusyFlockId === flock.id}
                      onClick={() => toggleQuickPanel(flock.id, 'expense')}
                      className={`min-h-[36px] px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-40 ${
                        quickPanel?.flockId === flock.id && quickPanel.mode === 'expense'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-slate-100/90 text-slate-700 hover:bg-amber-50 hover:text-amber-800'
                      }`}
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      {t('quickExpenseBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setGalleryFlockId(flock.id)}
                      className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100/90 hover:bg-slate-200/80 rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      {t('flockGalleryBtn')}
                      {(photosByFlock.get(flock.id)?.length ?? 0) > 0 && (
                        <span className="font-mono text-[11px] text-emerald-700">
                          ({photosByFlock.get(flock.id)?.length})
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(flock)}
                      className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100/90 hover:bg-slate-200/80 rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      {t('promoteStage')}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEggModalForFlock(flock.id)}
                      className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-emerald-900 bg-[#EAF0EC] hover:bg-emerald-100/80 rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Egg className="w-3.5 h-3.5 text-emerald-700" />
                      {t('quickLogEggs')}
                    </button>
                  </div>
                </div>

                {/* Inline Quick Mortality Strip (No Modal) */}
                {quickPanel?.flockId === flock.id && quickPanel.mode === 'mortality' && (
                  <div className="bg-red-50/85 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-red-900">
                        {t('quickMortalityPrompt')} ({lang === 'bn' ? 'বর্তমান' : 'Alive'}:{' '}
                        <span className="font-mono">{totalAlive}</span>)
                      </span>
                      <button
                        type="button"
                        onClick={() => setQuickPanel(null)}
                        aria-label={t('close')}
                        className="h-9 w-9 sm:h-auto sm:w-auto sm:p-1 inline-flex items-center justify-center text-red-700 hover:bg-red-100 rounded-lg"
                      >
                        <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {[1, 2, 5].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={totalAlive < preset || quickBusyFlockId === flock.id}
                          onClick={() => void submitQuickMortality(flock, preset)}
                          className="min-h-[42px] sm:min-h-[36px] px-3.5 sm:px-3 py-1.5 text-xs font-mono font-semibold bg-white hover:bg-red-100 text-red-800 border border-red-200 rounded-lg sm:rounded-md disabled:opacity-40"
                        >
                          +{preset}
                        </button>
                      ))}
                      <div className="flex items-center gap-1.5 ml-auto">
                        <input
                          type="number"
                          min={1}
                          max={totalAlive}
                          value={quickMortInput}
                          onChange={(e) => setQuickMortInput(e.target.value)}
                          className="w-16 h-11 sm:h-9 px-2 bg-white border border-red-200 rounded-lg sm:rounded-md text-base sm:text-xs font-mono tabular-nums text-center focus:outline-none focus:ring-2 focus:ring-red-500"
                        />
                        <button
                          type="button"
                          disabled={quickBusyFlockId === flock.id}
                          onClick={() => void submitQuickMortality(flock, Number(quickMortInput) || 0)}
                          className="min-h-[42px] sm:min-h-[36px] px-3.5 sm:px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg sm:rounded-md"
                        >
                          {quickBusyFlockId === flock.id ? t('saving') : t('save')}
                        </button>
                      </div>
                    </div>
                    {quickError && <p className="text-xs font-medium text-red-700">{quickError}</p>}
                  </div>
                )}

                {/* Inline Direct Expense Strip (No Modal) */}
                {quickPanel?.flockId === flock.id && quickPanel.mode === 'expense' && (
                  <form
                    onSubmit={(e) => void submitQuickExpense(e, flock.id)}
                    className="bg-amber-50/85 rounded-xl p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-amber-900">
                        {t('addExpenseBtn')} · {flock.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQuickPanel(null)}
                        aria-label={t('close')}
                        className="h-9 w-9 sm:h-auto sm:w-auto sm:p-1 inline-flex items-center justify-center text-amber-800 hover:bg-amber-100 rounded-lg"
                      >
                        <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={quickExpCategory}
                        onChange={(e) => setQuickExpCategory(e.target.value as ExpenseCategory)}
                        className="h-11 sm:h-9 px-2.5 bg-white border border-amber-200 rounded-lg sm:rounded-md text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                      >
                        <option value="feed">{t('catFeed')}</option>
                        <option value="medicine">{t('catMedicine')}</option>
                        <option value="electricity">{t('catElectricity')}</option>
                        <option value="bird_purchase">{t('catBirdPurchase')}</option>
                        <option value="other">{t('catOther')}</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        step="1"
                        required
                        placeholder={t('amountTaka')}
                        value={quickExpAmount}
                        onChange={(e) => setQuickExpAmount(e.target.value)}
                        className="h-11 sm:h-9 px-2.5 bg-white border border-amber-200 rounded-lg sm:rounded-md text-base sm:text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                      <input
                        type="text"
                        placeholder={t('quickExpenseNotePlaceholder')}
                        value={quickExpDesc}
                        onChange={(e) => setQuickExpDesc(e.target.value)}
                        className="h-11 sm:h-9 px-2.5 bg-white border border-amber-200 rounded-lg sm:rounded-md text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-medium text-red-700">{quickError}</div>
                      <button
                        type="submit"
                        disabled={quickBusyFlockId === flock.id}
                        className="min-h-[42px] sm:min-h-[34px] px-4 sm:px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg sm:rounded-md"
                      >
                        {quickBusyFlockId === flock.id ? t('saving') : t('save')}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Daily Egg Logs Ledger */}
      <div className="bg-white border border-slate-200/85 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">{t('dailyEggLogsTitle')}</h2>
          <button
            type="button"
            onClick={() => openEggModalForFlock()}
            className="min-h-[36px] px-2.5 -mr-2 text-xs font-medium text-emerald-700 hover:bg-[#EAF0EC]/70 rounded-lg inline-flex items-center gap-1 whitespace-nowrap transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('logDailyEggsBtn')}
          </button>
        </div>

        {data.eggLogs.length === 0 ? (
          <div className="p-6 text-sm text-slate-500 text-center">{t('noDataYet')}</div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">{t('date')}</th>
                    <th className="py-3 px-4">{t('flockName')}</th>
                    <th className="py-3 px-4 text-right">{t('totalEggsCollected')}</th>
                    <th className="py-3 px-4 text-right">{t('fertileEggsCount')}</th>
                    <th className="py-3 px-4 text-right">{t('crackedEggsCount')}</th>
                    <th className="py-3 px-4">{t('notes')}</th>
                    <th className="py-3 px-4 text-right">{t('actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.eggLogs.map((log) => {
                    const flock = data.flocks.find((f) => f.id === log.flockId);
                    return (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                          {formatDateShort(log.logDate)}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900">
                          {flock ? flock.name : `#${log.flockId}`}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {log.totalEggs}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                          {log.fertileEggs}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                          {log.crackedEggs}
                        </td>
                        <td className="py-3 px-4 text-slate-500 text-xs">{log.notes || '—'}</td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteEggLogId(log.id)}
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

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-100">
              {data.eggLogs.map((log) => {
                const flock = data.flocks.find((f) => f.id === log.flockId);
                return (
                  <div key={log.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {flock ? flock.name : `#${log.flockId}`}
                      </div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                        {formatDateShort(log.logDate)} · {t('totalEggsCollected')}: {log.totalEggs} ·{' '}
                        <span className="text-emerald-700">
                          {t('fertileEggsCount')}: {log.fertileEggs}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteEggLogId(log.id)}
                      aria-label={t('delete')}
                      className="h-11 w-11 inline-flex items-center justify-center text-slate-400 hover:text-red-600 rounded-xl shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Add Flock Modal */}
      <Modal
        open={openAddFlockModal}
        onClose={() => onOpenAddFlockChange(false)}
        title={t('addFlockBtn')}
      >
        <form onSubmit={handleCreateFlock} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('flockName')}
            </label>
            <input
              type="text"
              required
              placeholder={t('flockNamePlaceholder')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('speciesType')}
              </label>
              <select
                value={species}
                onChange={(e) => setSpecies(e.target.value as BirdSpecies)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="chicken">{t('speciesChicken')}</option>
                <option value="duck">{t('speciesDuck')}</option>
                <option value="sonali">{t('speciesSonali')}</option>
                <option value="other">{t('speciesOther')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('breedLabel')}
              </label>
              <input
                type="text"
                placeholder={lang === 'bn' ? 'যেমন: খাকি ক্যাম্পবেল' : 'e.g. Khaki Campbell'}
                value={breedLabel}
                onChange={(e) => setBreedLabel(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('stageLabel')}
              </label>
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value as FlockStage)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="brooder">{t('stageBrooder')}</option>
                <option value="grower">{t('stageGrower')}</option>
                <option value="mother_flock">{t('stageMotherFlock')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('acquisitionType')}
              </label>
              <select
                value={acquisitionType}
                onChange={(e) => setAcquisitionType(e.target.value as AcquisitionType)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="purchased">{t('acquiredPurchased')}</option>
                <option value="hatched">{t('acquiredHatched')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
            <div className="flex items-center justify-between gap-3 sm:block">
              <label className="block text-xs font-medium text-slate-700 sm:mb-1 leading-snug">
                {lang === 'bn' ? 'মুরগির / পাখির সংখ্যা' : 'Bird Count'}
              </label>
              <input
                type="number"
                min={1}
                required
                value={birdCount}
                onChange={(e) => setBirdCount(e.target.value)}
                className="w-28 sm:w-full h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
              />
            </div>
            <div className="flex items-center justify-between gap-3 sm:block">
              <label className="block text-xs font-medium text-slate-700 sm:mb-1 leading-snug">
                {t('ageDaysInputLabel')}
              </label>
              <input
                type="number"
                min={0}
                placeholder="0"
                value={ageDays}
                onChange={(e) => handleAgeDaysChange(e.target.value)}
                className="w-28 sm:w-full h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t('date')}</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => handleStartDateChange(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-500 -mt-2">{t('ageDaysHelper')}</p>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('vaccineNotes')}
            </label>
            <input
              type="text"
              value={vaccineNotes}
              onChange={(e) => setVaccineNotes(e.target.value)}
              className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {flockError && <p className="text-xs font-medium text-red-600">{flockError}</p>}

          <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2 pt-2">
            <button
              type="button"
              onClick={() => onOpenAddFlockChange(false)}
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

      {/* Log Daily Eggs Modal */}
      <Modal
        open={openLogEggsModal}
        onClose={() => onOpenLogEggsChange(false)}
        title={t('logDailyEggsBtn')}
      >
        <form onSubmit={handleLogEggsSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('selectFlock')}
              </label>
              <select
                value={eggFlockId}
                onChange={(e) => setEggFlockId(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {activeFlocks.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t('date')}</label>
              <input
                type="date"
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
            <div className="flex items-center justify-between gap-3 sm:block">
              <label className="block text-xs font-medium text-slate-700 sm:mb-1 leading-snug">
                {t('totalEggsCollected')}
              </label>
              <input
                type="number"
                min={1}
                required
                value={totalEggs}
                onChange={(e) => {
                  setTotalEggs(e.target.value);
                  const tot = Number(e.target.value) || 0;
                  const cr = Number(crackedEggs) || 0;
                  setFertileEggs(String(Math.max(0, tot - cr)));
                }}
                className="w-28 sm:w-full h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
              />
            </div>
            <div className="flex items-center justify-between gap-3 sm:block">
              <label className="block text-xs font-medium text-slate-700 sm:mb-1 leading-snug">
                {t('fertileEggsCount')}
              </label>
              <input
                type="number"
                min={0}
                value={fertileEggs}
                onChange={(e) => setFertileEggs(e.target.value)}
                className="w-28 sm:w-full h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
              />
            </div>
            <div className="flex items-center justify-between gap-3 sm:block">
              <label className="block text-xs font-medium text-slate-700 sm:mb-1 leading-snug">
                {t('crackedEggsCount')}
              </label>
              <input
                type="number"
                min={0}
                value={crackedEggs}
                onChange={(e) => {
                  const cr = Math.max(0, Number(e.target.value) || 0);
                  setCrackedEggs(e.target.value);
                  const tot = Number(totalEggs) || 0;
                  if (tot > 0) {
                    setFertileEggs(String(Math.max(0, tot - cr)));
                  }
                }}
                className="w-28 sm:w-full h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t('notes')}</label>
            <input
              type="text"
              value={eggNotes}
              onChange={(e) => setEggNotes(e.target.value)}
              className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {eggError && <p className="text-xs font-medium text-red-600">{eggError}</p>}

          <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2 pt-2">
            <button
              type="button"
              onClick={() => onOpenLogEggsChange(false)}
              className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl sm:rounded-lg"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting || activeFlocks.length === 0}
              className="min-h-[46px] sm:min-h-[42px] px-5 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-xl sm:rounded-lg"
            >
              {submitting ? t('saving') : t('save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Update Stage / Mortality Modal */}
      <Modal
        open={Boolean(editingFlock)}
        onClose={() => setEditingFlock(null)}
        title={editingFlock ? `${editingFlock.name} — ${t('promoteStage')}` : t('promoteStage')}
      >
        {editingFlock && (
          <form onSubmit={handleUpdateFlockSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('flockName')}
              </label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('stageLabel')}
                </label>
                <select
                  value={editStage}
                  onChange={(e) => setEditStage(e.target.value as FlockStage)}
                  className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="brooder">{t('stageBrooder')}</option>
                  <option value="grower">{t('stageGrower')}</option>
                  <option value="mother_flock">{t('stageMotherFlock')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {lang === 'bn' ? 'অবস্থা' : 'Status'}
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as 'active' | 'sold_out')}
                  className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="active">{lang === 'bn' ? 'চলমান (Active)' : 'Active'}</option>
                  <option value="sold_out">{lang === 'bn' ? 'বিক্রি শেষ / বন্ধ' : 'Sold Out / Closed'}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
              <div className="flex items-center justify-between gap-3 sm:block">
                <label className="block text-xs font-medium text-slate-700 sm:mb-1 leading-snug">
                  {lang === 'bn' ? 'বর্তমান সংখ্যা' : 'Current Count'}
                </label>
                <input
                  type="number"
                  min={0}
                  value={editBirdCount}
                  onChange={(e) => setEditBirdCount(e.target.value)}
                  className="w-28 sm:w-full h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
                />
              </div>
              <div className="flex items-center justify-between gap-3 sm:block">
                <label className="block text-xs font-medium text-slate-700 sm:mb-1 leading-snug">
                  {t('ageDaysInputLabel')}
                </label>
                <input
                  type="number"
                  min={0}
                  value={editAgeDays}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditAgeDays(val);
                    if (val.trim() !== '') {
                      const days = Math.max(0, Math.floor(Number(val) || 0));
                      setEditStartDate(addDaysISO(todayISO(), -days));
                    }
                  }}
                  className="w-28 sm:w-full h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
                />
              </div>
              <div className="flex items-center justify-between gap-3 sm:block">
                <label className="block text-xs font-medium text-slate-700 sm:mb-1 leading-snug">
                  {lang === 'bn' ? 'নতুন মৃত্যু বাদ দিন' : 'Deduct Mortality'}
                </label>
                <input
                  type="number"
                  min={0}
                  max={Number(editBirdCount) || 0}
                  value={mortCount}
                  onChange={(e) => setMortCount(e.target.value)}
                  className="w-28 sm:w-full h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('vaccineNotes')}
              </label>
              <input
                type="text"
                value={editVaccine}
                onChange={(e) => setEditVaccine(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingFlock(null)}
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
        )}
      </Modal>

      {/* Confirm Delete Flock or Egg Log Modal */}
      <Modal
        open={Boolean(confirmDeleteFlock) || confirmDeleteEggLogId !== null}
        onClose={() => {
          setConfirmDeleteFlock(null);
          setConfirmDeleteEggLogId(null);
        }}
        title={t('delete')}
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700">
            {confirmDeleteFlock
              ? lang === 'bn'
                ? `আপনি কি নিশ্চিত যে "${confirmDeleteFlock.name}" ফ্লকটি মুছে ফেলতে চান?`
                : `Are you sure you want to delete flock "${confirmDeleteFlock.name}"?`
              : lang === 'bn'
              ? 'আপনি কি এই ডিমের রেকর্ডটি মুছে ফেলতে চান?'
              : 'Are you sure you want to delete this egg log?'}
          </p>
          <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirmDeleteFlock(null);
                setConfirmDeleteEggLogId(null);
              }}
              className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl sm:rounded-lg"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={async () => {
                if (confirmDeleteFlock) {
                  const id = confirmDeleteFlock.id;
                  setConfirmDeleteFlock(null);
                  await onDeleteFlock(id);
                } else if (confirmDeleteEggLogId !== null) {
                  const id = confirmDeleteEggLogId;
                  setConfirmDeleteEggLogId(null);
                  await onDeleteEggLog(id);
                }
              }}
              className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-xl sm:rounded-lg"
            >
              {t('delete')}
            </button>
          </div>
        </div>
      </Modal>

      {/* Flock Photo Gallery Modal */}
      <FlockGalleryModal
        flock={galleryFlock}
        photos={data.flockPhotos ?? []}
        lang={lang}
        t={t}
        onClose={() => setGalleryFlockId(null)}
        onAddPhoto={onCreateFlockPhoto}
        onDeletePhoto={onDeleteFlockPhoto}
      />
    </div>
  );
}
