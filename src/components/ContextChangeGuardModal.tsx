import React, { useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Download,
  Loader2,
  X,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { useSyncState } from '../services/syncService';
import { downloadBackupJson } from '../utils/backup';
import {
  applyNewContextAfterClearing,
  buildSnapshotName,
  saveCurrentSnapshot,
} from '../utils/snapshots';

export interface PendingContextChange {
  currentClassName: string;
  currentExamType: string;
  currentExamYear: string;
  nextClassName: string;
  nextExamType: string;
  nextExamYear: string;
}

interface ContextChangeGuardModalProps {
  pendingChange: PendingContextChange | null;
  onCancel: () => void;
  onCompleted: (result: {
    mode: 'snapshot' | 'fresh';
    nextClassName: string;
    nextExamType: string;
    nextExamYear: string;
    backupFileName?: string;
    snapshotName?: string;
    cloudClearError?: string | null;
  }) => void;
}

export default function ContextChangeGuardModal({
  pendingChange,
  onCancel,
  onCompleted,
}: ContextChangeGuardModalProps) {
  const sync = useSyncState();
  const isPaired = Boolean(sync.workspace && sync.mySection);
  const mySection = isPaired ? sync.mySection : null;

  const [busyAction, setBusyAction] = useState<'snapshot' | 'fresh' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!pendingChange) return null;

  const currentLabel = buildSnapshotName(
    pendingChange.currentClassName,
    pendingChange.currentExamType,
    pendingChange.currentExamYear
  );
  const nextLabel = buildSnapshotName(
    pendingChange.nextClassName,
    pendingChange.nextExamType,
    pendingChange.nextExamYear
  );

  const handleSaveSnapshotFirst = async () => {
    setBusyAction('snapshot');
    setErrorMsg(null);
    try {
      const { snapshot } = await saveCurrentSnapshot({ mySection });
      const { cloudClearError } = await applyNewContextAfterClearing({
        mySection,
        nextClassName: pendingChange.nextClassName,
        nextExamType: pendingChange.nextExamType,
        nextExamYear: pendingChange.nextExamYear,
      });

      onCompleted({
        mode: 'snapshot',
        nextClassName: pendingChange.nextClassName,
        nextExamType: pendingChange.nextExamType,
        nextExamYear: pendingChange.nextExamYear,
        snapshotName: snapshot.name,
        cloudClearError,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'স্ন্যাপশট সেভ করতে সমস্যা হয়েছে।'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleStartFresh = async () => {
    setBusyAction('fresh');
    setErrorMsg(null);
    try {
      const { fileName } = await downloadBackupJson();
      const { cloudClearError } = await applyNewContextAfterClearing({
        mySection,
        nextClassName: pendingChange.nextClassName,
        nextExamType: pendingChange.nextExamType,
        nextExamYear: pendingChange.nextExamYear,
      });

      onCompleted({
        mode: 'fresh',
        nextClassName: pendingChange.nextClassName,
        nextExamType: pendingChange.nextExamType,
        nextExamYear: pendingChange.nextExamYear,
        backupFileName: fileName,
        cloudClearError,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'ব্যাকআপ ডাউনলোড বা ডাটা রিসেট করতে সমস্যা হয়েছে।'
      );
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="context-guard-title"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border-2 border-amber-500">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0 border-2 border-amber-400 dark:border-amber-700">
              <AlertTriangle size={20} />
            </div>
            <div>
              <span className="text-xs font-black px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                ডেটা সুরক্ষা
              </span>
              <h4
                id="context-guard-title"
                className="text-base sm:text-lg font-black text-slate-950 dark:text-white mt-0.5 leading-snug"
              >
                বর্তমান তালিকায় নম্বর এন্ট্রি করা আছে!
              </h4>
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onCancel}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="বাতিল করুন"
          >
            <X size={18} />
          </button>
        </div>

        {/* Context transition pill */}
        <div className="bg-slate-50 dark:bg-slate-800/80 border-2 border-slate-300 dark:border-slate-700 rounded-xl p-3 mb-3 space-y-1.5 text-xs">
          <div>
            <span className="font-bold text-slate-600 dark:text-slate-300">বর্তমান ডাটা:</span>
            <p className="font-black text-slate-950 dark:text-white">{currentLabel}</p>
          </div>
          <div className="flex items-center gap-1.5 text-blue-700 dark:text-blue-300 pt-1 border-t border-slate-300 dark:border-slate-600">
            <ArrowRight size={14} className="shrink-0" />
            <div>
              <span className="font-bold text-slate-600 dark:text-slate-300 mr-1">পরিবর্তন করে হচ্ছে:</span>
              <span className="font-black">{nextLabel}</span>
            </div>
          </div>
        </div>

        <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 mb-3 leading-relaxed">
          এক শ্রেণি বা পরীক্ষার নম্বর ভুলবশত অন্য শ্রেণি/পরীক্ষার নামে লেবেল হওয়া এড়াতে নিচের একটি অপশন
          বেছে নিন:
        </p>

        {isPaired && sync.mySection && (
          <div className="mb-3 p-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-400 dark:border-blue-700 text-xs font-bold text-blue-950 dark:text-blue-100 flex items-start gap-1.5">
            <Lock size={14} className="shrink-0 mt-0.5 text-blue-700 dark:text-blue-300" />
            <span>
              যুগল মোড: স্ন্যাপশট ও রিসেট কেবল আপনার <strong>শাখা {sync.mySection === 'A' ? 'ক' : 'খ'}</strong>-এ প্রযোজ্য হবে।
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="mb-3 p-2.5 rounded-lg bg-red-50 dark:bg-red-950 border-2 border-red-500 text-xs font-bold text-red-900 dark:text-red-100">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleSaveSnapshotFirst}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black bg-blue-600 hover:bg-blue-700 text-white shadow-xs cursor-pointer disabled:opacity-60"
          >
            {busyAction === 'snapshot' ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>স্ন্যাপশট সেভ হচ্ছে...</span>
              </>
            ) : (
              <>
                <BookmarkPlus size={16} />
                <span>আগে স্ন্যাপশট সেভ করুন</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleStartFresh}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black bg-amber-600 hover:bg-amber-700 text-white shadow-xs cursor-pointer disabled:opacity-60"
          >
            {busyAction === 'fresh' ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>ব্যাকআপ ডাউনলোড ও রিসেট হচ্ছে...</span>
              </>
            ) : (
              <>
                <Download size={16} />
                <span>নতুন করে শুরু (আগে ব্যাকআপ ডাউনলোড হবে)</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onCancel}
            className="w-full min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-slate-200 hover:bg-slate-300 text-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 dark:text-white cursor-pointer disabled:opacity-50"
          >
            বাতিল
          </button>
        </div>
      </div>
    </div>
  );
}
