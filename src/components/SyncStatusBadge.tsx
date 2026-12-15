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
import { useSyncState, setSyncModalOpen } from '../services/syncService';
import { getBengaliSection } from '../utils/bengali';

export default function SyncStatusBadge() {
  const sync = useSyncState();

  const isPaired = Boolean(sync.workspace && sync.mySection);

  if (!isPaired) {
    return (
      <button
        type="button"
        onClick={() => setSyncModalOpen(true)}
        className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800/80 transition-all cursor-pointer shadow-2xs"
        title="Sign in and pair with the other section teacher"
      >
        <Users size={16} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
        <span>Pair &amp; Sync</span>
        {sync.user && (
          <span className="w-2 h-2 rounded-full bg-indigo-500" title="Signed in" />
        )}
      </button>
    );
  }

  const mySec = sync.mySection!;
  const partnerName = sync.partnerMember?.displayName;

  return (
    <button
      type="button"
      onClick={() => setSyncModalOpen(true)}
      className={clsx(
        'flex items-center gap-2.5 px-3 py-1.5 rounded-xl text-xs sm:text-sm font-medium border transition-all cursor-pointer shadow-2xs',
        sync.status === 'synced' &&
          'bg-emerald-50/90 text-emerald-900 border-emerald-200 hover:bg-emerald-100/80 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800/80',
        sync.status === 'pending' &&
          'bg-blue-50/90 text-blue-900 border-blue-200 hover:bg-blue-100/80 dark:bg-blue-950/40 dark:text-blue-200 dark:border-blue-800/80',
        sync.status === 'offline' &&
          'bg-amber-50/90 text-amber-900 border-amber-300 hover:bg-amber-100/80 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800/80',
        (sync.status === 'connecting' || sync.status === 'error') &&
          'bg-gray-100 text-gray-800 border-gray-300 dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700'
      )}
      title="Click to view workspace details, pair code, or unpair"
    >
      {/* Assigned Section Pill */}
      <span className="px-2 py-0.5 rounded-md font-bold text-xs bg-white/90 dark:bg-gray-900/80 text-gray-900 dark:text-white border border-black/10 dark:border-white/10">
        Sec {mySec} ({getBengaliSection(mySec)})
      </span>

      {/* Partner Name, Partner Left Alert, or Pair Code */}
      {sync.partnerLeft ? (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 font-bold text-xs border border-amber-300 dark:border-amber-700">
          <AlertCircle size={13} className="shrink-0" />
          <span>Partner left. Tap Regenerate Code</span>
        </span>
      ) : (
        <span className="hidden md:inline-block truncate max-w-[150px] text-xs opacity-90">
          {partnerName ? (
            <>Partner: {partnerName}</>
          ) : (
            <>Code: {sync.workspace?.pairCode}</>
          )}
        </span>
      )}

      {/* Sync Connection Status Icon & Text */}
      <span className="flex items-center gap-1 font-semibold shrink-0">
        {sync.status === 'synced' && (
          <>
            <CheckCircle2 size={15} className="text-emerald-600 dark:text-emerald-400" />
            <span>Synced</span>
          </>
        )}
        {sync.status === 'pending' && (
          <>
            <RefreshCw size={14} className="text-blue-600 dark:text-blue-400 animate-spin" />
            <span>
              {sync.uploadProgress
                ? `Syncing ${sync.uploadProgress.uploaded}/${sync.uploadProgress.total}`
                : 'Pending'}
            </span>
          </>
        )}
        {sync.status === 'offline' && (
          <>
            <CloudOff size={15} className="text-amber-600 dark:text-amber-400" />
            <span>
              Offline{sync.pendingCount > 0 ? ` (${sync.pendingCount} saved)` : ' • Auto-sync'}
            </span>
          </>
        )}
        {sync.status === 'connecting' && (
          <>
            <Cloud size={15} className="animate-pulse" />
            <span>Connecting</span>
          </>
        )}
        {sync.status === 'error' && (
          <>
            <AlertCircle size={15} className="text-rose-600 dark:text-rose-400" />
            <span>Sync Error</span>
          </>
        )}
      </span>
    </button>
  );
}
