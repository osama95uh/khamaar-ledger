import React, { useMemo, useRef, useState } from 'react';
import { Camera, ImagePlus, Trash2, Upload } from 'lucide-react';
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
  const [previewData, setPreviewData] = useState('');
  const [takenDate, setTakenDate] = useState(todayISO());
  const [ageDays, setAgeDays] = useState('0');
  const [caption, setCaption] = useState('');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<FlockPhoto | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const flockPhotos = useMemo(() => {
    if (!flock) return [];
    return photos
      .filter((p) => p.flockId === flock.id)
      .sort((a, b) => b.takenDate.localeCompare(a.takenDate) || b.id - a.id);
  }, [flock, photos]);

  function resetForm(targetFlock: Flock | null) {
    const today = todayISO();
    setPreviewData('');
    setTakenDate(today);
    setAgeDays(targetFlock ? String(calcAgeOnDate(targetFlock.startDate, today)) : '0');
    setCaption('');
    setError('');
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxDimension: 820,
        quality: 0.74,
      });
      setPreviewData(compressed);
      if (flock) {
        const today = todayISO();
        setTakenDate(today);
        setAgeDays(String(calcAgeOnDate(flock.startDate, today)));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load photo');
    }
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
    if (!previewData) {
      setError(lang === 'bn' ? 'প্রথমে একটি ছবি নির্বাচন করুন' : 'Please select a photo first');
      return;
    }
    setError('');
    setUploading(true);
    try {
      await onAddPhoto({
        flockId: flock.id,
        photoData: previewData,
        takenDate: takenDate || todayISO(),
        ageDays: Math.max(0, Math.trunc(Number(ageDays) || 0)),
        caption: caption.trim(),
      });
      resetForm(flock);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save photo');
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

          {/* Upload / Add Photo Form */}
          <form
            onSubmit={handleSubmit}
            className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-emerald-700" />
                {t('flockGalleryAddPhoto')}
              </span>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={handleFileSelect}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg inline-flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                {previewData
                  ? lang === 'bn'
                    ? 'অন্য ছবি বাছাই করুন'
                    : 'Change Photo'
                  : lang === 'bn'
                  ? 'ছবি তুলুন / আপলোড'
                  : 'Camera / Upload'}
              </button>
            </div>

            {previewData && (
              <div className="space-y-3 pt-1">
                <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-white max-h-56 flex items-center justify-center">
                  <img
                    src={previewData}
                    alt="Preview"
                    className="max-h-56 w-auto object-contain"
                  />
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
                    disabled={uploading}
                    className="min-h-[44px] sm:min-h-[36px] px-4 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-1.5"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    {uploading ? t('saving') : t('save')}
                  </button>
                </div>
              </div>
            )}

            {error && <p className="text-xs font-medium text-red-600">{error}</p>}
          </form>

          {/* Selected Photo Detail View */}
          {selectedPhoto && (
            <div className="bg-white border border-emerald-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-mono font-semibold border border-emerald-200">
                    {lang === 'bn' ? `বয়স ${selectedPhoto.ageDays} দিন` : `Day ${selectedPhoto.ageDays}`}
                  </span>
                  <span className="font-mono text-slate-500">
                    {formatDateShort(selectedPhoto.takenDate)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPhoto(null)}
                  className="min-h-[36px] px-2 text-xs text-slate-500 hover:text-slate-800"
                >
                  {t('close')}
                </button>
              </div>
              <div className="rounded-lg overflow-hidden bg-slate-950/5 border border-slate-200 flex items-center justify-center max-h-80">
                <img
                  src={selectedPhoto.photoData}
                  alt={selectedPhoto.caption || flock.name}
                  className="max-h-80 w-auto object-contain"
                />
              </div>
              {selectedPhoto.caption && (
                <p className="text-sm text-slate-700">{selectedPhoto.caption}</p>
              )}
              <div className="flex items-center justify-end gap-2 pt-1">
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

          {/* Photo Timeline Grid */}
          {flockPhotos.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
              {t('flockGalleryNoPhotos')}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {flockPhotos.map((photo) => (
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
                      <span className="absolute top-2 left-2 px-2 py-0.5 text-[10px] font-mono font-semibold bg-slate-900/75 text-white rounded">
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
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
