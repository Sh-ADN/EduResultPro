import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';
import { useSyncState } from '../services/syncService';
import {
  hasPendingLocalSaves,
  subscribePendingLocalSaves,
} from '../utils/pendingSaveTracker';

function isAnyInputFocused(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!active || active === document.body) return false;
  const tag = active.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return (active as HTMLElement).isContentEditable === true;
}

export default function PWAUpdateBanner() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const applyRequestedRef = useRef(false);
  const sync = useSyncState();
  const isCloudSyncPending =
    sync.status === 'pending' || sync.isRetryingSync || sync.uploadProgress !== null;
  const isCloudSyncPendingRef = useRef(isCloudSyncPending);
  isCloudSyncPendingRef.current = isCloudSyncPending;

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
    });
    updateSWRef.current = updateSW;
  }, []);

  const tryApplyUpdateIfSafe = useCallback(() => {
    if (!applyRequestedRef.current || !updateSWRef.current) return;
    if (
      isAnyInputFocused() ||
      hasPendingLocalSaves() ||
      isCloudSyncPendingRef.current
    ) {
      return;
    }
    applyRequestedRef.current = false;
    updateSWRef.current(true);
  }, []);

  useEffect(() => {
    if (!isApplying) return;

    const handleFocusOut = () => {
      // Allow blur handlers (e.g. StudentRow.onBlur) to schedule/start DB save before checking
      setTimeout(tryApplyUpdateIfSafe, 100);
    };

    const unsubscribeSaves = subscribePendingLocalSaves(() => {
      setTimeout(tryApplyUpdateIfSafe, 50);
    });

    window.addEventListener('focusout', handleFocusOut);
    const timer = setTimeout(tryApplyUpdateIfSafe, 100);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('focusout', handleFocusOut);
      unsubscribeSaves();
    };
  }, [isApplying, tryApplyUpdateIfSafe, isCloudSyncPending]);

  const handleUpdateClick = () => {
    if (!updateSWRef.current) return;
    // Blur any active input cleanly so its pending edit saves before reloading
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      const tag = document.activeElement.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        document.activeElement.isContentEditable
      ) {
        document.activeElement.blur();
      }
    }
    applyRequestedRef.current = true;
    setIsApplying(true);
  };

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-3 left-3 right-3 sm:left-auto sm:right-4 sm:w-auto z-50 print:hidden"
    >
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-blue-950/95 text-white border border-blue-700 shadow-xl backdrop-blur-md text-xs sm:text-sm font-bold">
        <button
          type="button"
          disabled={isApplying}
          onClick={handleUpdateClick}
          className="flex items-center gap-2 min-h-[40px] text-left hover:text-blue-200 transition-colors cursor-pointer disabled:opacity-75 py-1"
        >
          <RefreshCw
            size={15}
            className={isApplying ? 'shrink-0 animate-spin text-blue-300' : 'shrink-0 text-blue-300'}
          />
          <span>
            {isApplying
              ? 'সংরক্ষণ শেষ হলে আপডেট হচ্ছে...'
              : 'নতুন ভার্সন পাওয়া গেছে - আপডেট করুন'}
          </span>
        </button>
        {!isApplying && (
          <button
            type="button"
            onClick={() => setNeedRefresh(false)}
            aria-label="বন্ধ করুন"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-blue-200 hover:text-white hover:bg-blue-900 cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
