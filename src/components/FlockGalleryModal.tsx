import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ImagePlus,
  Layers,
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

interface PendingPhotoItem {
  id: string;
  dataUrl: string;
}

interface DayPhotoGroup {
  takenDate: string;
  ageDays: number;
  photos: FlockPhoto[];
}

const MAX_PHOTOS_PER_BATCH = 20;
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
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhotoItem[]>([]);
  const [compressing, setCompressing] = useState(false);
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

  const dayGroups = useMemo<DayPhotoGroup[]>(() => {
    const map = new Map<string, DayPhotoGroup>();
    for (const p of flockPhotos) {
      const existing = map.get(p.takenDate);
      if (existing) {
        existing.photos.push(p);
      } else {
        map.set(p.takenDate, {
          takenDate: p.takenDate,
          ageDays: p.ageDays,
          photos: [p],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      b.takenDate.localeCompare(a.takenDate)
    );
  }, [flockPhotos]);

  const selectedIndex = useMemo(() => {
    if (!selectedPhoto) return -1;
    return flockPhotos.findIndex((p) => p.id === selectedPhoto.id);
  }, [flockPhotos, selectedPhoto]);

  function resetForm(targetFlock: Flock | null) {
    const today = todayISO();
    setPendingPhotos([]);
    setTakenDate(today);
    setAgeDays(
      targetFlock ? String(calcAgeOnDate(targetFlock.startDate, today)) : '0'
    );
    setCaption('');
    setError('');
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = MAX_PHOTOS_PER_BATCH - pendingPhotos.length;
    if (remainingSlots <= 0) {
      setError(
        lang === 'bn'
          ? `একবারে সর্বোচ্চ ${MAX_PHOTOS_PER_BATCH}টি ছবি যোগ করা যাবে`
          : `Maximum ${MAX_PHOTOS_PER_BATCH} photos can be queued at once`
      );
      return;
    }

    const toProcess = files.slice(0, remainingSlots);
    setError('');
    setCompressing(true);

    try {
      const processed: PendingPhotoItem[] = [];
      for (const file of toProcess) {
        const compressed = await compressImageFileToDataUrl(file, {
          maxDimension: 820,
          quality: 0.74,
        });
        processed.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          dataUrl: compressed,
        });
      }

      setPendingPhotos((prev) => {
        const isFirstSelection = prev.length === 0;
        if (isFirstSelection && flock) {
          const today = todayISO();
          setTakenDate(today);
          setAgeDays(String(calcAgeOnDate(flock.startDate, today)));
        }
        return [...prev, ...processed];
      });

      if (files.length > remainingSlots) {
        setError(
          lang === 'bn'
            ? `সর্বোচ্চ ${MAX_PHOTOS_PER_BATCH}টি সীমার কারণে প্রথম ${remainingSlots}টি ছবি নেওয়া হয়েছে`
            : `Added ${remainingSlots} photos (batch limit is ${MAX_PHOTOS_PER_BATCH})`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load photo');
    } finally {
      setCompressing(false);
    }
  }

  function removePendingPhoto(id: string) {
    setPendingPhotos((prev) => prev.filter((item) => item.id !== id));
  }

  function handleDateChange(nextDate: string) {
    setTakenDate(nextDate);
    if (flock && nextDate) {
      setAgeDays(String(calcAgeOnDate(flock.startDate, nextDate)));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!flock) return;
    if (pendingPhotos.length === 0) {
      setError(
        lang === 'bn' ? 'প্রথমে কমপক্ষে ১টি ছবি নির্বাচন করুন' : 'Please select at least 1 photo first'
      );
      return;
    }

    setError('');
    setUploading(true);
    const effectiveDate = takenDate || todayISO();
    const effectiveAge = Math.max(0, Math.trunc(Number(ageDays) || 0));
    const effectiveCaption = caption.trim();

    try {
      for (let i = 0; i < pendingPhotos.length; i += UPLOAD_CHUNK_SIZE) {
        const chunk = pendingPhotos.slice(i, i + UPLOAD_CHUNK_SIZE);
        await onAddPhoto({
          flockId: flock.id,
          takenDate: effectiveDate,
          ageDays: effectiveAge,
          caption: effectiveCaption,
          photos: chunk.map((item) => ({
            photoData: item.dataUrl,
          })),
        });
      }
      setCollapsedDays((prev) => ({ ...prev, [effectiveDate]: false }));
      resetForm(flock);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save photos');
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

  function toggleDayCollapsed(dateKey: string) {
    setCollapsedDays((prev) => ({ ...prev, [dateKey]: !prev[dateKey] }));
  }

  function navigateSelected(delta: number) {
    if (selectedIndex < 0 || flockPhotos.length === 0) return;
    const nextIdx = (selectedIndex + delta + flockPhotos.length) % flockPhotos.length;
    setSelectedPhoto(flockPhotos[nextIdx]);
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-600">{t('flockGallerySubtitle')}</p>
            {flockPhotos.length > 0 && (
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {lang === 'bn'
                  ? `${flockPhotos.length}টি ছবি · ${dayGroups.length} দিন`
                  : `${flockPhotos.length} photo${flockPhotos.length > 1 ? 's' : ''} · ${dayGroups.length} day${dayGroups.length > 1 ? 's' : ''}`}
              </span>
            )}
          </div>

          {/* Upload / Multi-Photo Add Form */}
          <form
            onSubmit={handleSubmit}
            className="bg-[#EAF0EC]/75 rounded-2xl p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="space-y-0.5">
                <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-emerald-700" />
                  {t('flockGalleryAddPhoto')}
                </span>
                <p className="text-[11px] text-slate-600">
                  {lang === 'bn'
                    ? 'একসাথে একাধিক ছবি সিলেক্ট করে এক দিনের গ্রুপে সেভ করুন'
                    : 'Select multiple photos at once to save together as a day group'}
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
                disabled={compressing || uploading}
                onClick={() => fileRef.current?.click()}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-xl inline-flex items-center gap-1.5 shadow-xs transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                {compressing
                  ? lang === 'bn'
                    ? 'প্রস্তুত হচ্ছে...'
                    : 'Processing...'
                  : pendingPhotos.length > 0
                  ? lang === 'bn'
                    ? `আরও ছবি যোগ (${pendingPhotos.length})`
                    : `Add More (${pendingPhotos.length})`
                  : lang === 'bn'
                  ? 'একাধিক ছবি বাছাই করুন'
                  : 'Select Photos'}
              </button>
            </div>

            {pendingPhotos.length > 0 && (
              <div className="space-y-3 pt-1">
                {/* Multi-Photo Queue Grid */}
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {pendingPhotos.map((item, idx) => (
                    <div
                      key={item.id}
                      className="relative aspect-square rounded-xl overflow-hidden bg-white shadow-xs"
                    >
                      <img
                        src={item.dataUrl}
                        alt={`Queued photo ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-slate-900/75 text-white text-[10px] font-mono tabular-nums">
                        #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removePendingPhoto(item.id)}
                        aria-label={t('delete')}
                        className="absolute top-1.5 right-1.5 h-7 w-7 rounded-lg bg-white/95 text-slate-700 hover:text-red-600 inline-flex items-center justify-center shadow-xs"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  {pendingPhotos.length < MAX_PHOTOS_PER_BATCH && (
                    <button
                      type="button"
                      disabled={compressing || uploading}
                      onClick={() => fileRef.current?.click()}
                      className="aspect-square rounded-xl border-2 border-dashed border-emerald-700/25 bg-white/75 hover:bg-white text-emerald-800 flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors"
                    >
                      <Plus className="w-5 h-5" />
                      <span>{lang === 'bn' ? 'আরও যোগ' : 'Add'}</span>
                    </button>
                  )}
                </div>

                {/* Shared Day Metadata */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      {t('date')}
                    </label>
                    <input
                      type="date"
                      value={takenDate}
                      onChange={(e) => handleDateChange(e.target.value)}
                      className="w-full h-11 sm:h-9 px-2.5 bg-white border border-slate-300 rounded-xl text-base sm:text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      {t('flockAgeLabel')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      value={ageDays}
                      onChange={(e) => setAgeDays(e.target.value)}
                      className="w-full h-11 sm:h-9 px-2.5 bg-white border border-slate-300 rounded-xl text-base sm:text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      {t('notes')}
                    </label>
                    <input
                      type="text"
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                      placeholder={t('flockGalleryCaptionPlaceholder')}
                      className="w-full h-11 sm:h-9 px-2.5 bg-white border border-slate-300 rounded-xl text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2">
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => resetForm(flock)}
                    className="min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white rounded-xl hover:bg-slate-50 shadow-xs"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={uploading || compressing}
                    className="min-h-[44px] sm:min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-1.5 shadow-xs"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    {uploading
                      ? t('saving')
                      : lang === 'bn'
                      ? `${pendingPhotos.length}টি ছবি সেভ করুন`
                      : `Save ${pendingPhotos.length} Photo${pendingPhotos.length > 1 ? 's' : ''}`}
                  </button>
                </div>
              </div>
            )}

            {error && <p className="text-xs font-medium text-red-600">{error}</p>}
          </form>

          {/* Selected Photo Detail Lightbox */}
          {selectedPhoto && (
            <div className="bg-white border border-emerald-300 rounded-2xl p-4 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded-md bg-[#EAF0EC] text-emerald-900 font-mono font-semibold">
                    {lang === 'bn'
                      ? `বয়স ${selectedPhoto.ageDays} দিন`
                      : `Day ${selectedPhoto.ageDays}`}
                  </span>
                  <span className="font-mono text-slate-600">
                    {formatDateShort(selectedPhoto.takenDate)}
                  </span>
                  {selectedIndex >= 0 && (
                    <span className="font-mono tabular-nums text-slate-400">
                      ({selectedIndex + 1}/{flockPhotos.length})
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPhoto(null)}
                  className="min-h-[36px] px-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
                >
                  {t('close')}
                </button>
              </div>

              <div className="relative rounded-xl overflow-hidden bg-slate-950/5 flex items-center justify-center max-h-80">
                <img
                  src={selectedPhoto.photoData}
                  alt={selectedPhoto.caption || flock.name}
                  className="max-h-80 w-auto object-contain"
                />
                {flockPhotos.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => navigateSelected(-1)}
                      aria-label="Previous photo"
                      className="absolute left-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/90 hover:bg-white text-slate-800 shadow-sm flex items-center justify-center"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateSelected(1)}
                      aria-label="Next photo"
                      className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/90 hover:bg-white text-slate-800 shadow-sm flex items-center justify-center"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>

              {selectedPhoto.caption && (
                <p className="text-sm text-slate-700">{selectedPhoto.caption}</p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={deletingId === selectedPhoto.id}
                  onClick={() => void handleDelete(selectedPhoto.id)}
                  className="min-h-[42px] sm:min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-xl inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('delete')}
                </button>
              </div>
            </div>
          )}

          {/* Day-Grouped Photo Timeline */}
          {dayGroups.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-2xl">
              {t('flockGalleryNoPhotos')}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {dayGroups.map((group) => {
                // Multiple photos uploaded on the same day -> Collapsible Day Group
                if (group.photos.length > 1) {
                  const isCollapsed = Boolean(collapsedDays[group.takenDate]);
                  return (
                    <div
                      key={group.takenDate}
                      className="col-span-full bg-[#EAF0EC]/65 rounded-2xl p-3.5 sm:p-4"
                    >
                      <button
                        type="button"
                        onClick={() => toggleDayCollapsed(group.takenDate)}
                        className="w-full min-h-[44px] flex items-center justify-between gap-3 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[11px] font-mono font-semibold tabular-nums">
                            {lang === 'bn'
                              ? `দিন ${group.ageDays}`
                              : `Day ${group.ageDays}`}
                          </span>
                          <span className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
                            {formatDateShort(group.takenDate)}
                          </span>
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800">
                            <Layers className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {lang === 'bn'
                                ? `${group.photos.length}টি ছবি`
                                : `${group.photos.length} photos`}
                            </span>
                          </span>
                        </div>
                        <span className="h-8 w-8 rounded-lg bg-white/85 text-slate-700 inline-flex items-center justify-center shrink-0">
                          {isCollapsed ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronUp className="w-4 h-4" />
                          )}
                        </span>
                      </button>

                      {!isCollapsed && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mt-3">
                          {group.photos.map((photo) => (
                            <div
                              key={photo.id}
                              className={`group relative rounded-xl overflow-hidden bg-white shadow-xs transition-all ${
                                selectedPhoto?.id === photo.id
                                  ? 'ring-2 ring-emerald-600'
                                  : 'hover:ring-2 hover:ring-emerald-300'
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
                                </div>
                                <div className="p-2 text-xs text-slate-800 truncate">
                                  {photo.caption ||
                                    (lang === 'bn' ? 'বৃদ্ধির ছবি' : 'Growth photo')}
                                </div>
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === photo.id}
                                onClick={() => void handleDelete(photo.id)}
                                aria-label={t('delete')}
                                className="absolute top-1.5 right-1.5 h-8 w-8 sm:h-7 sm:w-7 rounded-lg bg-white/95 text-slate-600 hover:text-red-600 flex items-center justify-center shadow-xs"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }

                // Single photo for that day -> Clean individual card
                const photo = group.photos[0];
                return (
                  <div
                    key={photo.id}
                    className={`group relative rounded-xl overflow-hidden border bg-white transition-all ${
                      selectedPhoto?.id === photo.id
                        ? 'border-emerald-600 ring-2 ring-emerald-200'
                        : 'border-slate-200/85 hover:border-emerald-300'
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
                        <span className="absolute top-2 left-2 px-2 py-0.5 text-[10px] font-mono font-semibold bg-slate-900/75 text-white rounded-md">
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
                      className="absolute top-2 right-2 h-8 w-8 sm:h-7 sm:w-7 rounded-lg bg-white/95 text-slate-600 hover:text-red-600 flex items-center justify-center shadow-xs"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
