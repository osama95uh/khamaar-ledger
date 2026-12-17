import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, Unlock } from 'lucide-react';
import type { Lang, TranslationKey } from '../i18n/translations.ts';
import { Modal } from './Modal.tsx';

interface PinSettingsModalProps {
  open: boolean;
  onClose: () => void;
  pinEnabled: boolean;
  lang: Lang;
  t: (k: TranslationKey) => string;
  onSetupPin: (pin: string) => Promise<void>;
  onChangePin: (currentPin: string, newPin: string) => Promise<void>;
  onDisablePin: (currentPin: string) => Promise<void>;
  onLockNow: () => Promise<void>;
}

function sanitizeDigits(val: string): string {
  return val.replace(/\D/g, '').slice(0, 4);
}

export function PinSettingsModal({
  open,
  onClose,
  pinEnabled,
  t,
  onSetupPin,
  onChangePin,
  onDisablePin,
  onLockNow,
}: PinSettingsModalProps) {
  const [mode, setMode] = useState<'change' | 'disable'>('change');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setMode('change');
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setError('');
    }
  }, [open, pinEnabled]);

  async function handleSetupSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!/^\d{4}$/.test(newPin)) {
      setError(t('pinDigitsError'));
      return;
    }
    if (newPin !== confirmPin) {
      setError(t('pinMismatchError'));
      return;
    }
    setSubmitting(true);
    try {
      await onSetupPin(newPin);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('pinDigitsError'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleManageSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!/^\d{4}$/.test(currentPin)) {
      setError(t('pinDigitsError'));
      return;
    }

    if (mode === 'change') {
      if (!/^\d{4}$/.test(newPin)) {
        setError(t('pinDigitsError'));
        return;
      }
      if (newPin !== confirmPin) {
        setError(t('pinMismatchError'));
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'change') {
        await onChangePin(currentPin, newPin);
      } else {
        await onDisablePin(currentPin);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('pinDigitsError'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={pinEnabled ? t('appLockTitle') : t('pinSetupTitle')}>
      {!pinEnabled ? (
        <form onSubmit={handleSetupSubmit} className="space-y-4">
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 flex items-start gap-2.5 text-xs text-emerald-900">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <p>{t('pinSetupDesc')}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('pinNewLabel')}
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                required
                placeholder="••••"
                value={newPin}
                onChange={(e) => setNewPin(sanitizeDigits(e.target.value))}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base font-mono tracking-[0.4em] text-center focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('pinConfirmLabel')}
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                required
                placeholder="••••"
                value={confirmPin}
                onChange={(e) => setConfirmPin(sanitizeDigits(e.target.value))}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base font-mono tracking-[0.4em] text-center focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          {error && <p className="text-xs font-medium text-red-600">{error}</p>}

          <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl sm:rounded-lg"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[46px] sm:min-h-[42px] px-5 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-xl sm:rounded-lg inline-flex items-center justify-center gap-1.5"
            >
              <Lock className="w-4 h-4" />
              {submitting ? t('saving') : t('pinEnableBtn')}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl sm:rounded-lg p-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-900">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{t('pinActiveDesc')}</span>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={async () => {
                setSubmitting(true);
                try {
                  onClose();
                  await onLockNow();
                } finally {
                  setSubmitting(false);
                }
              }}
              className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
              {t('pinLockNowBtn')}
            </button>
          </div>

          <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl sm:rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode('change');
                setError('');
              }}
              className={`min-h-[40px] sm:min-h-[36px] text-xs font-medium rounded-lg sm:rounded-md transition-colors ${
                mode === 'change' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {t('pinChangeBtn')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('disable');
                setError('');
              }}
              className={`min-h-[40px] sm:min-h-[36px] text-xs font-medium rounded-lg sm:rounded-md transition-colors ${
                mode === 'disable' ? 'bg-white text-red-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              {t('pinDisableBtn')}
            </button>
          </div>

          <form onSubmit={handleManageSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('pinCurrentLabel')}
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                required
                placeholder="••••"
                value={currentPin}
                onChange={(e) => setCurrentPin(sanitizeDigits(e.target.value))}
                className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base font-mono tracking-[0.4em] text-center focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            {mode === 'change' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('pinNewLabel')}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    placeholder="••••"
                    value={newPin}
                    onChange={(e) => setNewPin(sanitizeDigits(e.target.value))}
                    className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base font-mono tracking-[0.4em] text-center focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('pinConfirmLabel')}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    placeholder="••••"
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(sanitizeDigits(e.target.value))}
                    className="w-full h-12 sm:h-11 px-3 border border-slate-300 rounded-lg text-base font-mono tracking-[0.4em] text-center focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>
            )}

            {error && <p className="text-xs font-medium text-red-600">{error}</p>}

            <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl sm:rounded-lg"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={`min-h-[46px] sm:min-h-[42px] px-5 py-2 text-sm font-medium text-white disabled:opacity-50 rounded-xl sm:rounded-lg inline-flex items-center justify-center gap-1.5 ${
                  mode === 'disable'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {mode === 'disable' && <Unlock className="w-4 h-4" />}
                {submitting
                  ? t('saving')
                  : mode === 'change'
                  ? t('pinChangeBtn')
                  : t('pinDisableBtn')}
              </button>
            </div>
          </form>
        </div>
      )}
    </Modal>
  );
}
