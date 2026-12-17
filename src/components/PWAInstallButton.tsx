import { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import type { Lang } from '../i18n/translations.ts';

interface PWAInstallButtonProps {
  lang: Lang;
  compact?: boolean;
}

export function PWAInstallButton({ lang, compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          compact
            ? 'min-h-[44px] px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors'
            : 'w-full min-h-[44px] px-3.5 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl sm:rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors'
        }
      >
        <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
        <span>{lang === 'bn' ? (compact ? 'অ্যাপ' : 'অ্যাপ ইনস্টল করুন') : compact ? 'App' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'min-h-[44px] px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors'
              : 'w-full min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl sm:rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors'
          }
        >
          <Smartphone className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
          <span>{lang === 'bn' ? 'হোম স্ক্রিনে যোগ' : 'Add to Home'}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4">
            <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-xl bg-white border border-slate-200 p-5 pb-6 sm:pb-5 shadow-xl space-y-3">
              <div className="sm:hidden flex justify-center pb-1" aria-hidden="true">
                <span className="w-10 h-1.5 rounded-full bg-slate-300" />
              </div>
              <h3 className="text-base font-semibold text-slate-900">
                {lang === 'bn' ? 'ফোনে অ্যাপ হিসেবে ইনস্টল' : 'Install on iPhone / iPad'}
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                {lang === 'bn' ? (
                  <>
                    ১. Safari-র নিচে <strong>Share</strong> বাটনে ট্যাপ করুন।
                    <br />
                    ২. নিচে স্ক্রল করে <strong>Add to Home Screen</strong> নির্বাচন করুন।
                  </>
                ) : (
                  <>
                    1. Tap the <strong>Share</strong> button in Safari.
                    <br />
                    2. Scroll down and tap <strong>Add to Home Screen</strong>.
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-xl sm:rounded-lg bg-slate-100 hover:bg-slate-200 text-sm font-medium text-slate-800 transition-colors"
              >
                {lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
