import React, { useMemo, useState } from 'react';
import { Banknote, Phone, Plus, Search, Trash2 } from 'lucide-react';
import type { Lang, TranslationKey } from '../i18n/translations.ts';
import { formatDateShort, formatTaka, todayISO } from '../lib/farmCalculations.ts';
import type { ChickSale, FarmStateSnapshot, SaleItemType } from '../types/farm.ts';
import { HairlineEmptyStateSketch } from './HairlineArtwork.tsx';
import { Modal } from './Modal.tsx';

interface SalesViewProps {
  data: FarmStateSnapshot;
  lang: Lang;
  t: (k: TranslationKey) => string;
  openCreateModal: boolean;
  onOpenCreateChange: (open: boolean) => void;
  onCreateSale: (payload: Record<string, unknown>) => Promise<void>;
  onCollectPayment: (saleId: number, payload: Record<string, unknown>) => Promise<void>;
  onDeleteSale: (id: number) => Promise<void>;
}

export function SalesView({
  data,
  lang,
  t,
  openCreateModal,
  onOpenCreateChange,
  onCreateSale,
  onCollectPayment,
  onDeleteSale,
}: SalesViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'due' | 'paid'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // New Sale State
  const [buyerName, setBuyerName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [itemType, setItemType] = useState<SaleItemType>('day_old_chick');
  const [flockId, setFlockId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [quantity, setQuantity] = useState('25');
  const [unitPrice, setUnitPrice] = useState('55');
  const [paidAmount, setPaidAmount] = useState('');
  const [saleDate, setSaleDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [saleError, setSaleError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Collect Payment Modal State
  const [collectingSale, setCollectingSale] = useState<ChickSale | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayISO());
  const [payNote, setPayNote] = useState('');
  const [confirmDeleteSale, setConfirmDeleteSale] = useState<ChickSale | null>(null);

  const totalSalesAmt = data.sales.reduce((s, x) => s + x.totalAmount, 0);
  const totalCollectedAmt = data.sales.reduce((s, x) => s + x.paidAmount, 0);
  const totalDueAmt = data.sales.reduce((s, x) => s + Math.max(0, x.totalAmount - x.paidAmount), 0);

  const filteredSales = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.sales.filter((sale) => {
      const due = Math.max(0, sale.totalAmount - sale.paidAmount);
      if (statusFilter === 'due' && due <= 0.01) return false;
      if (statusFilter === 'paid' && due > 0.01) return false;
      if (q) {
        const hay = `${sale.buyerName} ${sale.buyerPhone} ${sale.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.sales, statusFilter, searchQuery]);

  const computedTotal = Math.max(0, (Number(quantity) || 0) * (Number(unitPrice) || 0));
  const selectedFlock = useMemo(
    () => (flockId ? data.flocks.find((f) => f.id === Number(flockId)) : undefined),
    [data.flocks, flockId]
  );
  const selectedFlockAvailable = selectedFlock
    ? selectedFlock.femaleCount + selectedFlock.maleCount
    : 0;
  const qtyNum = Math.max(0, Math.trunc(Number(quantity) || 0));
  const autoDeductApplies = Boolean(selectedFlock && itemType !== 'table_egg');
  const exceedsFlockStock = autoDeductApplies && qtyNum > selectedFlockAvailable;

  function getItemLabel(type: SaleItemType) {
    if (type === 'duckling') return t('itemDuckling');
    if (type === 'grown_bird') return t('itemGrownBird');
    if (type === 'table_egg') return t('itemTableEgg');
    return t('itemDayOldChick');
  }

  function openCollectModal(sale: ChickSale) {
    const rem = Math.max(0, sale.totalAmount - sale.paidAmount);
    setCollectingSale(sale);
    setPayAmount(String(Math.round(rem)));
    setPayDate(todayISO());
    setPayNote('');
  }

  async function handleCreateSale(e: React.FormEvent) {
    e.preventDefault();
    setSaleError('');
    if (!buyerName.trim()) {
      setSaleError(lang === 'bn' ? 'ক্রেতার নাম লিখুন' : 'Buyer name is required');
      return;
    }
    const qty = Math.max(1, Number(quantity) || 0);
    if (exceedsFlockStock) {
      setSaleError(`${t('saleExceedsFlockStock')} (${selectedFlockAvailable})`);
      return;
    }
    const price = Math.max(0, Number(unitPrice) || 0);
    const total = Math.round(qty * price * 100) / 100;
    const paid = paidAmount.trim() === '' ? total : Math.max(0, Number(paidAmount) || 0);
    if (paid > total) {
      setSaleError(
        lang === 'bn'
          ? 'নগদ জমা মোট বিলের চেয়ে বেশি হতে পারবে না'
          : 'Paid amount cannot exceed total bill'
      );
      return;
    }

    setSubmitting(true);
    try {
      await onCreateSale({
        buyerName: buyerName.trim(),
        buyerPhone: buyerPhone.trim(),
        itemType,
        flockId: flockId ? Number(flockId) : null,
        batchId: batchId ? Number(batchId) : null,
        quantity: qty,
        unitPrice: price,
        paidAmount: paid,
        saleDate,
        notes: notes.trim(),
      });
      setBuyerName('');
      setBuyerPhone('');
      setFlockId('');
      setBatchId('');
      setPaidAmount('');
      setNotes('');
      onOpenCreateChange(false);
    } catch (err) {
      setSaleError(err instanceof Error ? err.message : 'Failed to save sale');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCollectSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!collectingSale) return;
    const amt = Math.max(0, Number(payAmount) || 0);
    if (amt <= 0) return;
    setSubmitting(true);
    try {
      await onCollectPayment(collectingSale.id, {
        amount: amt,
        paymentDate: payDate,
        note: payNote.trim(),
      });
      setCollectingSale(null);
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
            {t('salesHeading')}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">{t('salesSubtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => onOpenCreateChange(true)}
          className="min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          {t('newSaleBtn')}
        </button>
      </div>

      {/* Astryx Hairline-Divided 3-Column Financial Matrix */}
      <div className="bg-white border border-slate-200/85 rounded-2xl overflow-hidden grid grid-cols-2 sm:grid-cols-3">
        <div className="p-3.5 sm:p-5 border-b border-r sm:border-b-0 border-slate-100">
          <div className="text-xs font-medium text-slate-500 leading-snug">{t('totalRevenue')}</div>
          <div className="mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-semibold tracking-tight text-slate-900">
            {formatTaka(totalSalesAmt)}
          </div>
        </div>
        <div className="p-3.5 sm:p-5 border-b sm:border-b-0 sm:border-r border-slate-100">
          <div className="text-xs font-medium text-slate-500 leading-snug">{t('cashCollected')}</div>
          <div className="mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-semibold tracking-tight text-emerald-700">
            {formatTaka(totalCollectedAmt)}
          </div>
        </div>
        <div className="col-span-2 sm:col-span-1 p-3.5 sm:p-5">
          <div className="text-xs font-medium text-slate-500 leading-snug">{t('kpiBuyerDues')}</div>
          <div
            className={`mt-1 sm:mt-1.5 font-mono tabular-nums text-lg sm:text-2xl font-semibold tracking-tight ${
              totalDueAmt > 0 ? 'text-red-600' : 'text-slate-900'
            }`}
          >
            {formatTaka(totalDueAmt)}
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex sm:inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-full sm:w-auto overflow-x-auto no-scrollbar">
          {(
            [
              ['all', t('filterAllSales')],
              ['due', t('filterDueOnly')],
              ['paid', t('filterPaidOnly')],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`min-h-[40px] sm:min-h-[34px] flex-1 sm:flex-initial px-3 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 inline-flex items-center justify-center ${
                statusFilter === key
                  ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder={t('searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-11 sm:h-10 pl-9 pr-3 bg-white border border-slate-200/85 rounded-xl text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
      </div>

      {/* Sales & Buyer Due Ledger */}
      <div className="bg-white border border-slate-200/85 rounded-2xl overflow-hidden">
        {filteredSales.length === 0 ? (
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
                    <th className="py-3 px-4">{t('date')}</th>
                    <th className="py-3 px-4">{t('buyerName')}</th>
                    <th className="py-3 px-4">{t('saleItemType')}</th>
                    <th className="py-3 px-4 text-right">{t('quantity')}</th>
                    <th className="py-3 px-4 text-right">{t('totalBill')}</th>
                    <th className="py-3 px-4 text-right">{t('paidNow')}</th>
                    <th className="py-3 px-4 text-right">{t('dueAmount')}</th>
                    <th className="py-3 px-4 text-right">{t('actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSales.map((sale) => {
                    const due = Math.max(0, sale.totalAmount - sale.paidAmount);
                    const linkedFlock = sale.flockId
                      ? data.flocks.find((f) => f.id === sale.flockId)
                      : undefined;
                    return (
                      <tr key={sale.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                          {formatDateShort(sale.saleDate)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{sale.buyerName}</div>
                          {sale.buyerPhone && (
                            <div className="text-xs text-slate-500 font-mono">{sale.buyerPhone}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          <div>{getItemLabel(sale.itemType)}</div>
                          {linkedFlock && (
                            <div className="text-xs text-emerald-700 font-medium">{linkedFlock.name}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                          {sale.quantity}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                          {formatTaka(sale.totalAmount)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                          {formatTaka(sale.paidAmount)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                          {due > 0.01 ? (
                            <span className="text-red-600">{formatTaka(due)}</span>
                          ) : (
                            <span className="text-emerald-700">{t('paidBadge')}</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {due > 0.01 && (
                              <button
                                type="button"
                                onClick={() => openCollectModal(sale)}
                                className="px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md whitespace-nowrap"
                              >
                                {t('collectPayment')}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSale(sale)}
                              aria-label={t('delete')}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredSales.map((sale) => {
                const due = Math.max(0, sale.totalAmount - sale.paidAmount);
                const cleanTel = sale.buyerPhone.replace(/[^\d+]/g, '');
                return (
                  <div key={sale.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 text-sm">{sale.buyerName}</div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span>{getItemLabel(sale.itemType)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{sale.quantity}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{formatDateShort(sale.saleDate)}</span>
                        </div>
                        {sale.buyerPhone && (
                          <a
                            href={`tel:${cleanTel}`}
                            className="mt-1 inline-flex items-center gap-1.5 text-xs font-mono font-medium text-emerald-700 hover:underline py-0.5"
                          >
                            <Phone className="w-3.5 h-3.5 shrink-0" />
                            <span>{sale.buyerPhone}</span>
                          </a>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSale(sale)}
                        aria-label={t('delete')}
                        className="h-10 w-10 inline-flex items-center justify-center text-slate-400 hover:text-red-600 rounded-xl shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 divide-x divide-slate-200/70 bg-slate-50/90 rounded-xl p-2.5 text-xs font-mono tabular-nums">
                      <div className="pr-1.5">
                        <div className="text-[11px] font-sans text-slate-500">{t('totalBill')}</div>
                        <div className="font-semibold text-slate-900 mt-0.5">
                          {formatTaka(sale.totalAmount)}
                        </div>
                      </div>
                      <div className="px-2">
                        <div className="text-[11px] font-sans text-slate-500">{t('paidNow')}</div>
                        <div className="font-semibold text-emerald-700 mt-0.5">
                          {formatTaka(sale.paidAmount)}
                        </div>
                      </div>
                      <div className="pl-2">
                        <div className="text-[11px] font-sans text-slate-500">{t('dueAmount')}</div>
                        <div
                          className={`font-semibold mt-0.5 ${
                            due > 0.01 ? 'text-red-600' : 'text-emerald-700'
                          }`}
                        >
                          {due > 0.01 ? formatTaka(due) : t('paidBadge')}
                        </div>
                      </div>
                    </div>

                    {due > 0.01 && (
                      <button
                        type="button"
                        onClick={() => openCollectModal(sale)}
                        className="w-full min-h-[44px] px-3 py-2 text-xs font-semibold text-emerald-950 bg-[#EAF0EC] active:bg-emerald-100 rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Banknote className="w-4 h-4 text-emerald-700" />
                        {t('collectPayment')}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Record Sale Modal */}
      <Modal
        open={openCreateModal}
        onClose={() => onOpenCreateChange(false)}
        title={t('newSaleBtn')}
      >
        <form onSubmit={handleCreateSale} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('buyerName')}
              </label>
              <input
                type="text"
                required
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('buyerPhone')}
              </label>
              <input
                type="tel"
                inputMode="tel"
                value={buyerPhone}
                onChange={(e) => setBuyerPhone(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('saleItemType')}
              </label>
              <select
                value={itemType}
                onChange={(e) => setItemType(e.target.value as SaleItemType)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="day_old_chick">{t('itemDayOldChick')}</option>
                <option value="duckling">{t('itemDuckling')}</option>
                <option value="grown_bird">{t('itemGrownBird')}</option>
                <option value="table_egg">{t('itemTableEgg')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('linkFlockOptional')}
              </label>
              <select
                value={flockId}
                onChange={(e) => setFlockId(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="">--</option>
                {data.flocks.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.femaleCount + f.maleCount} {t('birdsUnit')})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {autoDeductApplies && selectedFlock && (
            <div
              className={`rounded-lg px-3 py-2 text-xs border flex flex-wrap items-center justify-between gap-2 ${
                exceedsFlockStock
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <span>{t('saleAutoDeductNote')}</span>
              <span className="font-mono tabular-nums font-medium">
                {t('saleFlockAvailable')}: {selectedFlockAvailable} → {t('saleRemainingAfter')}:{' '}
                {Math.max(0, selectedFlockAvailable - qtyNum)}
              </span>
            </div>
          )}

          {data.batches.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('linkBatchOptional')}
              </label>
              <select
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="">--</option>
                {data.batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchCode} ({b.hatchedChicks || b.eggsSet})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
            <div className="flex items-center justify-between gap-3 sm:block">
              <label className="block text-xs font-medium text-slate-700 sm:mb-1 leading-snug">
                {t('quantity')}
              </label>
              <input
                type="number"
                min={1}
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-28 sm:w-full h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
              />
            </div>
            <div className="flex items-center justify-between gap-3 sm:block">
              <label className="block text-xs font-medium text-slate-700 sm:mb-1 leading-snug">
                {t('unitPrice')}
              </label>
              <input
                type="number"
                min={0}
                step="0.5"
                required
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                className="w-28 sm:w-full h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
              />
            </div>
            <div className="flex items-center justify-between gap-3 sm:block">
              <label className="block text-xs font-medium text-slate-700 sm:mb-1 leading-snug">
                {t('paidNow')}
              </label>
              <input
                type="number"
                min={0}
                max={computedTotal}
                placeholder={String(Math.round(computedTotal))}
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
                className="w-28 sm:w-full h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums text-center sm:text-left focus:outline-none focus:ring-2 focus:ring-emerald-600 shrink-0"
              />
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 flex items-center justify-between text-xs font-mono tabular-nums">
            <span>
              {t('totalBill')}: <strong className="text-slate-900">{formatTaka(computedTotal)}</strong>
            </span>
            <span>
              {t('dueAmount')}:{' '}
              <strong className="text-red-600">
                {formatTaka(
                  Math.max(
                    0,
                    computedTotal -
                      (paidAmount.trim() === '' ? computedTotal : Number(paidAmount) || 0)
                  )
                )}
              </strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t('date')}</label>
              <input
                type="date"
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t('notes')}</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          {saleError && <p className="text-xs font-medium text-red-600">{saleError}</p>}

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

      {/* Collect Buyer Due Modal */}
      <Modal
        open={Boolean(collectingSale)}
        onClose={() => setCollectingSale(null)}
        title={
          collectingSale
            ? `${collectingSale.buyerName} — ${t('collectPayment')}`
            : t('collectPayment')
        }
      >
        {collectingSale && (
          <form onSubmit={handleCollectSubmit} className="space-y-4">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-center justify-between text-xs font-mono tabular-nums">
              <span>
                {t('totalBill')}: <strong>{formatTaka(collectingSale.totalAmount)}</strong>
              </span>
              <span className="text-red-600">
                {t('dueAmount')}:{' '}
                <strong>{formatTaka(Math.max(0, collectingSale.totalAmount - collectingSale.paidAmount))}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('paymentAmount')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, collectingSale.totalAmount - collectingSale.paidAmount)}
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{t('date')}</label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t('notes')}</label>
              <input
                type="text"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            {collectingSale.payments.length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <div className="text-xs font-medium text-slate-500 mb-2">{t('paymentHistory')}</div>
                <div className="space-y-1.5 max-h-32 overflow-y-auto">
                  {collectingSale.payments.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-600"
                    >
                      <span>{formatDateShort(p.paymentDate)}</span>
                      <span className="text-emerald-700 font-medium">{formatTaka(p.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCollectingSale(null)}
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

      {/* Confirm Delete Sale Modal */}
      <Modal
        open={Boolean(confirmDeleteSale)}
        onClose={() => setConfirmDeleteSale(null)}
        title={t('delete')}
      >
        {confirmDeleteSale && (
          <div className="space-y-4">
            <p className="text-sm text-slate-700">
              {lang === 'bn'
                ? `আপনি কি "${confirmDeleteSale.buyerName}"-এর এই বিক্রির হিসাবটি মুছে ফেলতে চান?`
                : `Are you sure you want to delete this sale record for "${confirmDeleteSale.buyerName}"?`}
            </p>
            <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteSale(null)}
                className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl sm:rounded-lg"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = confirmDeleteSale.id;
                  setConfirmDeleteSale(null);
                  await onDeleteSale(id);
                }}
                className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-xl sm:rounded-lg"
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
