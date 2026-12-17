import { useCallback, useEffect, useState } from 'react';
import { Delete, Lock } from 'lucide-react';
import type { Lang, TranslationKey } from '../i18n/translations.ts';

interface AppLockScreenProps {
  lang: Lang;
  t: (k: TranslationKey) => string;
  onUnlock: (pin: string) => Promise<void>;
  onSwitchLang: (lang: Lang) => void;
}

const KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export function AppLockScreen({ lang, t, onUnlock, onSwitchLang }: AppLockScreenProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [verifying, setVerifying] = useState(false);

  const submitPin = useCallback(
    async (candidate: string) => {
      if (candidate.length !== 4 || verifying) return;
      setVerifying(true);
      setError('');
      try {
        await onUnlock(candidate);
      } catch (err) {
        setError(err instanceof Error ? err.message : t('pinDigitsError'));
        setPin('');
      } finally {
        setVerifying(false);
      }
    },
    [onUnlock, t, verifying]
  );

  const appendDigit = useCallback(
    (digit: string) => {
      if (verifying) return;
      setError('');
      setPin((prev) => {
        if (prev.length >= 4) return prev;
        const next = prev + digit;
        if (next.length === 4) {
          void submitPin(next);
        }
        return next;
      });
    },
    [submitPin, verifying]
  );

  const handleBackspace = useCallback(() => {
    if (verifying) return;
    setError('');
    setPin((prev) => prev.slice(0, -1));
  }, [verifying]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setPin('');
        setError('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendDigit, handleBackspace]);

  return (
    <div className="min-h-screen bg-[#F8FAF9] text-slate-900 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 shadow-sm space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img
              src="/assets/aistudio/ic_launcher_round_add712b1.png"
              alt={t('brandName')}
              className="w-7 h-7 rounded-full object-cover shrink-0 border border-slate-200"
            />
            <span className="text-sm font-bold tracking-tight text-slate-900">{t('brandName')}</span>
          </div>
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => onSwitchLang('bn')}
              className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg ${
                lang === 'bn' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => onSwitchLang('en')}
              className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg ${
                lang === 'en' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              EN
            </button>
          </div>
        </div>

        <div className="text-center space-y-2">
          <div className="relative w-12 h-12 mx-auto">
            <img
              src="/assets/aistudio/ic_launcher_7e745743.png"
              alt={t('brandName')}
              className="w-12 h-12 rounded-xl object-cover border border-slate-200"
            />
            <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-emerald-700 text-white flex items-center justify-center border border-white">
              <Lock className="w-2.5 h-2.5" />
            </div>
          </div>
          <h1 className="text-lg font-semibold text-slate-900">{t('appLockTitle')}</h1>
          <p className="text-xs text-slate-600">{t('appLockSubtitle')}</p>
        </div>

        {/* 4-dot PIN indicator */}
        <div className="flex items-center justify-center gap-3.5 py-1" aria-label="PIN Progress">
          {[0, 1, 2, 3].map((idx) => {
            const filled = idx < pin.length;
            return (
              <div
                key={idx}
                className={`w-4 h-4 rounded-full border transition-all ${
                  filled
                    ? 'bg-emerald-700 border-emerald-700 scale-110'
                    : 'bg-slate-50 border-slate-300'
                }`}
              />
            );
          })}
        </div>

        {error && (
          <p role="alert" className="text-xs font-medium text-red-600 text-center">
            {error}
          </p>
        )}

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2.5">
          {KEYPAD.map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={verifying}
              onClick={() => appendDigit(digit)}
              className="h-14 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:bg-emerald-50 font-mono text-xl font-semibold text-slate-900 transition-colors disabled:opacity-50"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            disabled={verifying || pin.length === 0}
            onClick={() => {
              setPin('');
              setError('');
            }}
            className="h-14 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 transition-colors disabled:opacity-40"
          >
            {t('pinClearBtn')}
          </button>
          <button
            type="button"
            disabled={verifying}
            onClick={() => appendDigit('0')}
            className="h-14 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 active:bg-emerald-50 font-mono text-xl font-semibold text-slate-900 transition-colors disabled:opacity-50"
          >
            0
          </button>
          <button
            type="button"
            disabled={verifying || pin.length === 0}
            onClick={handleBackspace}
            aria-label="Backspace"
            className="h-14 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center transition-colors disabled:opacity-40"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        <button
          type="button"
          disabled={verifying || pin.length !== 4}
          onClick={() => void submitPin(pin)}
          className="w-full min-h-[44px] px-4 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 rounded-xl transition-colors"
        >
          {verifying ? '...' : t('pinUnlockBtn')}
        </button>
      </div>
    </div>
  );
}
