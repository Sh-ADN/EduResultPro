import React from 'react';
import { Download, X, Share, PlusSquare, Smartphone, WifiOff } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useSyncState } from '../services/syncService';

export default function PWAInstallBanner() {
  const {
    shouldShowBanner,
    showIOSGuide,
    setShowIOSGuide,
    triggerInstall,
    dismissBanner,
    isOnline,
  } = usePWAInstall();
  const sync = useSyncState();

  return (
    <>
      {/* Subtle Offline Reassurance Toast (when offline and unpaired; paired offline is already shown in SyncStatusBadge) */}
      {!isOnline && !sync.workspace && (
        <div className="fixed bottom-16 left-3 right-3 sm:left-auto sm:right-4 sm:max-w-sm z-30 print:hidden pointer-events-none">
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-950/90 text-amber-100 border border-amber-700/80 shadow-lg backdrop-blur-md text-xs font-medium">
            <WifiOff size={15} className="text-amber-400 shrink-0" />
            <span>অফলাইন মোড • সব তথ্য আপনার ডিভাইসে সংরক্ষিত হচ্ছে</span>
          </div>
        </div>
      )}

      {/* Dismissible Bottom Install Banner */}
      {shouldShowBanner && (
        <div
          role="region"
          aria-label="Install ফলাফল বিবরণী App"
          className="fixed bottom-3 left-3 right-3 sm:left-auto sm:right-4 sm:w-[400px] z-40 print:hidden"
        >
          <div className="flex items-center justify-between gap-2.5 p-2.5 sm:p-3 rounded-2xl bg-slate-900/95 dark:bg-slate-800/95 text-white border border-slate-700/80 shadow-xl backdrop-blur-md">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center shrink-0 shadow-inner border border-blue-400/30">
                <Smartphone size={20} className="text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-white truncate">
                  ফলাফল বিবরণী অ্যাপ ইনস্টল করুন
                </p>
                <p className="text-[11px] text-slate-300 truncate">
                  অফলাইনে দ্রুত ব্যবহার ও অটো-সিঙ্ক সুবিধা পান
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={triggerInstall}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-[0.98] text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              >
                <Download size={14} className="shrink-0" />
                <span>Install</span>
              </button>
              <button
                type="button"
                onClick={dismissBanner}
                aria-label="Dismiss install banner"
                title="Dismiss"
                className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* iOS / iPadOS Safari "Add to Home Screen" Guide Modal */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 print:hidden">
          <div className="w-full max-w-md bg-white dark:bg-gray-900 rounded-t-3xl sm:rounded-2xl border border-gray-200 dark:border-gray-800 shadow-2xl p-5 animate-in slide-in-from-bottom duration-200">
            <div className="w-10 h-1.5 bg-gray-300 dark:bg-gray-700 rounded-full mx-auto mb-3 sm:hidden" />
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-white">
                  হোম স্ক্রিনে &ldquo;ফলাফল বিবরণী&rdquo; যোগ করুন
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  iPhone বা iPad-এ অফলাইন অ্যাপ হিসেবে ইনস্টল করতে নিচের ধাপ দুটি অনুসরণ করুন:
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close guide"
                className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 flex items-center justify-center cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-2.5 my-4 text-xs sm:text-sm text-gray-700 dark:text-gray-200">
              <div className="flex items-center gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-800/70 border border-gray-200/70 dark:border-gray-700/70">
                <div className="w-9 h-9 rounded-lg bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Share size={18} />
                </div>
                <div>
                  <span className="font-semibold">ধাপ ১:</span> Safari ব্রাউজারের নিচে{' '}
                  <span className="font-bold text-blue-600 dark:text-blue-400">Share</span> বাটনে ট্যাপ করুন।
                </div>
              </div>

              <div className="flex items-center gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-800/70 border border-gray-200/70 dark:border-gray-700/70">
                <div className="w-9 h-9 rounded-lg bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <PlusSquare size={18} />
                </div>
                <div>
                  <span className="font-semibold">ধাপ ২:</span> নিচে স্ক্রল করে{' '}
                  <span className="font-bold text-blue-600 dark:text-blue-400">
                    Add to Home Screen
                  </span>{' '}
                  ট্যাপ করে <span className="font-semibold">Add</span> চাপুন।
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm transition-colors cursor-pointer"
            >
              বুঝেছি (Got It)
            </button>
          </div>
        </div>
      )}
    </>
  );
}
