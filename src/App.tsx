import { useCallback, useEffect, useState } from 'react';
import {
  Banknote,
  Bird,
  Egg,
  LayoutDashboard,
  Lock,
  Menu,
  Plus,
  Receipt,
  Scale,
  ShieldCheck,
  Thermometer,
} from 'lucide-react';
import { AccountsView } from './components/AccountsView.tsx';
import { AppLockScreen } from './components/AppLockScreen.tsx';
import { FeedMixView } from './components/FeedMixView.tsx';
import { FlocksView } from './components/FlocksView.tsx';
import { IncubatorView } from './components/IncubatorView.tsx';
import { Modal } from './components/Modal.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { type ActiveTab, OverviewView } from './components/OverviewView.tsx';
import { PinSettingsModal } from './components/PinSettingsModal.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { SalesView } from './components/SalesView.tsx';
import { type Lang, type TranslationKey, translations } from './i18n/translations.ts';
import { farmApi, lockApi, setApiAuthToken, setOnUnauthorized } from './lib/api.ts';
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

  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    try {
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (
        tab === 'overview' ||
        tab === 'incubator' ||
        tab === 'flocks' ||
        tab === 'feedmix' ||
        tab === 'sales' ||
        tab === 'accounts'
      ) {
        return tab;
      }
    } catch {
      // ignore URL errors
    }
    return 'overview';
  });
  const [data, setData] = useState<FarmStateSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [incomingBackupFile, setIncomingBackupFile] = useState<File | null>(null);

  // App Lock & Mobile Drawer State
  const [lockChecking, setLockChecking] = useState(true);
  const [pinEnabled, setPinEnabled] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [openPinModal, setOpenPinModal] = useState(false);
  const [openMobileMenu, setOpenMobileMenu] = useState(false);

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
    setLoading(true);
    try {
      const snapshot = await farmApi.getState();
      setData(snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, []);

  const bootstrapApp = useCallback(async () => {
    setLockChecking(true);
    setError('');
    try {
      const status = await lockApi.getStatus();
      setPinEnabled(status.pinEnabled);
      if (status.pinEnabled && !status.unlocked) {
        setIsLocked(true);
        setLoading(false);
      } else {
        setIsLocked(false);
        await loadFarmState();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize app');
      setLoading(false);
    } finally {
      setLockChecking(false);
    }
  }, [loadFarmState]);

  useEffect(() => {
    setOnUnauthorized(() => {
      setApiAuthToken(null);
      setData(null);
      setPinEnabled(true);
      setIsLocked(true);
    });
    return () => setOnUnauthorized(null);
  }, []);

  useEffect(() => {
    void bootstrapApp();
  }, [bootstrapApp]);

  useEffect(() => {
    const win = window as unknown as {
      launchQueue?: {
        setConsumer: (
          consumer: (launchParams: { files?: Array<{ getFile: () => Promise<File> }> }) => void
        ) => void;
      };
    };
    if (!win.launchQueue?.setConsumer) return;
    win.launchQueue.setConsumer(async (launchParams) => {
      const handle = launchParams.files?.[0];
      if (!handle) return;
      try {
        const file = await handle.getFile();
        setIncomingBackupFile(file);
        setActiveTab('accounts');
      } catch {
        // ignore invalid launch file handle
      }
    });
  }, []);

  async function runMutation(fn: () => Promise<FarmStateSnapshot>, successMsg?: string) {
    try {
      const next = await fn();
      setData(next);
      if (successMsg) showToast(successMsg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Operation failed';
      showToast(msg);
      throw err;
    }
  }

  function handleQuickAction(action: 'batch' | 'flock' | 'eggs' | 'sale' | 'expense' | 'feedmix') {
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
    } else if (action === 'feedmix') {
      setActiveTab('feedmix');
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
      shortMobile: lang === 'bn' ? 'ফ্লক' : 'Flocks',
      icon: Bird,
    },
    {
      id: 'feedmix',
      label: t('navFeedMix'),
      shortMobile: lang === 'bn' ? 'ফিড মিক্স' : 'Feed Mix',
      icon: Scale,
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

  const mobileBottomItems = navItems.filter((item) => item.id !== 'feedmix');

  const activeNav = navItems.find((item) => item.id === activeTab) ?? navItems[0];

  if (lockChecking) {
    return (
      <div className="min-h-screen bg-[#F4F6F5] flex items-center justify-center p-4">
        <div className="w-full max-w-sm h-48 bg-white border border-slate-200/80 rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (isLocked) {
    return (
      <AppLockScreen
        lang={lang}
        t={t}
        onSwitchLang={switchLang}
        onUnlock={async (pin) => {
          await lockApi.unlock(pin);
          setIsLocked(false);
          await loadFarmState();
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F6F5] text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200/80 z-30">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-100 shrink-0">
          <img
            src="/assets/aistudio/ic_launcher_round_add712b1.png"
            alt={t('brandName')}
            className="w-8 h-8 rounded-lg object-cover shrink-0 border border-slate-200/80"
          />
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
                className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl text-sm flex items-center gap-3 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#EAF0EC] text-emerald-950 font-semibold'
                    : 'font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100/75'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-700' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-3">
          {data && (
            <button
              type="button"
              onClick={() => setActiveTab('incubator')}
              className="w-full px-3 py-2.5 rounded-xl bg-[#F4F6F5] hover:bg-[#EAF0EC]/80 transition-colors text-xs text-slate-600 font-mono tabular-nums flex items-center justify-between"
            >
              <span className="font-sans font-medium">{lang === 'bn' ? 'ইনকিউবেটর' : 'Incubator'}</span>
              <span className="font-semibold text-slate-900">
                {data.activeEggsInIncubator} / {data.incubatorCapacity}
              </span>
            </button>
          )}

          {/* Bilingual Language Toggle */}
          <div className="grid grid-cols-2 p-1 bg-slate-200/70 rounded-xl">
            <button
              type="button"
              onClick={() => switchLang('bn')}
              className={`min-h-[34px] text-xs font-medium rounded-lg transition-all whitespace-nowrap ${
                lang === 'bn' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => switchLang('en')}
              className={`min-h-[34px] text-xs font-medium rounded-lg transition-all whitespace-nowrap ${
                lang === 'en' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              English
            </button>
          </div>

          <button
            type="button"
            onClick={() => setOpenPinModal(true)}
            className={`w-full min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-xl flex items-center justify-between transition-colors ${
              pinEnabled
                ? 'bg-[#EAF0EC] text-emerald-950 hover:bg-emerald-100/80'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              {pinEnabled ? <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" /> : <Lock className="w-3.5 h-3.5" />}
              {t('appLockBtn')}
            </span>
            {pinEnabled && (
              <span className="text-[11px] font-semibold text-emerald-800">
                {t('appLockOnBadge')}
              </span>
            )}
          </button>

          <PWAInstallButton lang={lang} />
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* Top Header */}
        <header className="sticky top-0 z-20 h-14 sm:h-16 bg-white/90 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/aistudio/ic_launcher_round_add712b1.png"
              alt={t('brandName')}
              className="lg:hidden w-8 h-8 rounded-lg object-cover shrink-0 border border-slate-200/80"
            />
            <span className="lg:hidden text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
              {t('brandName')}
            </span>
            <span className="hidden lg:inline text-sm font-semibold text-slate-800 whitespace-nowrap">
              {activeNav.label}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Compact Mobile Language Switcher */}
            <div className="lg:hidden inline-flex items-center p-0.5 bg-slate-200/70 rounded-xl">
              <button
                type="button"
                onClick={() => switchLang('bn')}
                className={`min-h-[36px] px-2.5 py-1 text-xs font-medium rounded-lg whitespace-nowrap transition-all ${
                  lang === 'bn' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                বাং
              </button>
              <button
                type="button"
                onClick={() => switchLang('en')}
                className={`min-h-[36px] px-2.5 py-1 text-xs font-medium rounded-lg whitespace-nowrap transition-all ${
                  lang === 'en' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                EN
              </button>
            </div>

            {/* Mobile Tools & Settings Drawer Trigger */}
            <button
              type="button"
              onClick={() => setOpenMobileMenu(true)}
              aria-label={lang === 'bn' ? 'আরও টুলস ও সেটিংস' : 'Tools & Settings'}
              className={`lg:hidden min-h-[40px] px-3 py-1.5 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'feedmix'
                  ? 'bg-[#EAF0EC] text-emerald-950 font-semibold'
                  : 'bg-slate-100 text-slate-700 active:bg-slate-200'
              }`}
            >
              <Menu className="w-4 h-4 shrink-0" />
              <span>{lang === 'bn' ? 'আরও' : 'Tools'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleQuickAction('batch')}
              className="hidden sm:inline-flex min-h-[38px] px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Thermometer className="w-3.5 h-3.5" />
              {t('quickSetEggs')}
            </button>
          </div>
        </header>

        {/* Viewport Container */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-7 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-10">
          {loading ? (
            <div className="space-y-5">
              <div className="bg-white border border-slate-200/80 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-x divide-slate-100">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-24 p-4 animate-pulse">
                    <div className="h-3 w-20 bg-slate-100 rounded mb-3" />
                    <div className="h-6 w-24 bg-slate-100 rounded" />
                  </div>
                ))}
              </div>
              <div className="h-72 bg-white border border-slate-200/80 rounded-2xl animate-pulse" />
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
                  onCreateExpense={(payload) =>
                    runMutation(
                      () => farmApi.createExpense(payload),
                      lang === 'bn' ? 'ফ্লকের খরচ যোগ করা হয়েছে' : 'Flock expense saved'
                    )
                  }
                  onCreateFlockPhoto={(payload) => {
                    const count = Array.isArray(payload.photos) ? payload.photos.length : 1;
                    return runMutation(
                      () => farmApi.createFlockPhoto(payload),
                      count > 1
                        ? lang === 'bn'
                          ? `${count}টি ছবি সংরক্ষিত হয়েছে`
                          : `${count} photos saved`
                        : lang === 'bn'
                        ? 'ফ্লকের ছবি সংরক্ষিত হয়েছে'
                        : 'Flock photo saved'
                    );
                  }}
                  onDeleteFlockPhoto={(id) =>
                    runMutation(
                      () => farmApi.deleteFlockPhoto(id),
                      lang === 'bn' ? 'ছবি মুছে ফেলা হয়েছে' : 'Photo deleted'
                    )
                  }
                />
              )}

              {activeTab === 'feedmix' && (
                <FeedMixView
                  data={data}
                  lang={lang}
                  t={t}
                  onSaveRecipe={(payload) =>
                    runMutation(
                      () => farmApi.createFeedRecipe(payload),
                      lang === 'bn' ? 'খাবারের ফর্মুলা সংরক্ষিত হয়েছে' : 'Feed formula saved'
                    )
                  }
                  onDeleteRecipe={(id) =>
                    runMutation(
                      () => farmApi.deleteFeedRecipe(id),
                      lang === 'bn' ? 'ফর্মুলা মুছে ফেলা হয়েছে' : 'Formula deleted'
                    )
                  }
                  onCreateExpense={(payload) =>
                    runMutation(
                      () => farmApi.createExpense(payload),
                      lang === 'bn' ? 'ফিড খরচ হিসাবে যোগ হয়েছে' : 'Feed expense recorded'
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
                  onExportBackup={async () => {
                    try {
                      await farmApi.exportBackup();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Export failed');
                    }
                  }}
                  onRestoreBackup={(payload) =>
                    runMutation(
                      () => farmApi.restoreBackup(payload),
                      lang === 'bn' ? 'ব্যাকআপ ডাটা সফলভাবে রিস্টোর হয়েছে' : 'Backup data restored'
                    )
                  }
                  onResetData={() =>
                    runMutation(
                      () => farmApi.resetData(),
                      lang === 'bn' ? 'সব ডাটা মুছে ফেলা হয়েছে' : 'All farm data cleared'
                    )
                  }
                  incomingBackupFile={incomingBackupFile}
                  onClearIncomingBackupFile={() => setIncomingBackupFile(null)}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200/80 pb-safe"
      >
        <div className="h-[60px] grid grid-cols-5">
          {mobileBottomItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-1 px-1 transition-colors ${
                  active ? 'text-emerald-800 font-semibold' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 inset-x-5 h-0.5 rounded-b-full bg-emerald-700"
                  />
                )}
                <Icon className="w-[19px] h-[19px] shrink-0" />
                <span className="text-[11px] leading-none truncate max-w-full">
                  {item.shortMobile}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Mobile Tools & Settings Drawer */}
      <Modal
        open={openMobileMenu}
        onClose={() => setOpenMobileMenu(false)}
        title={lang === 'bn' ? 'টুলস ও সেটিংস' : 'Tools & Settings'}
      >
        <div className="space-y-4">
          {data && (
            <div className="bg-[#0D1F18] text-white rounded-2xl px-4 py-3.5 flex items-center justify-between text-xs">
              <span className="font-medium text-emerald-100/80">
                {lang === 'bn' ? 'ইনকিউবেটর চালু আছে' : 'Incubator Load'}
              </span>
              <span className="font-mono tabular-nums text-sm font-semibold text-emerald-300">
                {data.activeEggsInIncubator} / {data.incubatorCapacity} {t('eggsUnit')}
              </span>
            </div>
          )}

          <div>
            <div className="text-xs font-semibold text-slate-500 mb-2">
              {lang === 'bn' ? 'দ্রুত কাজ ও ক্যালকুলেটর' : 'Quick Tools & Entry'}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setOpenMobileMenu(false);
                  setActiveTab('feedmix');
                }}
                className={`min-h-[76px] p-2.5 rounded-2xl flex flex-col items-center justify-center gap-1.5 text-center transition-colors ${
                  activeTab === 'feedmix'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-[#EAF0EC] text-emerald-950 active:bg-emerald-100'
                }`}
              >
                <Scale className="w-5 h-5 shrink-0" />
                <span className="text-[11px] font-semibold leading-tight">
                  {lang === 'bn' ? 'ফিড মিক্স' : 'Feed Mix'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMobileMenu(false);
                  handleQuickAction('batch');
                }}
                className="min-h-[76px] p-2.5 rounded-2xl bg-slate-100/80 text-slate-800 active:bg-slate-200 flex flex-col items-center justify-center gap-1.5 text-center transition-colors"
              >
                <Thermometer className="w-5 h-5 text-emerald-700 shrink-0" />
                <span className="text-[11px] font-medium leading-tight">{t('quickSetEggs')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMobileMenu(false);
                  handleQuickAction('eggs');
                }}
                className="min-h-[76px] p-2.5 rounded-2xl bg-slate-100/80 text-slate-800 active:bg-slate-200 flex flex-col items-center justify-center gap-1.5 text-center transition-colors"
              >
                <Egg className="w-5 h-5 text-amber-600 shrink-0" />
                <span className="text-[11px] font-medium leading-tight">{t('quickLogEggs')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMobileMenu(false);
                  handleQuickAction('sale');
                }}
                className="min-h-[76px] p-2.5 rounded-2xl bg-slate-100/80 text-slate-800 active:bg-slate-200 flex flex-col items-center justify-center gap-1.5 text-center transition-colors"
              >
                <Banknote className="w-5 h-5 text-emerald-700 shrink-0" />
                <span className="text-[11px] font-medium leading-tight">{t('quickSellChicks')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMobileMenu(false);
                  handleQuickAction('expense');
                }}
                className="min-h-[76px] p-2.5 rounded-2xl bg-slate-100/80 text-slate-800 active:bg-slate-200 flex flex-col items-center justify-center gap-1.5 text-center transition-colors"
              >
                <Plus className="w-5 h-5 text-slate-700 shrink-0" />
                <span className="text-[11px] font-medium leading-tight">{t('quickAddExpense')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMobileMenu(false);
                  setActiveTab('accounts');
                }}
                className="min-h-[76px] p-2.5 rounded-2xl bg-slate-100/80 text-slate-800 active:bg-slate-200 flex flex-col items-center justify-center gap-1.5 text-center transition-colors"
              >
                <Receipt className="w-5 h-5 text-slate-700 shrink-0" />
                <span className="text-[11px] font-medium leading-tight">
                  {lang === 'bn' ? 'হিসাব ও ব্যাকআপ' : 'Accounts'}
                </span>
              </button>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2.5">
            <button
              type="button"
              onClick={() => {
                setOpenMobileMenu(false);
                setOpenPinModal(true);
              }}
              className={`w-full min-h-[48px] px-4 py-2.5 text-sm font-medium rounded-2xl flex items-center justify-between transition-colors ${
                pinEnabled
                  ? 'bg-[#EAF0EC] text-emerald-950'
                  : 'bg-slate-100 text-slate-800'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                {pinEnabled ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <Lock className="w-4 h-4 text-slate-600 shrink-0" />
                )}
                <span>{t('appLockBtn')}</span>
              </span>
              <span
                className={`text-xs font-semibold ${
                  pinEnabled ? 'text-emerald-700' : 'text-slate-500'
                }`}
              >
                {pinEnabled
                  ? lang === 'bn'
                    ? 'চালু'
                    : 'Active'
                  : lang === 'bn'
                  ? 'বন্ধ'
                  : 'Off'}
              </span>
            </button>

            <PWAInstallButton lang={lang} />
          </div>
        </div>
      </Modal>

      <OfflineIndicator lang={lang} />

      <PinSettingsModal
        open={openPinModal}
        onClose={() => setOpenPinModal(false)}
        pinEnabled={pinEnabled}
        lang={lang}
        t={t}
        onSetupPin={async (pin) => {
          await lockApi.setupPin(pin);
          setPinEnabled(true);
          showToast(lang === 'bn' ? '৪ সংখ্যার পিন লক চালু হয়েছে' : '4-digit PIN lock enabled');
        }}
        onChangePin={async (currentPin, newPin) => {
          await lockApi.changePin(currentPin, newPin);
          showToast(lang === 'bn' ? 'পিন পরিবর্তন হয়েছে' : 'PIN updated');
        }}
        onDisablePin={async (currentPin) => {
          await lockApi.disablePin(currentPin);
          setPinEnabled(false);
          showToast(lang === 'bn' ? 'পিন লক বন্ধ করা হয়েছে' : 'PIN lock disabled');
        }}
        onLockNow={async () => {
          await lockApi.lockNow();
          setData(null);
          setIsLocked(true);
        }}
      />

      {/* Non-intrusive Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] lg:bottom-6 left-4 right-4 sm:left-auto sm:right-6 z-50 bg-slate-950 text-white text-xs sm:text-sm font-medium px-4 py-3 sm:py-2.5 rounded-xl shadow-xl text-center sm:text-left"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
