import React, { useState, useEffect } from 'react';
import DataEntryView from './views/DataEntryView';
import ResultsView from './views/ResultsView';
import { Edit3, FileSpreadsheet, GraduationCap, Download } from 'lucide-react';
import { clsx } from 'clsx';
import { registerSW } from 'virtual:pwa-register';
import { initializeDatabase } from './db';
import { initializeSyncEngine } from './services/syncService';
import SyncStatusBadge from './components/SyncStatusBadge';
import SyncPairingModal from './components/SyncPairingModal';
import PWAInstallBanner from './components/PWAInstallBanner';
import { usePWAInstall } from './hooks/usePWAInstall';

// Register service worker for offline app-shell caching and auto-updates
registerSW({ immediate: true });

export default function App() {
  const [activeTab, setActiveTab] = useState<'entry' | 'results'>('entry');
  const { canInstall, isDismissed, triggerInstall } = usePWAInstall();

  useEffect(() => {
    initializeDatabase().then(() => {
      initializeSyncEngine();
    });
  }, []);

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-950 dark:text-slate-50 font-sans selection:bg-blue-200 dark:selection:bg-blue-900">
      <nav className="bg-white dark:bg-slate-900 shadow-sm border-b-2 border-slate-300 dark:border-slate-700 sticky top-0 z-30 print:hidden">
        <div className="max-w-6xl mx-auto px-2.5 sm:px-4">
          <div className="flex items-center justify-between h-11 sm:h-12 gap-2">
            <div className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 shrink-0">
              <GraduationCap size={22} className="shrink-0" />
              <span className="text-sm sm:text-base font-black tracking-tight text-slate-950 dark:text-white">
                EduResult Pro
              </span>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <NavButton
                active={activeTab === 'entry'}
                onClick={() => setActiveTab('entry')}
                icon={<Edit3 size={15} />}
                label="Data Entry"
              />
              <NavButton
                active={activeTab === 'results'}
                onClick={() => setActiveTab('results')}
                icon={<FileSpreadsheet size={15} />}
                label="Final Results"
              />
              {canInstall && isDismissed && (
                <button
                  type="button"
                  onClick={triggerInstall}
                  title="Install ফলাফল বিবরণী App"
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-blue-100 text-blue-900 hover:bg-blue-200 dark:bg-blue-950 dark:text-blue-200 border-2 border-blue-400 dark:border-blue-700 transition-colors cursor-pointer"
                >
                  <Download size={14} className="shrink-0" />
                  <span className="hidden sm:inline">Install</span>
                </button>
              )}
              <div className="pl-0.5">
                <SyncStatusBadge />
              </div>
            </div>
          </div>
        </div>
      </nav>
      <main className="px-2.5 py-2 sm:px-4 sm:py-3 lg:px-6 print:p-0">
        {activeTab === 'entry' && <DataEntryView />}
        {activeTab === 'results' && <ResultsView />}
      </main>
      <SyncPairingModal />
      <PWAInstallBanner />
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
      onClick={onClick}
      className={clsx(
        'flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg text-xs sm:text-sm font-extrabold transition-all duration-150 cursor-pointer border',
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
