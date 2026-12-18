import React, { useState, useEffect } from 'react';
import DataEntryView from './views/DataEntryView';
import ResultsView from './views/ResultsView';
import ChangeLogView from './views/ChangeLogView';
import { Edit3, FileSpreadsheet, GraduationCap, Download, AlertCircle, RefreshCw, X, History } from 'lucide-react';
import { clsx } from 'clsx';
import { initializeDatabase } from './db';
import {
  initializeSyncEngine,
  useSyncState,
  clearSyncError,
  clearSyncNotice,
  retryCloudSync,
} from './services/syncService';
import SyncStatusBadge from './components/SyncStatusBadge';
import SyncPairingModal from './components/SyncPairingModal';
import PWAInstallBanner from './components/PWAInstallBanner';
import PWAUpdateBanner from './components/PWAUpdateBanner';
import ErrorBoundary from './components/ErrorBoundary';
import { usePWAInstall } from './hooks/usePWAInstall';
import { toBengaliNum } from './utils/bengali';

export default function App() {
  const [activeTab, setActiveTab] = useState<'entry' | 'results' | 'changelog'>('entry');
  const { canInstall, isDismissed, triggerInstall } = usePWAInstall();
  const sync = useSyncState();

  useEffect(() => {
    initializeDatabase().then(() => {
      initializeSyncEngine();
    });
  }, []);

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-950 dark:text-slate-50 font-sans selection:bg-blue-200 dark:selection:bg-blue-900">
      <nav className="bg-white dark:bg-slate-900 shadow-sm border-b-2 border-slate-300 dark:border-slate-700 sticky top-0 z-30 print:hidden">
        <div className="max-w-6xl mx-auto px-2.5 sm:px-4">
          <div className="flex flex-wrap items-center justify-between min-h-11 sm:min-h-12 py-1.5 sm:py-0 gap-2">
            <div className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 shrink-0">
              <GraduationCap size={22} className="shrink-0" />
              <span className="text-sm sm:text-base font-black tracking-tight text-slate-950 dark:text-white">
                EduResult Pro
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <NavButton
                active={activeTab === 'entry'}
                onClick={() => setActiveTab('entry')}
                icon={<Edit3 size={15} />}
                label="নম্বর এন্ট্রি"
              />
              <NavButton
                active={activeTab === 'results'}
                onClick={() => setActiveTab('results')}
                icon={<FileSpreadsheet size={15} />}
                label="চূড়ান্ত ফলাফল"
              />
              <NavButton
                active={activeTab === 'changelog'}
                onClick={() => setActiveTab('changelog')}
                icon={<History size={15} />}
                label="সাম্প্রতিক পরিবর্তন"
              />
              {canInstall && isDismissed && (
                <button
                  type="button"
                  onClick={triggerInstall}
                  title="ফলাফল বিবরণী অ্যাপ ইনস্টল করুন"
                  className="flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-100 text-blue-900 hover:bg-blue-200 dark:bg-blue-950 dark:text-blue-200 border-2 border-blue-400 dark:border-blue-700 transition-colors cursor-pointer"
                >
                  <Download size={14} className="shrink-0" />
                  <span className="hidden sm:inline">ইনস্টল</span>
                </button>
              )}
              <div className="pl-0.5">
                <SyncStatusBadge />
              </div>
            </div>
          </div>
        </div>
      </nav>

      {/* Post-pairing sync notice or sync error banner */}
      {!sync.isModalOpen && (sync.syncNotice || sync.errorMessage) && (
        <div className="max-w-6xl mx-auto px-2.5 sm:px-4 lg:px-6 pt-2 print:hidden space-y-1.5">
          {sync.syncNotice && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 text-xs font-semibold">
              <div className="flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0 text-amber-700 dark:text-amber-400" />
                <span>{sync.syncNotice}</span>
              </div>
              <button
                type="button"
                onClick={clearSyncNotice}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-amber-200/60 dark:hover:bg-amber-900/60 cursor-pointer"
                aria-label="বিজ্ঞপ্তি বন্ধ করুন"
              >
                <X size={16} />
              </button>
            </div>
          )}
          {sync.errorMessage && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-950 dark:text-rose-100 text-xs font-semibold"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <AlertCircle size={15} className="shrink-0 text-rose-600 dark:text-rose-400" />
                <span className="leading-snug">
                  {sync.pendingCount > 0 && (
                    <strong className="mr-1.5">
                      অপাঠানো রেকর্ড: {toBengaliNum(sync.pendingCount)}টি —
                    </strong>
                  )}
                  {sync.errorMessage}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {sync.workspace && sync.mySection && (
                  <button
                    type="button"
                    disabled={sync.isRetryingSync}
                    onClick={() => retryCloudSync()}
                    className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw
                      size={12}
                      className={clsx('shrink-0', sync.isRetryingSync && 'animate-spin')}
                    />
                    <span>আবার চেষ্টা করুন</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearSyncError}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-rose-200/60 dark:hover:bg-rose-900/60 cursor-pointer"
                  aria-label="ত্রুটি বার্তা বন্ধ করুন"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <main className="px-2.5 py-2 sm:px-4 sm:py-3 lg:px-6 print:p-0">
        {activeTab === 'entry' && (
          <ErrorBoundary key="entry" scope="view" viewName="নম্বর এন্ট্রি">
            <DataEntryView />
          </ErrorBoundary>
        )}
        {activeTab === 'results' && (
          <ErrorBoundary key="results" scope="view" viewName="চূড়ান্ত ফলাফল">
            <ResultsView onGoToEntry={() => setActiveTab('entry')} />
          </ErrorBoundary>
        )}
        {activeTab === 'changelog' && (
          <ErrorBoundary key="changelog" scope="view" viewName="সাম্প্রতিক পরিবর্তন">
            <ChangeLogView />
          </ErrorBoundary>
        )}
      </main>
      <SyncPairingModal />
      <PWAInstallBanner />
      <PWAUpdateBanner />
    </div>
  );
}

function NavButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-extrabold transition-all duration-150 cursor-pointer border',
        active
          ? 'bg-blue-600 text-white border-blue-700 shadow-sm'
          : 'bg-white hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-600'
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
