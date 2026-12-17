import React, { useMemo, useState } from 'react';
import { BookmarkCheck, Plus, Receipt, RotateCcw, Scale, Trash2 } from 'lucide-react';
import type { Lang, TranslationKey } from '../i18n/translations.ts';
import { formatTaka, todayISO } from '../lib/farmCalculations.ts';
import type { FarmStateSnapshot, FeedRecipe, FeedRecipeItem } from '../types/farm.ts';
import { HairlineEmptyStateSketch } from './HairlineArtwork.tsx';

interface FeedMixViewProps {
  data: FarmStateSnapshot;
  lang: Lang;
  t: (k: TranslationKey) => string;
  onSaveRecipe: (payload: Record<string, unknown>) => Promise<void>;
  onDeleteRecipe: (id: number) => Promise<void>;
  onCreateExpense: (payload: Record<string, unknown>) => Promise<void>;
}

interface IngredientRow {
  rowId: string;
  name: string;
  qtyInput: string;
  unit: 'kg' | 'g';
  priceInput: string;
  priceMode: 'per_kg' | 'total';
}

const COMMON_INGREDIENTS: { bn: string; en: string; defaultKg: string; defaultPricePerKg: string }[] = [
  { bn: 'ভুট্টা ভাঙা (Maize)', en: 'Crushed Maize', defaultKg: '50', defaultPricePerKg: '42' },
  { bn: 'সয়াবিন মিল (Soybean)', en: 'Soybean Meal', defaultKg: '22', defaultPricePerKg: '74' },
  { bn: 'চালের কুঁড়া (Rice Polish)', en: 'Rice Polish', defaultKg: '15', defaultPricePerKg: '34' },
  { bn: 'গমের ভুসি (Wheat Bran)', en: 'Wheat Bran', defaultKg: '8', defaultPricePerKg: '38' },
  { bn: 'প্রোটিন কনসেনট্রেট', en: 'Protein Concentrate', defaultKg: '3', defaultPricePerKg: '115' },
  { bn: 'ঝিনুক গুঁড়া (Limestone)', en: 'Oyster Shell / Limestone', defaultKg: '1.5', defaultPricePerKg: '18' },
  { bn: 'DCP (ডাই-ক্যালসিয়াম)', en: 'DCP', defaultKg: '0.5', defaultPricePerKg: '130' },
  { bn: 'ভিটামিন ও মিনারেল প্রিমিক্স', en: 'Vitamin & Mineral Premix', defaultKg: '0.25', defaultPricePerKg: '420' },
  { bn: 'খাওয়ার লবণ (Salt)', en: 'Salt', defaultKg: '0.25', defaultPricePerKg: '35' },
];

function makeRowId(): string {
  return `ing_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function defaultStarterRows(lang: Lang): IngredientRow[] {
  return [
    {
      rowId: makeRowId(),
      name: lang === 'bn' ? 'ভুট্টা ভাঙা' : 'Crushed Maize',
      qtyInput: '50',
      unit: 'kg',
      priceInput: '42',
      priceMode: 'per_kg',
    },
    {
      rowId: makeRowId(),
      name: lang === 'bn' ? 'সয়াবিন মিল' : 'Soybean Meal',
      qtyInput: '22',
      unit: 'kg',
      priceInput: '74',
      priceMode: 'per_kg',
    },
    {
      rowId: makeRowId(),
      name: lang === 'bn' ? 'চালের কুঁড়া' : 'Rice Polish',
      qtyInput: '18',
      unit: 'kg',
      priceInput: '34',
      priceMode: 'per_kg',
    },
  ];
}

export function FeedMixView({
  data,
  lang,
  t,
  onSaveRecipe,
  onDeleteRecipe,
  onCreateExpense,
}: FeedMixViewProps) {
  const [recipeName, setRecipeName] = useState('');
  const [recipeNotes, setRecipeNotes] = useState('');
  const [rows, setRows] = useState<IngredientRow[]>(() => defaultStarterRows(lang));
  const [targetScaleKg, setTargetScaleKg] = useState('100');
  const [expenseFlockId, setExpenseFlockId] = useState('');
  const [formError, setFormError] = useState('');
  const [savingRecipe, setSavingRecipe] = useState(false);
  const [postingExpense, setPostingExpense] = useState(false);

  const activeFlocks = useMemo(
    () => data.flocks.filter((f) => f.status === 'active'),
    [data.flocks]
  );

  const computedRows = useMemo(() => {
    const base = rows.map((row) => {
      const rawQty = Math.max(0, Number(row.qtyInput) || 0);
      const quantityKg = row.unit === 'g' ? rawQty / 1000 : rawQty;
      const rawPrice = Math.max(0, Number(row.priceInput) || 0);
      const rowCost = row.priceMode === 'total' ? rawPrice : quantityKg * rawPrice;
      const unitPricePerKg =
        row.priceMode === 'total'
          ? quantityKg > 0
            ? rawPrice / quantityKg
            : 0
          : rawPrice;
      return {
        ...row,
        quantityKg,
        unitPricePerKg,
        rowCost,
      };
    });

    const totalWeightKg = base.reduce((sum, r) => sum + r.quantityKg, 0);
    const totalCost = base.reduce((sum, r) => sum + r.rowCost, 0);

    return {
      items: base.map((r) => ({
        ...r,
        sharePct: totalWeightKg > 0 ? (r.quantityKg / totalWeightKg) * 100 : 0,
      })),
      totalWeightKg,
      totalCost,
      costPerKg: totalWeightKg > 0 ? totalCost / totalWeightKg : 0,
      costPer50Kg: totalWeightKg > 0 ? (totalCost / totalWeightKg) * 50 : 0,
    };
  }, [rows]);

  function addBlankRow() {
    setRows((cur) => [
      ...cur,
      {
        rowId: makeRowId(),
        name: '',
        qtyInput: '1',
        unit: 'kg',
        priceInput: '0',
        priceMode: 'per_kg',
      },
    ]);
  }

  function addPresetRow(preset: (typeof COMMON_INGREDIENTS)[number]) {
    setRows((cur) => [
      ...cur,
      {
        rowId: makeRowId(),
        name: lang === 'bn' ? preset.bn : preset.en,
        qtyInput: preset.defaultKg,
        unit: 'kg',
        priceInput: preset.defaultPricePerKg,
        priceMode: 'per_kg',
      },
    ]);
  }

  function updateRow(rowId: string, patch: Partial<IngredientRow>) {
    setRows((cur) => cur.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  }

  function removeRow(rowId: string) {
    setRows((cur) => (cur.length <= 1 ? cur : cur.filter((r) => r.rowId !== rowId)));
  }

  function handleScaleToTarget() {
    const target = Number(targetScaleKg);
    if (!Number.isFinite(target) || target <= 0 || computedRows.totalWeightKg <= 0) {
      setFormError(
        lang === 'bn'
          ? 'স্কেল করার জন্য সঠিক ওজন (কেজি) এবং কমপক্ষে ১টি উপাদান দিন'
          : 'Enter a valid target weight (kg) and at least one ingredient'
      );
      return;
    }
    setFormError('');
    const ratio = target / computedRows.totalWeightKg;
    setRows((cur) =>
      cur.map((r) => {
        const currentQty = Math.max(0, Number(r.qtyInput) || 0);
        const scaledQty = currentQty * ratio;
        const nextQtyStr =
          r.unit === 'g'
            ? String(Math.round(scaledQty))
            : String(Math.round(scaledQty * 100) / 100);
        const nextPriceStr =
          r.priceMode === 'total'
            ? String(Math.round((Number(r.priceInput) || 0) * ratio * 100) / 100)
            : r.priceInput;
        return {
          ...r,
          qtyInput: nextQtyStr,
          priceInput: nextPriceStr,
        };
      })
    );
  }

  function loadSavedRecipe(recipe: FeedRecipe) {
    setRecipeName(recipe.name);
    setRecipeNotes(recipe.notes);
    setRows(
      recipe.items.map((item) => {
        const useGrams = item.quantityKg < 1;
        return {
          rowId: makeRowId(),
          name: item.name,
          qtyInput: useGrams
            ? String(Math.round(item.quantityKg * 1000))
            : String(Math.round(item.quantityKg * 1000) / 1000),
          unit: useGrams ? 'g' : 'kg',
          priceInput: String(Math.round(item.unitPricePerKg * 100) / 100),
          priceMode: 'per_kg',
        };
      })
    );
    setFormError('');
  }

  async function handleSaveRecipe() {
    setFormError('');
    const cleanName = recipeName.trim();
    if (!cleanName) {
      setFormError(
        lang === 'bn' ? 'ফর্মুলা সংরক্ষণ করতে মিক্সের নাম লিখুন' : 'Enter a mix name to save'
      );
      return;
    }
    const validItems: FeedRecipeItem[] = computedRows.items
      .filter((i) => i.name.trim().length > 0 && i.quantityKg > 0)
      .map((i) => ({
        name: i.name.trim(),
        quantityKg: Math.round(i.quantityKg * 1000) / 1000,
        unitPricePerKg: Math.round(i.unitPricePerKg * 100) / 100,
      }));

    if (validItems.length === 0) {
      setFormError(
        lang === 'bn'
          ? 'কমপক্ষে একটি উপাদানের নাম এবং সঠিক পরিমাণ লিখুন'
          : 'Add at least one named ingredient with a positive quantity'
      );
      return;
    }

    setSavingRecipe(true);
    try {
      await onSaveRecipe({
        name: cleanName,
        notes: recipeNotes.trim(),
        items: validItems,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save formula');
    } finally {
      setSavingRecipe(false);
    }
  }

  async function handleRecordAsExpense() {
    setFormError('');
    const totalCostRounded = Math.round(computedRows.totalCost * 100) / 100;
    if (totalCostRounded <= 0) {
      setFormError(
        lang === 'bn'
          ? 'খরচে যোগ করতে খাবারের মোট দাম ০-এর বেশি হতে হবে'
          : 'Total feed cost must be greater than 0 to record as an expense'
      );
      return;
    }
    const kgLabel = `${Math.round(computedRows.totalWeightKg * 100) / 100} kg`;
    const perKgLabel = `${Math.round(computedRows.costPerKg * 10) / 10}/kg`;
    const label = recipeName.trim() || (lang === 'bn' ? 'নিজস্ব ফিড মিক্স' : 'Custom Feed Mix');
    const description = `${label} (${kgLabel} @ ৳${perKgLabel})`;

    setPostingExpense(true);
    try {
      await onCreateExpense({
        category: 'feed',
        amount: totalCostRounded,
        expenseDate: todayISO(),
        flockId: expenseFlockId ? Number(expenseFlockId) : null,
        description,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to record feed expense');
    } finally {
      setPostingExpense(false);
    }
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
            {t('feedMixHeading')}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">{t('feedMixSubtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setRecipeName('');
            setRecipeNotes('');
            setRows([
              {
                rowId: makeRowId(),
                name: '',
                qtyInput: '1',
                unit: 'kg',
                priceInput: '',
                priceMode: 'per_kg',
              },
            ]);
            setFormError('');
          }}
          className="min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200/85 rounded-xl inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {lang === 'bn' ? 'নতুন খালি হিসাব' : 'Clear Form'}
        </button>
      </div>

      {/* Astryx Hairline-Divided 4-Column Live Cost & Quantity Matrix */}
      <div className="bg-white border border-slate-200/85 rounded-2xl overflow-hidden grid grid-cols-2 lg:grid-cols-4">
        <div className="p-3.5 sm:p-5 border-b border-r lg:border-b-0 border-slate-100">
          <div className="text-xs font-medium text-slate-500 leading-snug">{t('feedMixTotalWeight')}</div>
          <div className="mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-bold text-slate-900">
            {computedRows.totalWeightKg.toFixed(2)}{' '}
            <span className="text-xs font-medium text-slate-500">kg</span>
          </div>
          <div className="mt-0.5 sm:mt-1 text-[11px] font-mono text-slate-500">
            {Math.round(computedRows.totalWeightKg * 1000).toLocaleString('en-IN')} g
          </div>
        </div>

        <div className="p-3.5 sm:p-5 border-b lg:border-b-0 lg:border-r border-slate-100">
          <div className="text-xs font-medium text-slate-500 leading-snug">{t('feedMixTotalCost')}</div>
          <div className="mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-bold text-emerald-700">
            {formatTaka(computedRows.totalCost)}
          </div>
          <div className="mt-0.5 sm:mt-1 text-[11px] text-slate-500">
            {computedRows.items.filter((i) => i.quantityKg > 0).length}{' '}
            {lang === 'bn' ? 'টি উপাদান' : 'ingredients'}
          </div>
        </div>

        <div className="p-3.5 sm:p-5 border-r border-slate-100 bg-[#EAF0EC]/70">
          <div className="text-xs font-semibold text-emerald-950 leading-snug">{t('feedMixCostPerKg')}</div>
          <div className="mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-bold text-emerald-800">
            ৳{computedRows.costPerKg.toFixed(2)}
          </div>
          <div className="mt-0.5 sm:mt-1 text-[11px] text-emerald-900/75">
            {lang === 'bn' ? 'প্রতি কেজি খাবারের দাম' : 'Per 1 kg mixed feed'}
          </div>
        </div>

        <div className="p-3.5 sm:p-5">
          <div className="text-xs font-medium text-slate-500 leading-snug">{t('feedMixCostPerBag')}</div>
          <div className="mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-bold text-slate-900">
            {formatTaka(computedRows.costPer50Kg)}
          </div>
          <div className="mt-0.5 sm:mt-1 text-[11px] text-slate-500">
            {lang === 'bn' ? '৫০ কেজি বস্তা হিসাবে' : 'Equivalent 50 kg bag'}
          </div>
        </div>
      </div>

      {/* Main Calculator Panel */}
      <div className="bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-6 space-y-5">
        {/* Name + Scale Bar */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('feedMixRecipeName')}
            </label>
            <input
              type="text"
              value={recipeName}
              onChange={(e) => setRecipeName(e.target.value)}
              placeholder={t('feedMixRecipePlaceholder')}
              className="w-full h-11 sm:h-10 px-3 bg-white border border-slate-300 rounded-xl text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t('notes')}</label>
            <input
              type="text"
              value={recipeNotes}
              onChange={(e) => setRecipeNotes(e.target.value)}
              placeholder={lang === 'bn' ? 'যেমন: ডিম পাড়া মুরগির জন্য' : 'e.g. For laying hens'}
              className="w-full h-11 sm:h-10 px-3 bg-white border border-slate-300 rounded-xl text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('feedMixScaleBtn')} (kg)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                step="any"
                value={targetScaleKg}
                onChange={(e) => setTargetScaleKg(e.target.value)}
                className="w-full h-11 sm:h-10 px-3 bg-white border border-slate-300 rounded-xl text-base sm:text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="button"
                onClick={handleScaleToTarget}
                className="min-h-[44px] sm:min-h-[40px] px-3.5 text-xs font-semibold text-emerald-950 bg-[#EAF0EC] hover:bg-emerald-100 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Scale className="w-3.5 h-3.5 text-emerald-700" />
                {lang === 'bn' ? 'স্কেল' : 'Scale'}
              </button>
            </div>
          </div>
        </div>

        {/* Quick Preset Chips (Horizontal swipe strip on phone) */}
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            {lang === 'bn' ? 'দ্রুত সাধারণ উপাদান যোগ করুন:' : 'Quick-add common ingredients:'}
          </div>
          <div className="flex overflow-x-auto no-scrollbar gap-2 -mx-4 px-4 pb-1 sm:mx-0 sm:px-0 sm:pb-0 sm:flex-wrap sm:gap-1.5">
            {COMMON_INGREDIENTS.map((preset) => (
              <button
                key={preset.en}
                type="button"
                onClick={() => addPresetRow(preset)}
                className="min-h-[38px] sm:min-h-[32px] px-3 sm:px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-[#EAF0EC] hover:text-emerald-950 rounded-xl transition-colors whitespace-nowrap shrink-0"
              >
                + {lang === 'bn' ? preset.bn : preset.en}
              </button>
            ))}
          </div>
        </div>

        {/* Compact Live Mobile Cost Summary Bar */}
        <div className="md:hidden grid grid-cols-3 divide-x divide-emerald-900/10 bg-[#EAF0EC] rounded-xl px-3 py-2.5 text-center font-mono tabular-nums">
          <div className="pr-1">
            <div className="text-[10px] font-sans text-emerald-950/75">{t('feedMixTotalWeight')}</div>
            <div className="text-xs font-bold text-slate-900">{computedRows.totalWeightKg.toFixed(1)} kg</div>
          </div>
          <div className="px-1">
            <div className="text-[10px] font-sans text-emerald-950/75">{t('feedMixCostPerKg')}</div>
            <div className="text-xs font-bold text-emerald-800">৳{computedRows.costPerKg.toFixed(1)}</div>
          </div>
          <div className="pl-1">
            <div className="text-[10px] font-sans text-emerald-950/75">{t('feedMixTotalCost')}</div>
            <div className="text-xs font-bold text-slate-900">{formatTaka(computedRows.totalCost)}</div>
          </div>
        </div>

        {/* Ingredient Rows */}
        <div className="space-y-2.5">
          <div className="hidden md:grid md:grid-cols-12 gap-2 px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <div className="col-span-4">{lang === 'bn' ? 'উপাদানের নাম' : 'Ingredient Name'}</div>
            <div className="col-span-3">{lang === 'bn' ? 'পরিমাণ' : 'Quantity'}</div>
            <div className="col-span-3">{lang === 'bn' ? 'দাম (৳)' : 'Price (৳)'}</div>
            <div className="col-span-2 text-right">{lang === 'bn' ? 'অংশ ও খরচ' : 'Share / Cost'}</div>
          </div>

          {computedRows.items.map((row) => (
            <div
              key={row.rowId}
              className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center p-3 md:p-2 bg-slate-50/90 rounded-xl"
            >
              <div className="md:col-span-4">
                <input
                  type="text"
                  value={row.name}
                  onChange={(e) => updateRow(row.rowId, { name: e.target.value })}
                  placeholder={lang === 'bn' ? 'খাবারের নাম লিখুন...' : 'Ingredient name...'}
                  className="w-full h-11 md:h-9 px-2.5 bg-white border border-slate-200 rounded-xl md:rounded-lg text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="grid grid-cols-2 md:contents gap-2">
                <div className="md:col-span-3 flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={row.qtyInput}
                    onChange={(e) => updateRow(row.rowId, { qtyInput: e.target.value })}
                    placeholder="0"
                    className="w-full min-w-0 h-11 md:h-9 px-2.5 bg-white border border-slate-200 rounded-xl md:rounded-lg text-base md:text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <select
                    value={row.unit}
                    onChange={(e) =>
                      updateRow(row.rowId, { unit: e.target.value === 'g' ? 'g' : 'kg' })
                    }
                    className="h-11 md:h-9 px-2 bg-white border border-slate-200 rounded-xl md:rounded-lg text-sm md:text-xs font-medium shrink-0"
                  >
                    <option value="kg">kg</option>
                    <option value="g">g</option>
                  </select>
                </div>

                <div className="md:col-span-3 flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={row.priceInput}
                    onChange={(e) => updateRow(row.rowId, { priceInput: e.target.value })}
                    placeholder="0"
                    className="w-full min-w-0 h-11 md:h-9 px-2.5 bg-white border border-slate-200 rounded-xl md:rounded-lg text-base md:text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <select
                    value={row.priceMode}
                    onChange={(e) =>
                      updateRow(row.rowId, {
                        priceMode: e.target.value === 'total' ? 'total' : 'per_kg',
                      })
                    }
                    className="h-11 md:h-9 px-1.5 md:px-2 bg-white border border-slate-200 rounded-xl md:rounded-lg text-xs font-medium shrink-0"
                  >
                    <option value="per_kg">{lang === 'bn' ? '৳/কেজি' : '৳/kg'}</option>
                    <option value="total">{lang === 'bn' ? 'মোট ৳' : 'Total ৳'}</option>
                  </select>
                </div>
              </div>

              <div className="md:col-span-2 flex items-center justify-between md:justify-end gap-2 pt-0.5 md:pt-0">
                <div className="text-left md:text-right font-mono tabular-nums">
                  <div className="text-xs font-semibold text-slate-900">
                    {formatTaka(row.rowCost)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {row.sharePct.toFixed(1)}% · {row.quantityKg.toFixed(2)}kg
                  </div>
                </div>
                <button
                  type="button"
                  disabled={rows.length <= 1}
                  onClick={() => removeRow(row.rowId)}
                  aria-label={t('delete')}
                  className="h-10 w-10 md:h-8 md:w-8 inline-flex items-center justify-center rounded-xl md:rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-30 shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}

          <button
            type="button"
            onClick={addBlankRow}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-semibold text-emerald-950 bg-[#EAF0EC] hover:bg-emerald-100 rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4 text-emerald-700" />
            {t('feedMixAddIngredient')}
          </button>
        </div>

        {/* Visual Ingredient Ratio Summary */}
        {computedRows.totalWeightKg > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="text-xs font-semibold text-slate-700">
              {lang === 'bn' ? 'মিশ্রণ অনুপাত সারসংক্ষেপ:' : 'Ingredient Share Breakdown:'}
            </div>
            <div className="space-y-1.5">
              {computedRows.items
                .filter((r) => r.quantityKg > 0)
                .map((r) => (
                  <div key={r.rowId} className="space-y-0.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800">
                        {r.name.trim() || (lang === 'bn' ? 'নামহীন উপাদান' : 'Unnamed ingredient')}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {r.quantityKg.toFixed(2)} kg ({r.sharePct.toFixed(1)}%) ·{' '}
                        <span className="font-semibold text-slate-900">{formatTaka(r.rowCost)}</span>
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 rounded-full"
                        style={{ width: `${Math.min(100, r.sharePct)}%` }}
                      />
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        {formError && <p className="text-xs font-medium text-red-600">{formError}</p>}

        {/* Save Recipe & Post Expense Footer */}
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
            <select
              value={expenseFlockId}
              onChange={(e) => setExpenseFlockId(e.target.value)}
              className="h-11 sm:h-10 px-3 bg-white border border-slate-300 rounded-xl text-base sm:text-xs text-slate-700"
            >
              <option value="">{t('unassignedFlockWide')}</option>
              {activeFlocks.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={postingExpense}
              onClick={() => void handleRecordAsExpense()}
              className="min-h-[44px] sm:min-h-[40px] px-4 py-2 text-xs font-semibold text-amber-950 bg-amber-100/80 hover:bg-amber-100 rounded-xl inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
            >
              <Receipt className="w-4 h-4" />
              {postingExpense ? t('saving') : t('feedMixRecordExpenseBtn')}
            </button>
          </div>

          <button
            type="button"
            disabled={savingRecipe}
            onClick={() => void handleSaveRecipe()}
            className="min-h-[46px] sm:min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
          >
            <BookmarkCheck className="w-4 h-4" />
            {savingRecipe ? t('saving') : t('feedMixSaveRecipeBtn')}
          </button>
        </div>
      </div>

      {/* Saved Feed Recipes */}
      <div className="bg-white border border-slate-200/85 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100">
          <h2 className="text-base font-semibold tracking-tight text-slate-900">
            {t('feedMixSavedRecipes')}
          </h2>
        </div>
        {(data.feedRecipes ?? []).length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <HairlineEmptyStateSketch variant="feed" className="w-20 h-16" />
            <p className="text-sm text-slate-500">
              {lang === 'bn'
                ? 'এখনো কোনো খাবারের ফর্মুলা সংরক্ষণ করা হয়নি।'
                : 'No saved feed formulas yet.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.feedRecipes.map((recipe) => {
              const totalKg = recipe.items.reduce((s, i) => s + i.quantityKg, 0);
              const totalCost = recipe.items.reduce(
                (s, i) => s + i.quantityKg * i.unitPricePerKg,
                0
              );
              const perKg = totalKg > 0 ? totalCost / totalKg : 0;
              return (
                <div
                  key={recipe.id}
                  className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                >
                  <div className="space-y-1">
                    <div className="font-semibold text-slate-900">{recipe.name}</div>
                    <div className="text-xs text-slate-600 font-mono tabular-nums">
                      {totalKg.toFixed(2)} kg · {formatTaka(totalCost)} ·{' '}
                      <span className="font-semibold text-emerald-700">৳{perKg.toFixed(2)}/kg</span>
                    </div>
                    {recipe.notes && <div className="text-xs text-slate-500">{recipe.notes}</div>}
                    <div className="text-[11px] text-slate-500 leading-relaxed">
                      {recipe.items.map((i) => `${i.name} (${i.quantityKg}kg)`).join(' · ')}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => loadSavedRecipe(recipe)}
                      className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-[36px] px-3.5 sm:px-3 py-1.5 text-xs font-semibold text-emerald-950 bg-[#EAF0EC] hover:bg-emerald-100 rounded-xl transition-colors"
                    >
                      {lang === 'bn' ? 'লোড করুন' : 'Load'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteRecipe(recipe.id)}
                      aria-label={t('delete')}
                      className="h-11 w-11 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
