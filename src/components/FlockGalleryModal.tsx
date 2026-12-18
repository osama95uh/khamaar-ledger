import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ImagePlus,
  Layers,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Lang, TranslationKey } from '../i18n/translations.ts';
import { formatDateShort, todayISO } from '../lib/farmCalculations.ts';
import { compressImageFileToDataUrl } from '../lib/imageUtils.ts';
import type { Flock, FlockPhoto } from '../types/farm.ts';
import { Modal } from './Modal.tsx';

interface FlockGalleryModalProps {
  flock: Flock | null;
  photos: FlockPhoto[];
  lang: Lang;
  t: (k: TranslationKey) => string;
  onClose: () => void;
  onAddPhoto: (payload: Record<string, unknown>) => Promise<void>;
  onDeletePhoto: (id: number) => Promise<void>;
}

interface QueuedPhoto {
  id: string;
  dataUrl: string;
}

interface PhotoDayGroup {
  date: string;
  ageDays: number;
  photos: FlockPhoto[];
}

const MAX_QUEUE_SIZE = 20;
const UPLOAD_CHUNK_SIZE = 6;

function calcAgeOnDate(startDateStr: string, targetDateStr: string): number {
  const [sy, sm, sd] = startDateStr.split('-').map(Number);
  const [ty, tm, td] = targetDateStr.split('-').map(Number);
  const start = Date.UTC(sy || 2026, (sm || 1) - 1, sd || 1);
  const target = Date.UTC(ty || 2026, (tm || 1) - 1, td || 1);
  return Math.max(0, Math.floor((target - start) / 86400000));
}

export function FlockGalleryModal({
  flock,
  photos,
  lang,
  t,
  onClose,
  onAddPhoto,
  onDeletePhoto,
}: FlockGalleryModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [queuedPhotos, setQueuedPhotos] = useState<QueuedPhoto[]>([]);
  const [processingStatus, setProcessingStatus] = useState<{ done: number; total: number } | null>(
    null
  );
  const [takenDate, setTakenDate] = useState(todayISO());
  const [ageDays, setAgeDays] = useState('0');
  const [caption, setCaption] = useState('');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<FlockPhoto | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [collapsedDays, setCollapsedDays] = useState<Record<string, boolean>>({});

  const flockPhotos = useMemo(() => {
    if (!flock) return [];
    return photos
      .filter((p) => p.flockId === flock.id)
      .sort((a, b) => b.takenDate.localeCompare(a.takenDate) || b.id - a.id);
  }, [flock, photos]);

  const dayGroups = useMemo<PhotoDayGroup[]>(() => {
    const map = new Map<string, PhotoDayGroup>();
    for (const ph of flockPhotos) {
      const existing = map.get(ph.takenDate);
      if (existing) {
        existing.photos.push(ph);
      } else {
        map.set(ph.takenDate, {
          date: ph.takenDate,
          ageDays: ph.ageDays,
          photos: [ph],
        });
      }
    }
    return Array.from(map.values());
  }, [flockPhotos]);

  const selectedPhotoContext = useMemo(() => {
    if (!selectedPhoto) return null;
    const index = flockPhotos.findIndex((p) => p.id === selectedPhoto.id);
    if (index < 0) return null;
    const group = dayGroups.find((g) => g.date === selectedPhoto.takenDate);
    const groupIndex = group ? group.photos.findIndex((p) => p.id === selectedPhoto.id) : -1;
    return {
      index,
      total: flockPhotos.length,
      prev: index > 0 ? flockPhotos[index - 1] : null,
      next: index < flockPhotos.length - 1 ? flockPhotos[index + 1] : null,
      groupCount: group?.photos.length ?? 1,
      groupIndex,
    };
  }, [dayGroups, flockPhotos, selectedPhoto]);

  function resetForm(targetFlock: Flock | null) {
    const today = todayISO();
    setQueuedPhotos([]);
    setProcessingStatus(null);
    setTakenDate(today);
    setAgeDays(targetFlock ? String(calcAgeOnDate(targetFlock.startDate, today)) : '0');
    setCaption('');
    setError('');
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (fileList.length === 0) return;

    const remainingSlots = MAX_QUEUE_SIZE - queuedPhotos.length;
    if (remainingSlots <= 0) {
      setError(
        lang === 'bn'
          ? `একসাথে সর্বোচ্চ ${MAX_QUEUE_SIZE}টি ছবি যোগ করা যাবে`
          : `You can queue up to ${MAX_QUEUE_SIZE} photos at once`
      );
      return;
    }

    const filesToProcess = fileList.slice(0, remainingSlots);
    const wasEmpty = queuedPhotos.length === 0;
    setError(
      fileList.length > remainingSlots
        ? lang === 'bn'
          ? `সর্বোচ্চ ${MAX_QUEUE_SIZE}টি ছবি নেওয়া হয়েছে`
          : `Only the first ${remainingSlots} photo(s) were added (max ${MAX_QUEUE_SIZE})`
        : ''
    );
    setProcessingStatus({ done: 0, total: filesToProcess.length });

    const newlyCompressed: QueuedPhoto[] = [];
    let failedCount = 0;

    for (let i = 0; i < filesToProcess.length; i++) {
      const file = filesToProcess[i];
      try {
        const compressed = await compressImageFileToDataUrl(file, {
          maxDimension: 820,
          quality: 0.74,
        });
        newlyCompressed.push({
          id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
          dataUrl: compressed,
        });
      } catch {
        failedCount += 1;
      } finally {
        setProcessingStatus({ done: i + 1, total: filesToProcess.length });
      }
    }

    setProcessingStatus(null);

    if (newlyCompressed.length > 0) {
      setQueuedPhotos((prev) => [...prev, ...newlyCompressed]);
      if (wasEmpty && flock) {
        const today = todayISO();
        setTakenDate(today);
        setAgeDays(String(calcAgeOnDate(flock.startDate, today)));
      }
    }

    if (failedCount > 0) {
      setError(
        lang === 'bn'
          ? `${failedCount}টি ফাইল ছবি হিসেবে লোড করা যায়নি`
          : `${failedCount} file(s) could not be loaded as images`
      );
    }
  }

  function removeQueuedPhoto(id: string) {
    setQueuedPhotos((prev) => prev.filter((item) => item.id !== id));
  }

  function handleDateChange(nextDate: string) {
    setTakenDate(nextDate);
    if (flock && nextDate) {
      setAgeDays(String(calcAgeOnDate(flock.startDate, nextDate)));
    }
  }

  function toggleDayCollapse(date: string) {
    setCollapsedDays((prev) => ({ ...prev, [date]: !prev[date] }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!flock) return;
    if (queuedPhotos.length === 0) {
      setError(
        lang === 'bn' ? 'প্রথমে অন্তত একটি ছবি নির্বাচন করুন' : 'Please select at least one photo first'
      );
      return;
    }
    setError('');
    setUploading(true);
    try {
      const resolvedDate = takenDate || todayISO();
      const resolvedAge = Math.max(0, Math.trunc(Number(ageDays) || 0));
      const resolvedCaption = caption.trim();

      if (queuedPhotos.length === 1) {
        await onAddPhoto({
          flockId: flock.id,
          photoData: queuedPhotos[0].dataUrl,
          takenDate: resolvedDate,
          ageDays: resolvedAge,
          caption: resolvedCaption,
        });
      } else {
        for (let i = 0; i < queuedPhotos.length; i += UPLOAD_CHUNK_SIZE) {
          const chunk = queuedPhotos.slice(i, i + UPLOAD_CHUNK_SIZE);
          await onAddPhoto({
            flockId: flock.id,
            photos: chunk.map((item) => item.dataUrl),
            takenDate: resolvedDate,
            ageDays: resolvedAge,
            caption: resolvedCaption,
          });
        }
      }
      resetForm(flock);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save photo(s)');
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(id: number) {
    setDeletingId(id);
    try {
      await onDeletePhoto(id);
      if (selectedPhoto?.id === id) setSelectedPhoto(null);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <Modal
      open={Boolean(flock)}
      onClose={() => {
        setSelectedPhoto(null);
        resetForm(null);
        onClose();
      }}
      title={flock ? `${t('flockGalleryTitle')} · ${flock.name}` : t('flockGalleryTitle')}
      maxWidthClass="sm:max-w-2xl"
    >
      {flock && (
        <div className="space-y-5">
          <p className="text-xs text-slate-600">{t('flockGallerySubtitle')}</p>

          {/* Upload / Multi-Photo Form */}
          <form
            onSubmit={handleSubmit}
            className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <span className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-emerald-700" />
                  {t('flockGalleryAddPhoto')}
                </span>
                <p className="text-[11px] text-slate-500">
                  {lang === 'bn'
                    ? 'একসাথে ১ বা একাধিক ছবি বাছাই করে সংরক্ষণ করুন'
                    : 'Select one or multiple photos at once'}
                </p>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleFileSelect}
                className="hidden"
              />
              <button
                type="button"
                disabled={Boolean(processingStatus) || uploading}
                onClick={() => fileRef.current?.click()}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {queuedPhotos.length > 0 ? (
                  <>
                    <Plus className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'আরও ছবি যোগ করুন' : 'Add More Photos'}
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'একাধিক ছবি বাছাই / আপলোড' : 'Select Multiple Photos'}
                  </>
                )}
              </button>
            </div>

            {processingStatus && (
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-800 bg-white border border-emerald-200 rounded-lg px-3 py-2">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-700 shrink-0" />
                <span className="tabular-nums">
                  {lang === 'bn'
                    ? `ছবি প্রস্তুত হচ্ছে (${processingStatus.done}/${processingStatus.total})...`
                    : `Preparing photos (${processingStatus.done}/${processingStatus.total})...`}
                </span>
              </div>
            )}

            {queuedPhotos.length > 0 && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-emerald-800 tabular-nums">
                    {lang === 'bn'
                      ? `${queuedPhotos.length}টি ছবি নির্বাচিত`
                      : `${queuedPhotos.length} photo${queuedPhotos.length > 1 ? 's' : ''} ready`}
                  </span>
                  <button
                    type="button"
                    onClick={() => resetForm(flock)}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
                  >
                    {lang === 'bn' ? 'সব বাদ দিন' : 'Clear all'}
                  </button>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {queuedPhotos.map((item, idx) => (
                    <div
                      key={item.id}
                      className="relative aspect-[4/3] rounded-lg overflow-hidden border border-slate-200 bg-white"
                    >
                      <img
                        src={item.dataUrl}
                        alt={`Selected ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-mono tabular-nums">
                        {idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeQueuedPhoto(item.id)}
                        aria-label={t('delete')}
                        className="absolute top-1 right-1 h-7 w-7 rounded-md bg-slate-900/75 hover:bg-red-600 text-white flex items-center justify-center transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {t('date')}
                    </label>
                    <input
                      type="date"
                      value={takenDate}
                      onChange={(e) => handleDateChange(e.target.value)}
                      className="w-full h-11 sm:h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-base sm:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {t('flockAgeLabel')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      value={ageDays}
                      onChange={(e) => setAgeDays(e.target.value)}
                      className="w-full h-11 sm:h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-base sm:text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {t('notes')}
                    </label>
                    <input
                      type="text"
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                      placeholder={t('flockGalleryCaptionPlaceholder')}
                      className="w-full h-11 sm:h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-base sm:text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => resetForm(flock)}
                    className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={uploading || Boolean(processingStatus)}
                    className="min-h-[44px] sm:min-h-[36px] px-4 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-1.5"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    {uploading
                      ? t('saving')
                      : queuedPhotos.length > 1
                      ? lang === 'bn'
                        ? `${queuedPhotos.length}টি ছবি সংরক্ষণ`
                        : `Save ${queuedPhotos.length} Photos`
                      : t('save')}
                  </button>
                </div>
              </div>
            )}

            {error && <p className="text-xs font-medium text-red-600">{error}</p>}
          </form>

          {/* Selected Photo Detail View */}
          {selectedPhoto && selectedPhotoContext && (
            <div className="bg-white border border-emerald-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-mono font-semibold border border-emerald-200 tabular-nums">
                    {lang === 'bn'
                      ? `বয়স ${selectedPhoto.ageDays} দিন`
                      : `Day ${selectedPhoto.ageDays}`}
                  </span>
                  <span className="font-mono text-slate-500">
                    {formatDateShort(selectedPhoto.takenDate)}
                  </span>
                  {selectedPhotoContext.groupCount > 1 && (
                    <span className="text-[11px] font-mono text-emerald-700 tabular-nums">
                      ({selectedPhotoContext.groupIndex + 1}/{selectedPhotoContext.groupCount})
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPhoto(null)}
                  className="min-h-[36px] px-2 text-xs text-slate-500 hover:text-slate-800"
                >
                  {t('close')}
                </button>
              </div>
              <div className="relative rounded-lg overflow-hidden bg-slate-950/5 border border-slate-200 flex items-center justify-center max-h-80">
                <img
                  src={selectedPhoto.photoData}
                  alt={selectedPhoto.caption || flock.name}
                  className="max-h-80 w-auto object-contain"
                />
                {selectedPhotoContext.prev && (
                  <button
                    type="button"
                    onClick={() => setSelectedPhoto(selectedPhotoContext.prev)}
                    aria-label={lang === 'bn' ? 'আগের ছবি' : 'Previous photo'}
                    className="absolute left-2 top-1/2 -translate-y-1/2 h-10 w-10 rounded-lg bg-white/90 hover:bg-white text-slate-800 shadow-sm flex items-center justify-center"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                )}
                {selectedPhotoContext.next && (
                  <button
                    type="button"
                    onClick={() => setSelectedPhoto(selectedPhotoContext.next)}
                    aria-label={lang === 'bn' ? 'পরের ছবি' : 'Next photo'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-10 w-10 rounded-lg bg-white/90 hover:bg-white text-slate-800 shadow-sm flex items-center justify-center"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                )}
              </div>
              {selectedPhoto.caption && (
                <p className="text-sm text-slate-700">{selectedPhoto.caption}</p>
              )}
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {selectedPhotoContext.index + 1} / {selectedPhotoContext.total}
                </span>
                <button
                  type="button"
                  disabled={deletingId === selectedPhoto.id}
                  onClick={() => void handleDelete(selectedPhoto.id)}
                  className="min-h-[42px] sm:min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('delete')}
                </button>
              </div>
            </div>
          )}

          {/* Day-Grouped Photo Timeline */}
          {flockPhotos.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
              {t('flockGalleryNoPhotos')}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-500 px-0.5">
                <span className="font-medium text-slate-600 tabular-nums">
                  {lang === 'bn'
                    ? `মোট ${flockPhotos.length}টি ছবি · ${dayGroups.length} দিন`
                    : `${flockPhotos.length} photo${flockPhotos.length > 1 ? 's' : ''} across ${dayGroups.length} day${dayGroups.length > 1 ? 's' : ''}`}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {dayGroups.map((group) => {
                  if (group.photos.length > 1) {
                    const isCollapsed = Boolean(collapsedDays[group.date]);
                    return (
                      <section
                        key={group.date}
                        className="col-span-full bg-slate-50 border border-slate-200 rounded-xl p-3 sm:p-3.5 space-y-3"
                      >
                        <button
                          type="button"
                          onClick={() => toggleDayCollapse(group.date)}
                          className={`w-full flex flex-wrap items-center justify-between gap-2 text-left ${
                            isCollapsed ? '' : 'pb-2 border-b border-slate-200/80'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-emerald-700 text-white text-[11px] font-mono font-semibold tabular-nums">
                              {lang === 'bn' ? `বয়স ${group.ageDays} দিন` : `Day ${group.ageDays}`}
                            </span>
                            <span className="text-xs font-mono font-medium text-slate-700">
                              {formatDateShort(group.date)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-semibold tabular-nums">
                              <Layers className="w-3 h-3" />
                              {lang === 'bn'
                                ? `${group.photos.length}টি ছবি`
                                : `${group.photos.length} photos`}
                            </span>
                            {isCollapsed ? (
                              <ChevronDown className="w-4 h-4 text-slate-500" />
                            ) : (
                              <ChevronUp className="w-4 h-4 text-slate-500" />
                            )}
                          </div>
                        </button>

                        {!isCollapsed && (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                            {group.photos.map((photo) => (
                              <div
                                key={photo.id}
                                className={`group relative rounded-xl overflow-hidden border bg-white transition-all ${
                                  selectedPhoto?.id === photo.id
                                    ? 'border-emerald-600 ring-2 ring-emerald-200'
                                    : 'border-slate-200 hover:border-emerald-300'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setSelectedPhoto(photo)}
                                  className="w-full text-left block focus:outline-none"
                                >
                                  <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                                    <img
                                      src={photo.photoData}
                                      alt={photo.caption || flock.name}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                  {photo.caption && (
                                    <div className="px-2.5 py-2 text-xs text-slate-800 truncate">
                                      {photo.caption}
                                    </div>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingId === photo.id}
                                  onClick={() => void handleDelete(photo.id)}
                                  aria-label={t('delete')}
                                  className="absolute top-1.5 right-1.5 h-8 w-8 sm:h-7 sm:w-7 rounded-lg sm:rounded-md bg-white/95 text-slate-600 hover:text-red-600 flex items-center justify-center shadow-sm"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                    );
                  }

                  const photo = group.photos[0];
                  return (
                    <div
                      key={photo.id}
                      className={`group relative rounded-xl overflow-hidden border bg-white transition-all ${
                        selectedPhoto?.id === photo.id
                          ? 'border-emerald-600 ring-2 ring-emerald-200'
                          : 'border-slate-200 hover:border-emerald-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedPhoto(photo)}
                        className="w-full text-left block focus:outline-none"
                      >
                        <div className="aspect-[4/3] bg-slate-100 overflow-hidden relative">
                          <img
                            src={photo.photoData}
                            alt={photo.caption || flock.name}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute top-2 left-2 px-2 py-0.5 text-[10px] font-mono font-semibold bg-slate-900/75 text-white rounded tabular-nums">
                            {lang === 'bn' ? `${photo.ageDays} দিন` : `Day ${photo.ageDays}`}
                          </span>
                        </div>
                        <div className="p-2.5 space-y-0.5">
                          <div className="text-[11px] font-mono text-slate-500">
                            {formatDateShort(photo.takenDate)}
                          </div>
                          <div className="text-xs text-slate-800 truncate">
                            {photo.caption || (lang === 'bn' ? 'বৃদ্ধির ছবি' : 'Growth photo')}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === photo.id}
                        onClick={() => void handleDelete(photo.id)}
                        aria-label={t('delete')}
                        className="absolute top-2 right-2 h-9 w-9 sm:h-7 sm:w-7 rounded-lg sm:rounded-md bg-white/95 text-slate-600 hover:text-red-600 flex items-center justify-center shadow-sm"
                      >
                        <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
