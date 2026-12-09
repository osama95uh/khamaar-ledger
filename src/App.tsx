import { useCallback, useEffect, useState } from 'react';
import {
  Banknote,
  Bird,
  LayoutDashboard,
  Receipt,
  Thermometer,
} from 'lucide-react';
import { AccountsView } from './components/AccountsView.tsx';
import { FlocksView } from './components/FlocksView.tsx';
import { IncubatorView } from './components/IncubatorView.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { type ActiveTab, OverviewView } from './components/OverviewView.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { SalesView } from './components/SalesView.tsx';
import { type Lang, type TranslationKey, translations } from './i18n/translations.ts';
import { farmApi } from './lib/api.ts';
import type { FarmStateSnapshot } from './types/farm.ts';

export default function App() {
  const [lang, setLang] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem('khamaar_lang');
      return saved === 'en' ? 'en' : 'bn';
    } catch {
      return 'bn';
    }
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [data, setData] = useState<FarmStateSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');

  // Modal triggers across tabs
  const [openBatchModal, setOpenBatchModal] = useState(false);
  const [openFlockModal, setOpenFlockModal] = useState(false);
  const [openEggsModal, setOpenEggsModal] = useState(false);
  const [openSaleModal, setOpenSaleModal] = useState(false);
  const [openExpenseModal, setOpenExpenseModal] = useState(false);

  const t = useCallback(
    (key: TranslationKey): string => translations[lang][key],
    [lang]
  );

  function switchLang(next: Lang) {
    setLang(next);
    try {
      localStorage.setItem('khamaar_lang', next);
    } catch {
      // ignore storage errors
    }
  }

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? '' : cur));
    }, 2600);
  }

  const loadFarmState = useCallback(async () => {
    setError('');
    try {
      const snapshot = await farmApi.getState();
      setData(snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFarmState();
  }, [loadFarmState]);

  async function runMutation(fn: () => Promise<FarmStateSnapshot>, successMsg?: string) {
    setBusy(true);
    try {
      const next = await fn();
      setData(next);
      if (successMsg) showToast(successMsg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Operation failed';
      showToast(msg);
      throw err;
    } finally {
      setBusy(false);
    }
  }

  function handleQuickAction(action: 'batch' | 'flock' | 'eggs' | 'sale' | 'expense') {
    if (action === 'batch') {
      setActiveTab('incubator');
      setOpenBatchModal(true);
    } else if (action === 'flock') {
      setActiveTab('flocks');
      setOpenFlockModal(true);
    } else if (action === 'eggs') {
      setActiveTab('flocks');
      setOpenEggsModal(true);
    } else if (action === 'sale') {
      setActiveTab('sales');
      setOpenSaleModal(true);
    } else if (action === 'expense') {
      setActiveTab('accounts');
      setOpenExpenseModal(true);
    }
  }

  const navItems: { id: ActiveTab; label: string; shortMobile: string; icon: typeof LayoutDashboard }[] = [
    {
      id: 'overview',
      label: t('navOverview'),
      shortMobile: lang === 'bn' ? 'হোম' : 'Home',
      icon: LayoutDashboard,
    },
    {
      id: 'incubator',
      label: t('navIncubator'),
      shortMobile: lang === 'bn' ? 'ইনকিউবেটর' : 'Incubator',
      icon: Thermometer,
    },
    {
      id: 'flocks',
      label: t('navFlocks'),
      shortMobile: lang === 'bn' ? 'ফ্লক/ডিম' : 'Flocks',
      icon: Bird,
    },
    {
      id: 'sales',
      label: t('navSales'),
      shortMobile: lang === 'bn' ? 'বিক্রি' : 'Sales',
      icon: Banknote,
    },
    {
      id: 'accounts',
      label: t('navAccounts'),
      shortMobile: lang === 'bn' ? 'হিসাব' : 'Accounts',
      icon: Receipt,
    },
  ];

  const activeNav = navItems.find((item) => item.id === activeTab) ?? navItems[0];

  return (
    <div className="min-h-screen bg-[#F8FAF9] text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-16 px-5 flex items-center border-b border-slate-200 shrink-0">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            {t('brandName')}
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Main Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[42px] px-3.5 py-2 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-700' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          {data && (
            <div className="text-xs text-slate-600 font-mono tabular-nums flex items-center justify-between">
              <span>{lang === 'bn' ? 'ইনকিউবেটর' : 'Incubator'}</span>
              <span className="font-semibold text-slate-900">
                {data.activeEggsInIncubator} / {data.incubatorCapacity}
              </span>
            </div>
          )}

          {/* Bilingual Language Toggle */}
          <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => switchLang('bn')}
              className={`min-h-[34px] text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                lang === 'bn' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => switchLang('en')}
              className={`min-h-[34px] text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                lang === 'en' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              English
            </button>
          </div>

          <PWAInstallButton lang={lang} />
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-60 flex flex-col min-h-screen">
        {/* Top Header */}
        <header className="sticky top-0 z-20 h-14 sm:h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
              {t('brandName')}
            </span>
            <span className="hidden lg:inline text-sm font-medium text-slate-500 whitespace-nowrap">
              {activeNav.label}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="lg:hidden">
              <PWAInstallButton lang={lang} compact />
            </div>
            {/* Mobile language switcher */}
            <div className="lg:hidden inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => switchLang('bn')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  lang === 'bn' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => switchLang('en')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  lang === 'en' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                EN
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleQuickAction('batch')}
              className="hidden sm:inline-flex min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Thermometer className="w-3.5 h-3.5" />
              {t('quickSetEggs')}
            </button>
          </div>
        </header>

        {/* Viewport Container */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-7 pb-24 lg:pb-10">
          {loading ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse"
                  />
                ))}
              </div>
              <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : error || !data ? (
            <div className="bg-white border border-red-200 rounded-xl p-6 text-center space-y-3">
              <p className="text-sm font-medium text-red-700">{error || 'Unable to load farm data'}</p>
              <button
                type="button"
                onClick={loadFarmState}
                className="min-h-[40px] px-4 py-2 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
              >
                {lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}
              </button>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  data={data}
                  lang={lang}
                  t={t}
                  onNavigate={setActiveTab}
                  onQuickAction={handleQuickAction}
                  onLoadDemo={() =>
                    runMutation(
                      () => farmApi.seedDemo(),
                      lang === 'bn' ? 'নমুনা খামার ডাটা লোড হয়েছে' : 'Sample farm data loaded'
                    )
                  }
                  busy={busy}
                />
              )}

              {activeTab === 'incubator' && (
                <IncubatorView
                  data={data}
                  lang={lang}
                  t={t}
                  openCreateModal={openBatchModal}
                  onOpenCreateChange={setOpenBatchModal}
                  onCreateBatch={(payload) =>
                    runMutation(
                      () => farmApi.createBatch(payload),
                      lang === 'bn' ? 'নতুন ব্যাচ ইনকিউবেটরে বসানো হয়েছে' : 'Incubator batch added'
                    )
                  }
                  onUpdateBatch={(id, payload) =>
                    runMutation(
                      () => farmApi.updateBatch(id, payload),
                      lang === 'bn' ? 'ব্যাচের তথ্য আপডেট হয়েছে' : 'Batch updated'
                    )
                  }
                  onDeleteBatch={(id) =>
                    runMutation(
                      () => farmApi.deleteBatch(id),
                      lang === 'bn' ? 'ব্যাচ মুছে ফেলা হয়েছে' : 'Batch deleted'
                    )
                  }
                />
              )}

              {activeTab === 'flocks' && (
                <FlocksView
                  data={data}
                  lang={lang}
                  t={t}
                  openAddFlockModal={openFlockModal}
                  onOpenAddFlockChange={setOpenFlockModal}
                  openLogEggsModal={openEggsModal}
                  onOpenLogEggsChange={setOpenEggsModal}
                  onCreateFlock={(payload) =>
                    runMutation(
                      () => farmApi.createFlock(payload),
                      lang === 'bn' ? 'নতুন ফ্লক যোগ করা হয়েছে' : 'Flock added'
                    )
                  }
                  onUpdateFlock={(id, payload) =>
                    runMutation(
                      () => farmApi.updateFlock(id, payload),
                      lang === 'bn' ? 'ফ্লক আপডেট হয়েছে' : 'Flock updated'
                    )
                  }
                  onDeleteFlock={(id) =>
                    runMutation(
                      () => farmApi.deleteFlock(id),
                      lang === 'bn' ? 'ফ্লক মুছে ফেলা হয়েছে' : 'Flock deleted'
                    )
                  }
                  onCreateEggLog={(payload) =>
                    runMutation(
                      () => farmApi.createEggLog(payload),
                      lang === 'bn' ? 'ডিমের হিসাব সংরক্ষিত হয়েছে' : 'Egg log saved'
                    )
                  }
                  onDeleteEggLog={(id) =>
                    runMutation(
                      () => farmApi.deleteEggLog(id),
                      lang === 'bn' ? 'ডিমের রেকর্ড মুছে ফেলা হয়েছে' : 'Egg log deleted'
                    )
                  }
                />
              )}

              {activeTab === 'sales' && (
                <SalesView
                  data={data}
                  lang={lang}
                  t={t}
                  openCreateModal={openSaleModal}
                  onOpenCreateChange={setOpenSaleModal}
                  onCreateSale={(payload) =>
                    runMutation(
                      () => farmApi.createSale(payload),
                      lang === 'bn' ? 'বিক্রির হিসাব সংরক্ষিত হয়েছে' : 'Sale recorded'
                    )
                  }
                  onCollectPayment={(saleId, payload) =>
                    runMutation(
                      () => farmApi.collectPayment(saleId, payload),
                      lang === 'bn' ? 'বাকি টাকা আদায় হয়েছে' : 'Payment collected'
                    )
                  }
                  onDeleteSale={(id) =>
                    runMutation(
                      () => farmApi.deleteSale(id),
                      lang === 'bn' ? 'বিক্রি মুছে ফেলা হয়েছে' : 'Sale deleted'
                    )
                  }
                />
              )}

              {activeTab === 'accounts' && (
                <AccountsView
                  data={data}
                  lang={lang}
                  t={t}
                  openCreateModal={openExpenseModal}
                  onOpenCreateChange={setOpenExpenseModal}
                  onCreateExpense={(payload) =>
                    runMutation(
                      () => farmApi.createExpense(payload),
                      lang === 'bn' ? 'খরচ যোগ করা হয়েছে' : 'Expense saved'
                    )
                  }
                  onDeleteExpense={(id) =>
                    runMutation(
                      () => farmApi.deleteExpense(id),
                      lang === 'bn' ? 'খরচ মুছে ফেলা হয়েছে' : 'Expense deleted'
                    )
                  }
                  onLoadDemo={() =>
                    runMutation(
                      () => farmApi.seedDemo(),
                      lang === 'bn' ? 'নমুনা খামার ডাটা লোড হয়েছে' : 'Sample farm data loaded'
                    )
                  }
                  onResetData={() =>
                    runMutation(
                      () => farmApi.resetData(),
                      lang === 'bn' ? 'সব ডাটা মুছে ফেলা হয়েছে' : 'All farm data cleared'
                    )
                  }
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (<= 64px high) */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white border-t border-slate-200 grid grid-cols-5"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-1 px-1 transition-colors ${
                active ? 'text-emerald-700 font-semibold' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="w-5 h-5 shrink-0" />
              <span className="text-[11px] leading-none truncate max-w-full">
                {item.shortMobile}
              </span>
            </button>
          );
        })}
      </nav>

      <OfflineIndicator lang={lang} />

      {/* Non-intrusive Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 right-4 z-50 bg-slate-900 text-white text-xs sm:text-sm font-medium px-4 py-2.5 rounded-lg shadow-md"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
