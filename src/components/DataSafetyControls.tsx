import React, { useState, useRef, useEffect } from 'react';
import {
  Download,
  Upload,
  AlertTriangle,
  CheckCircle2,
  X,
  Loader2,
  ShieldAlert,
  RefreshCw,
  FileJson,
  Lock,
  Trash2,
} from 'lucide-react';
import {
  downloadBackupJson,
  parseAndValidateBackup,
  restoreBackupData,
  type EduResultBackup,
  type BackupSummary,
} from '../utils/backup';
import {
  useSyncState,
  clearMySectionInCloud,
  resetMySectionWithCloudSync,
  triggerDirtySyncForMySection,
  extractSyncErrorMessage,
  clearAllLocalPhoneData,
} from '../services/syncService';
import { resetDatabase } from '../db';
import { clearStoredTopNames } from '../utils/topNames';
import { clearChangeLog } from '../utils/changeLog';

interface DataSafetyActionsProps {
  onShowResetModal?: () => void;
  showResetButton?: boolean;
  showClearPhoneButton?: boolean;
  compact?: boolean;
  onNotice?: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function DataSafetyButtons({
  onShowResetModal,
  showResetButton = false,
  showClearPhoneButton = true,
  compact = false,
  onNotice,
}: DataSafetyActionsProps) {
  const sync = useSyncState();
  const isPaired = Boolean(sync.workspace && sync.mySection);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isDownloading, setIsDownloading] = useState(false);
  const [restoreCandidate, setRestoreCandidate] = useState<{
    backup: EduResultBackup;
    summary: BackupSummary;
    fileName: string;
  } | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [localToast, setLocalToast] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const [isClearPhoneOpen, setIsClearPhoneOpen] = useState(false);
  const [clearPhoneBackupName, setClearPhoneBackupName] = useState<string | null>(null);
  const [clearPhoneBackupError, setClearPhoneBackupError] = useState<string | null>(null);

  const handleOpenClearPhone = async () => {
    setClearPhoneBackupName(null);
    setClearPhoneBackupError(null);
    setIsClearPhoneOpen(true);
    try {
      const { fileName } = await downloadBackupJson();
      setClearPhoneBackupName(fileName);
    } catch (err) {
      setClearPhoneBackupError(
        err instanceof Error ? err.message : 'স্বয়ংক্রিয় ব্যাকআপ ডাউনলোড ব্যর্থ হয়েছে।'
      );
    }
  };

  useEffect(() => {
    if (!localToast) return;
    const timer = setTimeout(() => setLocalToast(null), 5000);
    return () => clearTimeout(timer);
  }, [localToast]);

  const notify = (type: 'success' | 'error' | 'info', message: string) => {
    if (onNotice) {
      onNotice(type, message);
    } else {
      setLocalToast({ type, message });
    }
  };

  const handleDownloadBackup = async () => {
    setIsDownloading(true);
    try {
      const { fileName, summary } = await downloadBackupJson();
      notify(
        'success',
        `ব্যাকআপ ডাউনলোড হয়েছে (${fileName}) — মোট ${summary.nonEmptyTotal} জন শিক্ষার্থীর ডাটা।`
      );
    } catch (err) {
      console.error('Backup download failed:', err);
      notify('error', 'ব্যাকআপ ফাইল ডাউনলোড করতে সমস্যা হয়েছে।');
    } finally {
      setIsDownloading(false);
    }
  };

  const handlePickRestoreFile = () => {
    setRestoreError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset value immediately so choosing the same file again works on Android Chrome / PWA
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const { backup, summary } = parseAndValidateBackup(text);
      setRestoreError(null);
      setRestoreCandidate({ backup, summary, fileName: file.name });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'ব্যাকআপ ফাইলটি যাচাই করা যায়নি। অনুগ্রহ করে সঠিক JSON ফাইল নির্বাচন করুন।';
      setRestoreError(msg);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreCandidate) return;
    setIsRestoring(true);
    try {
      const { appliedSection, dirtyRowCount } = await restoreBackupData(
        restoreCandidate.backup,
        {
          mySection: isPaired ? sync.mySection : null,
        }
      );

      if (isPaired && sync.mySection) {
        // Upload restored rows via existing dirty-flag sync mechanism without blocking UI
        triggerDirtySyncForMySection();
      }

      setRestoreCandidate(null);
      if (appliedSection === 'BOTH') {
        notify('success', 'সম্পূর্ণ ব্যাকআপ সফলভাবে রিস্টোর করা হয়েছে!');
      } else {
        notify(
          'success',
          `Section ${appliedSection}-এর ডাটা রিস্টোর হয়েছে (${dirtyRowCount}টি রেকর্ড সিঙ্কের জন্য প্রস্তুত)। পার্টনারের শাখা অপরিবর্তিত রয়েছে।`
        );
      }
    } catch (err) {
      console.error('Restore failed:', err);
      setRestoreError(
        err instanceof Error ? err.message : 'রিস্টোর করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।'
      );
      setRestoreCandidate(null);
    } finally {
      setIsRestoring(false);
    }
  };

  const formattedDate = restoreCandidate
    ? (() => {
        const d = new Date(restoreCandidate.summary.exportedAt);
        return isNaN(d.getTime())
          ? restoreCandidate.summary.exportedAt
          : d.toLocaleString('bn-BD', {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });
      })()
    : '';

  return (
    <>
      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          disabled={isDownloading}
          onClick={handleDownloadBackup}
          className={`flex items-center gap-1.5 min-h-[40px] rounded-lg font-extrabold transition-colors cursor-pointer border-2 whitespace-nowrap ${
            compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-xs'
          } bg-slate-100 hover:bg-slate-200 text-slate-900 border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 dark:border-slate-600 disabled:opacity-60`}
          title="উভয় শাখা, সেটিংস ও শীর্ষ ৩ জনের নামসহ JSON ব্যাকআপ ডাউনলোড করুন"
        >
          {isDownloading ? (
            <Loader2 size={13} className="animate-spin shrink-0" />
          ) : (
            <Download size={13} className="shrink-0 text-blue-700 dark:text-blue-400" />
          )}
          <span>ব্যাকআপ ডাউনলোড</span>
        </button>

        <button
          type="button"
          onClick={handlePickRestoreFile}
          className={`flex items-center gap-1.5 min-h-[40px] rounded-lg font-extrabold transition-colors cursor-pointer border-2 whitespace-nowrap ${
            compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-xs'
          } bg-amber-50 hover:bg-amber-100 text-amber-950 border-amber-400 dark:bg-amber-950/60 dark:hover:bg-amber-900/70 dark:text-amber-100 dark:border-amber-700`}
          title="JSON ব্যাকআপ ফাইল থেকে নম্বর ও সেটিংস রিস্টোর করুন"
        >
          <Upload size={13} className="shrink-0 text-amber-700 dark:text-amber-300" />
          <span>ব্যাকআপ রিস্টোর</span>
        </button>

        {showResetButton && onShowResetModal && (
          <button
            type="button"
            onClick={onShowResetModal}
            className="flex items-center gap-1 min-h-[40px] px-3 py-1.5 text-xs font-extrabold text-red-700 bg-red-50 hover:bg-red-100 dark:text-red-300 dark:bg-red-950/50 dark:hover:bg-red-950/80 rounded-lg transition-colors cursor-pointer border-2 border-red-300 dark:border-red-700 whitespace-nowrap"
          >
            <AlertTriangle size={12} className="shrink-0" />
            <span>{isPaired ? `${sync.mySection === 'A' ? 'ক' : 'খ'} শাখা রিসেট` : 'সব রিসেট'}</span>
          </button>
        )}

        {showClearPhoneButton && (
          <button
            type="button"
            onClick={handleOpenClearPhone}
            className={`flex items-center gap-1.5 min-h-[40px] rounded-lg font-extrabold transition-colors cursor-pointer border-2 whitespace-nowrap ${
              compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-xs'
            } bg-rose-50 hover:bg-rose-100 text-rose-950 border-rose-300 dark:bg-rose-950/60 dark:hover:bg-rose-900/70 dark:text-rose-100 dark:border-rose-700`}
            title="এই ফোন থেকে সব লোকাল ডেটা মুছুন (স্বয়ংক্রিয় ব্যাকআপ সহ)"
          >
            <Trash2 size={13} className="shrink-0 text-rose-700 dark:text-rose-400" />
            <span>এই ফোন থেকে সব ডেটা মুছুন</span>
          </button>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json,text/json"
          onChange={handleFileChange}
          className="hidden"
          aria-hidden="true"
        />
      </div>

      {/* Invalid Backup File Validation Error Modal */}
      {restoreError && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 shadow-2xl border-2 border-red-500">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 flex items-center justify-center shrink-0 border-2 border-red-300 dark:border-red-700">
                  <ShieldAlert size={20} />
                </div>
                <h4 className="text-base font-black text-red-900 dark:text-red-200">
                  ব্যাকআপ ফাইল ত্রুটিপূর্ণ
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setRestoreError(null)}
                aria-label="বন্ধ করুন"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mb-4 leading-relaxed">
              {restoreError}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestoreError(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-black bg-slate-200 hover:bg-slate-300 text-slate-900 dark:bg-slate-700 dark:text-white cursor-pointer"
              >
                বন্ধ করুন
              </button>
              <button
                type="button"
                onClick={() => {
                  setRestoreError(null);
                  handlePickRestoreFile();
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              >
                অন্য ফাইল বাছুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Restore Backup Summary & Confirmation Modal */}
      {restoreCandidate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-modal-title"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border-2 border-amber-500">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0 border-2 border-amber-400 dark:border-amber-700">
                  <FileJson size={20} />
                </div>
                <div>
                  <span className="text-xs font-black px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                    ব্যাকআপ রিস্টোর
                  </span>
                  <h4
                    id="restore-modal-title"
                    className="text-base sm:text-lg font-black text-slate-950 dark:text-white mt-0.5"
                  >
                    ব্যাকআপ রিস্টোর নিশ্চিতকরণ
                  </h4>
                </div>
              </div>
              <button
                type="button"
                disabled={isRestoring}
                onClick={() => setRestoreCandidate(null)}
                aria-label="বন্ধ করুন"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/80 border-2 border-slate-300 dark:border-slate-700 rounded-xl p-3.5 space-y-2 mb-4 text-xs sm:text-sm">
              <div className="flex justify-between gap-2">
                <span className="font-bold text-slate-600 dark:text-slate-300">ফাইল:</span>
                <span className="font-black text-slate-950 dark:text-white truncate max-w-[230px]">
                  {restoreCandidate.fileName}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-bold text-slate-600 dark:text-slate-300">শ্রেণি ও পরীক্ষা:</span>
                <span className="font-black text-blue-800 dark:text-blue-300 text-right">
                  {restoreCandidate.summary.className} শ্রেণি · {restoreCandidate.summary.examType || 'প্রযোজ্য নয়'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-bold text-slate-600 dark:text-slate-300">তারিখ:</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  {formattedDate}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-300 dark:border-slate-600 grid grid-cols-3 gap-1.5 text-center">
                <div className="bg-white dark:bg-slate-900 rounded-lg p-1.5 border border-slate-300 dark:border-slate-600">
                  <div className="text-xs font-bold text-slate-600 dark:text-slate-300">মোট ডাটা</div>
                  <div className="text-sm font-black text-slate-950 dark:text-white">
                    {restoreCandidate.summary.nonEmptyTotal} জন
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 rounded-lg p-1.5 border border-slate-300 dark:border-slate-600">
                  <div className="text-xs font-bold text-slate-600 dark:text-slate-300">শাখা ক</div>
                  <div className="text-sm font-black text-emerald-700 dark:text-emerald-400">
                    {restoreCandidate.summary.nonEmptySectionA} জন
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 rounded-lg p-1.5 border border-slate-300 dark:border-slate-600">
                  <div className="text-xs font-bold text-slate-600 dark:text-slate-300">শাখা খ</div>
                  <div className="text-sm font-black text-sky-700 dark:text-sky-400">
                    {restoreCandidate.summary.nonEmptySectionB} জন
                  </div>
                </div>
              </div>
            </div>

            {isPaired && sync.mySection ? (
              <div className="mb-4 p-3 rounded-xl bg-blue-50 dark:bg-blue-950/60 border-2 border-blue-400 dark:border-blue-700 text-xs font-bold text-blue-950 dark:text-blue-100 flex items-start gap-2">
                <Lock size={15} className="shrink-0 mt-0.5 text-blue-700 dark:text-blue-300" />
                <span>
                  <strong>যুগল মোড সক্রিয়:</strong> কেবল আপনার নির্ধারিত{' '}
                  <strong>শাখা {sync.mySection === 'A' ? 'ক' : 'খ'}</strong> রিস্টোর হবে এবং ক্লাউডে সিঙ্ক হবে।
                  সহকর্মীর শাখার কোনো ডাটা পরিবর্তন করা হবে না।
                </span>
              </div>
            ) : (
              <div className="mb-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border-2 border-amber-400 dark:border-amber-700 text-xs font-bold text-amber-950 dark:text-amber-100 flex items-start gap-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
                <span>
                  রিস্টোর করলে এই ডিভাইসের বর্তমান লোকাল নম্বর, সেটিংস এবং শীর্ষ শিক্ষার্থীদের নাম
                  ব্যাকআপ ফাইলের ডাটা দিয়ে প্রতিস্থাপিত হবে।
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isRestoring}
                onClick={() => setRestoreCandidate(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 cursor-pointer disabled:opacity-50"
              >
                বাতিল করুন
              </button>
              <button
                type="button"
                disabled={isRestoring}
                onClick={handleConfirmRestore}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-black text-white bg-amber-600 hover:bg-amber-700 cursor-pointer shadow-xs disabled:opacity-60"
              >
                {isRestoring ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>রিস্টোর হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <Upload size={15} />
                    <span>হ্যাঁ, রিস্টোর করুন</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Standalone Toast (when caller doesn't provide onNotice) */}
      {!onNotice && localToast && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 max-w-sm">
          <div
            className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border-2 text-xs sm:text-sm font-bold ${
              localToast.type === 'success'
                ? 'bg-emerald-950 text-emerald-50 border-emerald-500'
                : localToast.type === 'error'
                ? 'bg-red-950 text-red-50 border-red-500'
                : 'bg-slate-900 text-slate-50 border-slate-600'
            }`}
          >
            {localToast.type === 'success' ? (
              <CheckCircle2 size={17} className="text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle size={17} className="text-amber-400 shrink-0" />
            )}
            <span className="flex-1 leading-snug">{localToast.message}</span>
            <button
              type="button"
              onClick={() => setLocalToast(null)}
              aria-label="বার্তা বন্ধ করুন"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Clear All Phone Data Modal */}
      <ClearPhoneDataModal
        isOpen={isClearPhoneOpen}
        onClose={() => setIsClearPhoneOpen(false)}
        onCompleted={() => {
          notify('success', 'এই ফোনের সকল লোকাল ডেটা সফলভাবে মুছে ফেলা হয়েছে।');
        }}
        autoBackupFileName={clearPhoneBackupName}
        autoBackupError={clearPhoneBackupError}
      />
    </>
  );
}

interface ResetConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onResetCompleted: () => void;
  autoBackupFileName: string | null;
  autoBackupError: string | null;
}

export function ResetConfirmationModal({
  isOpen,
  onClose,
  onResetCompleted,
  autoBackupFileName,
  autoBackupError,
}: ResetConfirmationModalProps) {
  const sync = useSyncState();
  const isPaired = Boolean(sync.workspace && sync.mySection);

  const [confirmText, setConfirmText] = useState('');
  const [isResetting, setIsResetting] = useState(false);
  const [cloudResetError, setCloudResetError] = useState<string | null>(null);
  const [localClearedDueToCloudFailure, setLocalClearedDueToCloudFailure] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setConfirmText('');
      setCloudResetError(null);
      setLocalClearedDueToCloudFailure(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const trimmed = confirmText.trim();
  const isConfirmedPhrase = trimmed.toUpperCase() === 'RESET' || trimmed === 'মুছুন';

  const handleManualDownloadBackup = async () => {
    try {
      await downloadBackupJson();
    } catch (err) {
      console.error('Manual backup download error:', err);
    }
  };

  const handleExecuteReset = async () => {
    if (!isConfirmedPhrase) return;
    setIsResetting(true);
    setCloudResetError(null);

    try {
      if (isPaired && sync.mySection) {
        await resetMySectionWithCloudSync(sync.mySection);
        await clearChangeLog();
        clearStoredTopNames({ mySection: sync.mySection });
      } else {
        await resetDatabase();
        clearStoredTopNames({ mySection: null });
      }
      window.dispatchEvent(new CustomEvent('eduresult-backup-restored'));
      onResetCompleted();
      onClose();
    } catch (err) {
      // Local data was already cleared before cloud failure; also clear changeLog & top-3 names locally
      await clearChangeLog().catch(() => {});
      clearStoredTopNames({ mySection: isPaired ? sync.mySection : null });
      window.dispatchEvent(new CustomEvent('eduresult-backup-restored'));
      const msg = extractSyncErrorMessage(
        err,
        'ক্লাউড থেকে ডাটা মুছা যায়নি। আপনার ইন্টারনেট সংযোগ পরীক্ষা করুন।'
      );
      setLocalClearedDueToCloudFailure(true);
      setCloudResetError(msg);
    } finally {
      setIsResetting(false);
    }
  };

  const handleRetryCloudClear = async () => {
    if (!isPaired || !sync.mySection) return;
    setIsResetting(true);
    setCloudResetError(null);
    try {
      await clearMySectionInCloud(sync.mySection);
      onResetCompleted();
      onClose();
    } catch (err) {
      const msg = extractSyncErrorMessage(
        err,
        'পুনরায় ক্লাউড থেকে ডাটা মুছতে ব্যর্থ হয়েছে।'
      );
      setCloudResetError(msg);
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-confirm-title"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border-2 border-red-500">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 flex items-center justify-center shrink-0 border-2 border-red-400 dark:border-red-700">
              <AlertTriangle size={20} />
            </div>
            <div>
              <span className="text-xs font-black px-2 py-0.5 rounded bg-red-100 dark:bg-red-950 text-red-900 dark:text-red-200 border border-red-300 dark:border-red-700">
                {isPaired ? `${sync.mySection === 'A' ? 'ক' : 'খ'} শাখা রিসেট` : 'সব তথ্য রিসেট'}
              </span>
              <h4
                id="reset-confirm-title"
                className="text-base sm:text-lg font-black text-slate-950 dark:text-white mt-0.5"
              >
                {isPaired
                  ? `শাখা ${sync.mySection === 'A' ? 'ক' : 'খ'}-এর সব ডাটা মুছবেন?`
                  : 'সকল শিক্ষার্থীর ডাটা মুছবেন?'}
              </h4>
            </div>
          </div>
          <button
            type="button"
            disabled={isResetting}
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="বন্ধ করুন"
          >
            <X size={18} />
          </button>
        </div>

        {/* Automatic Backup Status Banner */}
        <div
          className={`mb-4 p-3 rounded-xl border-2 text-xs font-bold flex flex-col gap-1.5 ${
            autoBackupError
              ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 text-amber-950 dark:text-amber-100'
              : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 text-emerald-950 dark:text-emerald-100'
          }`}
        >
          <div className="flex items-center gap-2">
            {autoBackupError ? (
              <AlertTriangle size={15} className="shrink-0 text-amber-700 dark:text-amber-300" />
            ) : (
              <CheckCircle2 size={15} className="shrink-0 text-emerald-700 dark:text-emerald-300" />
            )}
            <span>
              {autoBackupError
                ? 'স্বয়ংক্রিয় ব্যাকআপ ডাউনলোড হতে পারেনি।'
                : `স্বয়ংক্রিয়ভাবে ব্যাকআপ ডাউনলোড হয়েছে${
                    autoBackupFileName ? `: ${autoBackupFileName}` : '।'
                  }`}
            </span>
          </div>
          <button
            type="button"
            onClick={handleManualDownloadBackup}
            className="self-start min-h-[40px] px-1 text-xs font-black underline text-blue-700 dark:text-blue-300 hover:text-blue-900 cursor-pointer flex items-center gap-1"
          >
            <Download size={13} />
            <span>পুনরায় ব্যাকআপ ডাউনলোড করুন</span>
          </button>
        </div>

        {/* Cloud Clear Error State (Do NOT report success!) */}
        {cloudResetError ? (
          <div className="space-y-3">
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/70 border-2 border-red-500 text-red-950 dark:text-red-100 text-xs sm:text-sm font-bold space-y-1.5">
              <div className="flex items-center gap-1.5 font-black text-red-800 dark:text-red-300">
                <ShieldAlert size={16} className="shrink-0" />
                <span>ক্লাউড ডাটা মুছতে ব্যর্থ হয়েছে!</span>
              </div>
              <p className="leading-snug">{cloudResetError}</p>
              {localClearedDueToCloudFailure && (
                <p className="text-xs text-red-900 dark:text-red-200 pt-1 border-t border-red-300 dark:border-red-800">
                  আপনার এই ডিভাইসের (লোকাল) ডাটা মুছে ফেলা হয়েছে এবং পরবর্তী সিঙ্কেও পুরোনো ক্লাউড
                  ডাটা ফিরে আসবে না। অনলাইনে এসে নিচের বাটনে চাপ দিয়ে ক্লাউড থেকেও মুছে ফেলুন।
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isResetting}
                onClick={onClose}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-900 dark:bg-slate-700 dark:text-white cursor-pointer"
              >
                বন্ধ করুন
              </button>
              <button
                type="button"
                disabled={isResetting}
                onClick={handleRetryCloudClear}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl text-xs font-black bg-red-600 hover:bg-red-700 text-white cursor-pointer disabled:opacity-60"
              >
                {isResetting ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>চেষ্টা করা হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw size={14} />
                    <span>পুনরায় ক্লাউড রিসেট করুন</span>
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 mb-3 leading-relaxed">
              {isPaired
                ? `নিশ্চিত করলে শাখা ${sync.mySection === 'A' ? 'ক' : 'খ'}-এর সব শিক্ষার্থীর নম্বর লোকাল ও ক্লাউড থেকে মুছে যাবে। (সহকর্মীর শাখা অক্ষুণ্ণ থাকবে।)`
                : 'নিশ্চিত করলে শাখা ক ও শাখা খ—উভয় শাখার সব শিক্ষার্থীর নম্বর মুছে যাবে।'}
            </p>

            <div className="mb-4">
              <label
                htmlFor="reset-confirm-input"
                className="block text-xs font-black text-slate-900 dark:text-slate-100 mb-1.5"
              >
                নিশ্চিত করতে নিচে <span className="text-red-700 dark:text-red-400">RESET</span> অথবা{' '}
                <span className="text-red-700 dark:text-red-400">মুছুন</span> লিখুন:
              </label>
              <input
                id="reset-confirm-input"
                type="text"
                autoFocus
                disabled={isResetting}
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="RESET অথবা মুছুন"
                className="w-full h-10 px-3 rounded-lg border-2 border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-950 dark:text-white text-sm font-black focus:border-red-600"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isResetting}
                onClick={onClose}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 cursor-pointer disabled:opacity-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={!isConfirmedPhrase || isResetting}
                onClick={handleExecuteReset}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-black text-white bg-red-600 hover:bg-red-700 cursor-pointer shadow-xs disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isResetting ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>মুছে ফেলা হচ্ছে...</span>
                  </>
                ) : (
                  <span>হ্যাঁ, সব মুছুন</span>
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export interface ClearPhoneDataModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCompleted?: () => void;
  autoBackupFileName: string | null;
  autoBackupError: string | null;
}

export function ClearPhoneDataModal({
  isOpen,
  onClose,
  onCompleted,
  autoBackupFileName,
  autoBackupError,
}: ClearPhoneDataModalProps) {
  const [confirmText, setConfirmText] = useState('');
  const [isClearing, setIsClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setConfirmText('');
      setClearError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const trimmed = confirmText.trim();
  const isConfirmedPhrase = trimmed.toUpperCase() === 'RESET' || trimmed === 'মুছুন';

  const handleManualDownloadBackup = async () => {
    try {
      await downloadBackupJson();
    } catch (err) {
      console.error('Manual backup download error:', err);
    }
  };

  const handleExecuteClearPhone = async () => {
    if (!isConfirmedPhrase) return;
    setIsClearing(true);
    setClearError(null);

    try {
      await clearAllLocalPhoneData();
      onCompleted?.();
      onClose();
    } catch (err) {
      console.error('Clear phone data failed:', err);
      const msg = extractSyncErrorMessage(
        err,
        'ফোন থেকে ডেটা মুছতে ব্যর্থ হয়েছে।'
      );
      setClearError(msg);
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clear-phone-title"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border-2 border-red-600">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 flex items-center justify-center shrink-0 border-2 border-red-400 dark:border-red-700">
              <AlertTriangle size={20} />
            </div>
            <div>
              <span className="text-xs font-black px-2 py-0.5 rounded bg-red-100 dark:bg-red-950 text-red-900 dark:text-red-200 border border-red-300 dark:border-red-700">
                ফোনের ডেটা মুছুন
              </span>
              <h4
                id="clear-phone-title"
                className="text-base sm:text-lg font-black text-slate-950 dark:text-white mt-0.5"
              >
                এই ফোন থেকে সব ডেটা মুছবেন?
              </h4>
            </div>
          </div>
          <button
            type="button"
            disabled={isClearing}
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="বন্ধ করুন"
          >
            <X size={18} />
          </button>
        </div>

        {/* Automatic Backup Status Banner */}
        <div
          className={`mb-4 p-3 rounded-xl border-2 text-xs font-bold flex flex-col gap-1.5 ${
            autoBackupError
              ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 text-amber-950 dark:text-amber-100'
              : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 text-emerald-950 dark:text-emerald-100'
          }`}
        >
          <div className="flex items-center gap-2">
            {autoBackupError ? (
              <AlertTriangle size={15} className="shrink-0 text-amber-700 dark:text-amber-300" />
            ) : (
              <CheckCircle2 size={15} className="shrink-0 text-emerald-700 dark:text-emerald-300" />
            )}
            <span>
              {autoBackupError
                ? 'স্বয়ংক্রিয় ব্যাকআপ ডাউনলোড হতে পারেনি।'
                : `স্বয়ংক্রিয়ভাবে ব্যাকআপ ডাউনলোড হয়েছে${
                    autoBackupFileName ? `: ${autoBackupFileName}` : '।'
                  }`}
            </span>
          </div>
          <button
            type="button"
            onClick={handleManualDownloadBackup}
            className="self-start min-h-[40px] px-1 text-xs font-black underline text-blue-700 dark:text-blue-300 hover:text-blue-900 cursor-pointer flex items-center gap-1"
          >
            <Download size={13} />
            <span>পুনরায় ব্যাকআপ ডাউনলোড করুন</span>
          </button>
        </div>

        {clearError && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 dark:bg-red-950/70 border-2 border-red-500 text-red-950 dark:text-red-100 text-xs font-bold">
            {clearError}
          </div>
        )}

        <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 mb-3 leading-relaxed">
          এই অপশনটি নিশ্চিত করলে <strong>এই ডিভাইসের (লোকাল)</strong> শাখা ক এবং শাখা খ—উভয় শাখার সকল শিক্ষার্থীর নম্বর,
          নোট ও সংরক্ষিত তথ্য সম্পূর্ণ মুছে যাবে।
        </p>

        <div className="mb-4">
          <label
            htmlFor="clear-phone-confirm-input"
            className="block text-xs font-black text-slate-900 dark:text-slate-100 mb-1.5"
          >
            নিশ্চিত করতে নিচে <span className="text-red-700 dark:text-red-400">RESET</span> অথবা{' '}
            <span className="text-red-700 dark:text-red-400">মুছুন</span> লিখুন:
          </label>
          <input
            id="clear-phone-confirm-input"
            type="text"
            autoFocus
            disabled={isClearing}
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="RESET অথবা মুছুন"
            className="w-full h-10 px-3 rounded-lg border-2 border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-950 dark:text-white text-sm font-black focus:border-red-600"
          />
        </div>

        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isClearing}
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 cursor-pointer disabled:opacity-50"
          >
            বাতিল
          </button>
          <button
            type="button"
            disabled={!isConfirmedPhrase || isClearing}
            onClick={handleExecuteClearPhone}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-black text-white bg-red-600 hover:bg-red-700 cursor-pointer shadow-xs disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isClearing ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                <span>মুছে ফেলা হচ্ছে...</span>
              </>
            ) : (
              <span>হ্যাঁ, এই ফোন থেকে সব মুছুন</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

