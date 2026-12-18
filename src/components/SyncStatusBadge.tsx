import React from 'react';
import {
  Cloud,
  CloudOff,
  RefreshCw,
  CheckCircle2,
  Users,
  AlertCircle,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  useSyncState,
  setSyncModalOpen,
  retryCloudSync,
} from '../services/syncService';
import { getBengaliSection, toBengaliNum } from '../utils/bengali';

export default function SyncStatusBadge() {
  const sync = useSyncState();

  const isPaired = Boolean(sync.workspace && sync.mySection);

  if (!isPaired) {
    return (
      <button
        type="button"
        onClick={() => setSyncModalOpen(true)}
        className="flex items-center gap-2 min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-bold bg-indigo-50 text-indigo-800 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800/80 transition-all cursor-pointer shadow-2xs"
        title="অন্য শাখার শিক্ষকের সাথে সিঙ্ক করতে সাইন-ইন ও পেয়ার করুন"
      >
        <Users size={16} className="text-indigo-700 dark:text-indigo-300 shrink-0" />
        <span>পেয়ার ও সিঙ্ক</span>
        {sync.user && (
          <span className="w-2 h-2 rounded-full bg-indigo-600" title="সাইন-ইন করা আছে" />
        )}
      </button>
    );
  }

  const mySec = sync.mySection!;
  const partnerName = sync.partnerMember?.displayName;
  const hasUnsent = sync.pendingCount > 0;
  const hasError = Boolean(sync.errorMessage) || sync.status === 'error';
  const showRetryButton =
    hasError || sync.pendingCloudReset || (hasUnsent && sync.status !== 'offline');

  return (
    <div className="flex items-center gap-1.5 flex-wrap justify-end">
      <button
        type="button"
        onClick={() => setSyncModalOpen(true)}
        className={clsx(
          'flex items-center gap-2 min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs sm:text-sm font-medium border transition-all cursor-pointer shadow-2xs',
          hasError &&
            'bg-rose-50/95 text-rose-950 border-rose-300 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-100 dark:border-rose-700',
          !hasError &&
            sync.status === 'synced' &&
            'bg-emerald-50/90 text-emerald-900 border-emerald-200 hover:bg-emerald-100/80 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800/80',
          !hasError &&
            sync.status === 'pending' &&
            'bg-blue-50/90 text-blue-900 border-blue-200 hover:bg-blue-100/80 dark:bg-blue-950/40 dark:text-blue-200 dark:border-blue-800/80',
          !hasError &&
            sync.status === 'offline' &&
            'bg-amber-50/90 text-amber-900 border-amber-300 hover:bg-amber-100/80 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800/80',
          !hasError &&
            sync.status === 'connecting' &&
            'bg-gray-100 text-gray-800 border-gray-300 dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700'
        )}
        title={
          sync.errorMessage
            ? sync.errorMessage
            : 'ওয়ার্কস্পেসের তথ্য, পেয়ার কোড দেখতে বা আনপেয়ার করতে ট্যাপ করুন'
        }
      >
        {/* Assigned Section Pill */}
        <span className="px-2 py-0.5 rounded-md font-bold text-xs bg-white/90 dark:bg-gray-900/80 text-gray-900 dark:text-white border border-black/10 dark:border-white/10">
          {getBengaliSection(mySec)} শাখা
        </span>

        {/* Partner Name, Partner Left Alert, or Pair Code */}
        {sync.partnerLeft ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/80 text-amber-900 dark:text-amber-300 font-bold text-xs border border-amber-300 dark:border-amber-700">
            <AlertCircle size={13} className="shrink-0" />
            <span>সহকর্মী নেই</span>
          </span>
        ) : (
          <span className="hidden md:inline-block truncate max-w-[140px] text-xs opacity-90">
            {partnerName ? (
              <>সহকর্মী: {partnerName}</>
            ) : (
              <>কোড: {sync.workspace?.pairCode}</>
            )}
          </span>
        )}

        {/* Sync Connection Status Icon, Unsent Record Count & Bengali Error */}
        <span className="flex items-center gap-1.5 font-semibold shrink-0">
          {hasError ? (
            <>
              <AlertCircle size={15} className="text-rose-600 dark:text-rose-400 shrink-0" />
              <span className="max-w-[180px] sm:max-w-[260px] truncate font-bold">
                {hasUnsent ? `অপাঠানো: ${toBengaliNum(sync.pendingCount)}টি • ` : ''}
                {sync.errorMessage || 'ক্লাউড সিঙ্ক ব্যর্থ হয়েছে'}
              </span>
            </>
          ) : sync.status === 'synced' ? (
            <>
              <CheckCircle2 size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>সিঙ্ক সম্পন্ন</span>
            </>
          ) : sync.status === 'pending' ? (
            <>
              <RefreshCw size={14} className="text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
              <span>
                {sync.uploadProgress
                  ? `আপলোড ${toBengaliNum(sync.uploadProgress.uploaded)}/${toBengaliNum(sync.uploadProgress.total)}`
                  : hasUnsent
                  ? `অপাঠানো: ${toBengaliNum(sync.pendingCount)}টি`
                  : 'সিঙ্ক হচ্ছে'}
              </span>
            </>
          ) : sync.status === 'offline' ? (
            <>
              <CloudOff size={15} className="text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                অফলাইন{hasUnsent ? ` (${toBengaliNum(sync.pendingCount)}টি বাকি)` : ''}
              </span>
            </>
          ) : (
            <>
              <Cloud size={15} className="animate-pulse shrink-0" />
              <span>সংযুক্ত হচ্ছে...</span>
            </>
          )}
        </span>
      </button>

      {showRetryButton && (
        <button
          type="button"
          disabled={sync.isRetryingSync}
          onClick={() => retryCloudSync()}
          className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white shadow-2xs transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          title="ক্লাউডে পাঠাতে আবার চেষ্টা করুন"
        >
          <RefreshCw
            size={12}
            className={clsx('shrink-0', sync.isRetryingSync && 'animate-spin')}
          />
          <span>আবার চেষ্টা করুন</span>
        </button>
      )}
    </div>
  );
}
