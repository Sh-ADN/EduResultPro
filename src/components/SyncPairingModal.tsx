import React, { useState, useEffect } from 'react';
import {
  X,
  Users,
  Copy,
  Check,
  RefreshCw,
  LogOut,
  Unlink,
  ShieldCheck,
  Cloud,
  CloudOff,
  CheckCircle2,
  ArrowRight,
  KeyRound,
  PlusCircle,
  AlertCircle,
  UploadCloud,
  Trash2,
} from 'lucide-react';
import { clsx } from 'clsx';
import { ClearPhoneDataModal } from './DataSafetyControls';
import {
  useSyncState,
  setSyncModalOpen,
  signInWithGoogle,
  signOutTeacher,
  createWorkspace,
  inspectPairCode,
  prepareJoinWorkspace,
  finalizePendingJoin,
  cancelPendingJoin,
  regenerateWorkspacePairCode,
  unpairFromWorkspace,
  clearSyncError,
  clearSyncNotice,
  extractSyncErrorMessage,
  type PendingJoinSession,
  type SectionType,
} from '../services/syncService';
import { countNonEmptyStudentsInSection } from '../db';
import { downloadBackupJson } from '../utils/backup';
import { getBengaliSection, toBengaliNum } from '../utils/bengali';

export default function SyncPairingModal() {
  const sync = useSyncState();

  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [selectedSection, setSelectedSection] = useState<SectionType>('A');
  const [localCountForCreate, setLocalCountForCreate] = useState<number>(0);
  const [otherSectionCountForCreate, setOtherSectionCountForCreate] = useState<number>(0);
  const [uploadOnCreate, setUploadOnCreate] = useState<boolean>(true);
  const [confirmReplaceOnCreate, setConfirmReplaceOnCreate] = useState<boolean>(false);

  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [inspectedJoinInfo, setInspectedJoinInfo] = useState<{
    code: string;
    workspaceId: string;
    assignedSection: SectionType;
    alreadyMember: boolean;
    localCount: number;
    otherSectionCount: number;
  } | null>(null);
  const [uploadOnJoin, setUploadOnJoin] = useState<boolean>(true);
  const [confirmReplaceOnJoin, setConfirmReplaceOnJoin] = useState<boolean>(false);
  const [pendingUntickedSession, setPendingUntickedSession] =
    useState<PendingJoinSession | null>(null);
  const [pendingConflictSession, setPendingConflictSession] =
    useState<PendingJoinSession | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const [busy, setBusy] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [confirmUnpair, setConfirmUnpair] = useState<boolean>(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState<boolean>(false);
  const [isClearPhoneModalOpen, setIsClearPhoneModalOpen] = useState<boolean>(false);
  const [clearPhoneBackupFileName, setClearPhoneBackupFileName] = useState<string | null>(null);
  const [clearPhoneBackupError, setClearPhoneBackupError] = useState<string | null>(null);

  // Count non-empty local records for both selectedSection and the OTHER section whenever selectedSection changes or modal opens
  useEffect(() => {
    if (!sync.isModalOpen) return;
    let active = true;
    setConfirmReplaceOnCreate(false);
    const otherSection: SectionType = selectedSection === 'A' ? 'B' : 'A';
    Promise.all([
      countNonEmptyStudentsInSection(selectedSection),
      countNonEmptyStudentsInSection(otherSection),
    ]).then(([myCnt, otherCnt]) => {
      if (active) {
        setLocalCountForCreate(myCnt);
        setOtherSectionCountForCreate(otherCnt);
        setUploadOnCreate(myCnt > 0);
      }
    });
    return () => {
      active = false;
    };
  }, [selectedSection, sync.isModalOpen]);

  // Reset transient confirmations when modal opens/closes
  useEffect(() => {
    if (!sync.isModalOpen) {
      setConfirmUnpair(false);
      setConfirmRegenerate(false);
      setIsClearPhoneModalOpen(false);
      setClearPhoneBackupFileName(null);
      setClearPhoneBackupError(null);
      setInspectedJoinInfo(null);
      setConfirmReplaceOnCreate(false);
      setConfirmReplaceOnJoin(false);
      setPendingUntickedSession(null);
      setPendingConflictSession(null);
      setLocalError(null);
    }
  }, [sync.isModalOpen]);

  if (!sync.isModalOpen) return null;

  const isPaired = Boolean(sync.workspace && sync.mySection);
  const otherCreateSection: SectionType = selectedSection === 'A' ? 'B' : 'A';
  const bannerError = localError || sync.errorMessage;
  const activePendingSession = pendingUntickedSession || pendingConflictSession;

  const dismissErrorBanner = () => {
    setLocalError(null);
    clearSyncError();
  };

  const handleCloseModal = async () => {
    if (busy) return;
    if (activePendingSession) {
      setBusy(true);
      try {
        await cancelPendingJoin(activePendingSession);
      } catch (err) {
        setLocalError(
          extractSyncErrorMessage(err, 'জয়েন বাতিল করার সময় সমস্যা হয়েছে।')
        );
        setBusy(false);
        return;
      }
      setPendingUntickedSession(null);
      setPendingConflictSession(null);
      setBusy(false);
    }
    setSyncModalOpen(false);
  };

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setLocalError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setLocalError(extractSyncErrorMessage(err, 'Google সাইন-ইন ব্যর্থ হয়েছে।'));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateWorkspace = async () => {
    if (otherSectionCountForCreate > 0 && !confirmReplaceOnCreate) return;
    setBusy(true);
    setLocalError(null);
    try {
      await createWorkspace(selectedSection, uploadOnCreate && localCountForCreate > 0);
    } catch (err) {
      setLocalError(extractSyncErrorMessage(err, 'ওয়ার্কস্পেস তৈরি করা যায়নি।'));
    } finally {
      setBusy(false);
    }
  };

  const handleInspectCode = async (e: React.FormEvent) => {
    e.preventDefault();
    dismissErrorBanner();
    const cleaned = joinCodeInput.trim().toUpperCase();
    if (cleaned.length !== 6) return;

    setBusy(true);
    try {
      const info = await inspectPairCode(cleaned);
      const otherSec: SectionType = info.assignedSection === 'A' ? 'B' : 'A';
      const [localCount, otherSectionCount] = await Promise.all([
        countNonEmptyStudentsInSection(info.assignedSection),
        countNonEmptyStudentsInSection(otherSec),
      ]);
      setInspectedJoinInfo({
        ...info,
        localCount,
        otherSectionCount,
      });
      setUploadOnJoin(localCount > 0);
      setConfirmReplaceOnJoin(false);
      setPendingUntickedSession(null);
      setPendingConflictSession(null);
    } catch (err) {
      setInspectedJoinInfo(null);
      setConfirmReplaceOnJoin(false);
      setLocalError(extractSyncErrorMessage(err, 'অবৈধ পেয়ার কোড।'));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmJoin = async () => {
    if (!inspectedJoinInfo) return;
    if (inspectedJoinInfo.otherSectionCount > 0 && !confirmReplaceOnJoin) return;
    setBusy(true);
    setLocalError(null);
    try {
      const result = await prepareJoinWorkspace(
        inspectedJoinInfo.code,
        uploadOnJoin && inspectedJoinInfo.localCount > 0
      );

      if (result.status === 'needs_unticked_confirm') {
        setPendingUntickedSession(result.session);
      } else if (result.status === 'needs_conflict_resolution') {
        setPendingConflictSession(result.session);
      } else {
        setInspectedJoinInfo(null);
        setConfirmReplaceOnJoin(false);
        setPendingUntickedSession(null);
        setPendingConflictSession(null);
        setJoinCodeInput('');
      }
    } catch (err) {
      setLocalError(extractSyncErrorMessage(err, 'ওয়ার্কস্পেসে জয়েন করা যায়নি।'));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmUntickedReplace = async () => {
    if (!pendingUntickedSession) return;
    setBusy(true);
    setLocalError(null);
    try {
      // Automatic backup MUST download first before replacing local records
      await downloadBackupJson();
      await finalizePendingJoin(pendingUntickedSession, 'replace_local_with_cloud');
      setPendingUntickedSession(null);
      setInspectedJoinInfo(null);
      setConfirmReplaceOnJoin(false);
      setJoinCodeInput('');
    } catch (err) {
      setLocalError(
        extractSyncErrorMessage(err, 'ব্যাকআপ ডাউনলোড বা ক্লাউড ডাটা প্রতিস্থাপন করা যায়নি।')
      );
    } finally {
      setBusy(false);
    }
  };

  const handleResolveConflictChoice = async (choice: 'keep_local' | 'keep_cloud') => {
    if (!pendingConflictSession) return;
    setBusy(true);
    setLocalError(null);
    try {
      await finalizePendingJoin(pendingConflictSession, choice);
      setPendingConflictSession(null);
      setInspectedJoinInfo(null);
      setConfirmReplaceOnJoin(false);
      setJoinCodeInput('');
    } catch (err) {
      setLocalError(
        extractSyncErrorMessage(err, 'তথ্য সমন্বয় করে জয়েন সম্পন্ন করা যায়নি।')
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCancelPendingSession = async () => {
    const session = pendingUntickedSession || pendingConflictSession;
    if (!session) return;
    setBusy(true);
    setLocalError(null);
    try {
      await cancelPendingJoin(session);
      setPendingUntickedSession(null);
      setPendingConflictSession(null);
    } catch (err) {
      setLocalError(extractSyncErrorMessage(err, 'জয়েন বাতিল করা যায়নি।'));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyCode = async () => {
    const code = sync.workspace?.pairCode;
    if (!code) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const ta = document.createElement('textarea');
        ta.value = code;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (!ok) throw new Error('Clipboard copy failed');
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setLocalError('কোড স্বয়ংক্রিয়ভাবে কপি করা যায়নি। অনুগ্রহ করে কোডটি দেখে লিখে নিন।');
    }
  };

  const handleRegenerateCode = async () => {
    setBusy(true);
    setLocalError(null);
    try {
      await regenerateWorkspacePairCode();
      setConfirmRegenerate(false);
    } catch (err) {
      setLocalError(extractSyncErrorMessage(err, 'নতুন পেয়ার কোড তৈরি করা যায়নি।'));
    } finally {
      setBusy(false);
    }
  };

  const handleUnpair = async () => {
    setBusy(true);
    setLocalError(null);
    try {
      await unpairFromWorkspace();
      setConfirmUnpair(false);
    } catch (err) {
      setLocalError(extractSyncErrorMessage(err, 'ওয়ার্কস্পেস থেকে আনপেয়ার করা যায়নি।'));
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setLocalError(null);
    try {
      await signOutTeacher();
      setConfirmUnpair(false);
    } catch (err) {
      setLocalError(extractSyncErrorMessage(err, 'সাইন আউট করা যায়নি।'));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenClearPhone = async () => {
    setClearPhoneBackupFileName(null);
    setClearPhoneBackupError(null);
    setIsClearPhoneModalOpen(true);
    try {
      const { fileName } = await downloadBackupJson();
      setClearPhoneBackupFileName(fileName);
    } catch (err) {
      setClearPhoneBackupError(
        err instanceof Error ? err.message : 'স্বয়ংক্রিয় ব্যাকআপ ডাউনলোড ব্যর্থ হয়েছে।'
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sync-modal-title"
        className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-200 dark:border-gray-700 w-full max-w-lg overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-800/80">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Users size={20} />
            </div>
            <div>
              <h3 id="sync-modal-title" className="text-base font-bold text-gray-900 dark:text-white">
                দুই শিক্ষকের শাখা সিঙ্ক
              </h3>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                রিয়েল-টাইমে ক ও খ শাখার নম্বর সমন্বয়
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleCloseModal}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-gray-600 hover:text-gray-900 hover:bg-gray-100 dark:text-gray-300 dark:hover:text-white dark:hover:bg-gray-700 transition-colors cursor-pointer disabled:opacity-50"
            aria-label="বন্ধ করুন"
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Error Banner */}
          {bannerError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5"
            >
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <div className="flex-1 space-y-2">
                <div>{bannerError}</div>
                {!sync.user && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleGoogleSignIn}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-semibold text-xs transition-colors cursor-pointer"
                  >
                    <RefreshCw size={13} className={clsx(busy && 'animate-spin')} />
                    <span>আবার চেষ্টা করুন</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={dismissErrorBanner}
                aria-label="ত্রুটি বার্তা বন্ধ করুন"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-rose-700 hover:text-rose-900 hover:bg-rose-100 dark:text-rose-300 dark:hover:bg-rose-900/50 font-bold cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {/* Sync Notice Banner (e.g. newer cloud records kept on reconnect) */}
          {sync.syncNotice && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200 text-xs flex items-start gap-2.5">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="flex-1 font-medium">{sync.syncNotice}</div>
              <button
                type="button"
                onClick={clearSyncNotice}
                aria-label="বিজ্ঞপ্তি বন্ধ করুন"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 font-bold cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {/* Upload Progress Banner */}
          {sync.uploadProgress && (
            <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200 text-xs space-y-2">
              <div className="flex items-center justify-between font-semibold">
                <span className="flex items-center gap-1.5">
                  <RefreshCw size={14} className="animate-spin" />
                  শাখার নম্বর আপলোড হচ্ছে...
                </span>
                <span>
                  {toBengaliNum(sync.uploadProgress.uploaded)} / {toBengaliNum(sync.uploadProgress.total)}
                </span>
              </div>
              <div className="w-full h-2 bg-blue-200/70 dark:bg-blue-900 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-200"
                  style={{
                    width: `${Math.round(
                      (sync.uploadProgress.uploaded /
                        Math.max(1, sync.uploadProgress.total)) *
                        100
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* STATE 1: NOT SIGNED IN */}
          {!sync.user && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-blue-50/60 dark:bg-slate-900/60 border border-blue-100 dark:border-slate-700 space-y-2.5 text-xs sm:text-sm text-gray-700 dark:text-gray-300">
                <p className="font-semibold text-gray-900 dark:text-white flex items-center gap-1.5">
                  <ShieldCheck size={17} className="text-blue-600 dark:text-blue-400" />
                  দুই শিক্ষকের পেয়ারিং যেভাবে কাজ করে:
                </p>
                <ul className="list-disc list-inside space-y-1 text-xs text-gray-700 dark:text-gray-300">
                  <li>
                    একজন শিক্ষক <strong>ক শাখা</strong> এবং অপরজন <strong>খ শাখার</strong> দায়িত্ব নেবেন।
                  </li>
                  <li>
                    প্রতিটি ফোন কেবল নিজের শাখার নম্বর এন্ট্রি করতে পারবে, তবে উভয় শাখার তথ্য রিয়েল-টাইমে দেখা যাবে।
                  </li>
                  <li>
                    অফলাইনেও কাজ করে — ইন্টারনেট ফিরে এলে সংরক্ষিত নম্বর স্বয়ংক্রিয়ভাবে সিঙ্ক হয়ে যাবে।
                  </li>
                </ul>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                className="w-full min-h-[44px] py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2.5 shadow-sm transition-colors cursor-pointer"
              >
                <svg className="w-4 h-4 bg-white rounded-full p-0.5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                  />
                </svg>
                <span>{busy ? 'সাইন-ইন হচ্ছে...' : 'Google দিয়ে সাইন-ইন করুন'}</span>
              </button>

              <p className="text-xs text-center text-gray-600 dark:text-gray-300 leading-relaxed">
                ইনস্টল করা অ্যাপে সাইন-ইন না হলে Chrome ব্রাউজারে খুলুন
              </p>
            </div>
          )}

          {/* STATE 2: SIGNED IN, NOT PAIRED */}
          {sync.user && !isPaired && (
            <div className="space-y-4">
              {/* Signed-in Account Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-700">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-gray-900 dark:text-white truncate">
                    {sync.user.displayName}
                  </p>
                  <p className="text-xs text-gray-600 dark:text-gray-300 truncate">
                    {sync.user.email}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleOpenClearPhone}
                    className="flex items-center gap-1 min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs font-bold text-red-700 hover:text-red-800 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-800 transition-colors cursor-pointer"
                    title="এই ফোন থেকে সব ডেটা মুছুন"
                  >
                    <Trash2 size={13} />
                    <span>এই ফোন থেকে সব ডেটা মুছুন</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSignOut}
                    className="flex items-center gap-1 min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-gray-700 hover:text-rose-700 hover:bg-gray-200/60 dark:text-gray-200 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                  >
                    <LogOut size={14} />
                    <span>সাইন আউট</span>
                  </button>
                </div>
              </div>

              {/* Create vs Join Switcher */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-gray-100 dark:bg-gray-900 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMode('create');
                    dismissErrorBanner();
                  }}
                  className={clsx(
                    'flex items-center justify-center gap-1.5 min-h-[40px] py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                    mode === 'create'
                      ? 'bg-white dark:bg-gray-800 text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-gray-700 dark:text-gray-300 hover:text-gray-900'
                  )}
                >
                  <PlusCircle size={15} />
                  <span>ওয়ার্কস্পেস তৈরি করুন</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('join');
                    dismissErrorBanner();
                  }}
                  className={clsx(
                    'flex items-center justify-center gap-1.5 min-h-[40px] py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                    mode === 'join'
                      ? 'bg-white dark:bg-gray-800 text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-gray-700 dark:text-gray-300 hover:text-gray-900'
                  )}
                >
                  <KeyRound size={15} />
                  <span>কোড দিয়ে যোগ দিন</span>
                </button>
              </div>

              {mode === 'create' ? (
                <div className="space-y-4 pt-1">
                  <div>
                    <span
                      id="sync-select-section-label"
                      className="block text-xs font-bold tracking-wide text-gray-700 dark:text-gray-300 mb-2"
                    >
                      ১. আপনার নির্ধারিত শাখা নির্বাচন করুন
                    </span>
                    <div
                      role="group"
                      aria-labelledby="sync-select-section-label"
                      className="grid grid-cols-2 gap-3"
                    >
                      {(['A', 'B'] as SectionType[]).map((sec) => {
                        const active = selectedSection === sec;
                        return (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => setSelectedSection(sec)}
                            className={clsx(
                              'min-h-[44px] p-3.5 rounded-xl border text-left transition-all cursor-pointer',
                              active
                                ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200 ring-2 ring-blue-500/20'
                                : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
                            )}
                          >
                            <div className="font-bold text-sm">
                              {getBengaliSection(sec)} শাখা
                            </div>
                            <div className="text-xs text-gray-600 dark:text-gray-300 mt-0.5">
                              সহকর্মী পাবেন {sec === 'A' ? 'খ' : 'ক'} শাখা
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Offer to upload existing local marks for selectedSection */}
                  {localCountForCreate > 0 && (
                    <label
                      htmlFor="upload-on-create-checkbox"
                      className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 cursor-pointer"
                    >
                      <input
                        id="upload-on-create-checkbox"
                        type="checkbox"
                        checked={uploadOnCreate}
                        onChange={(e) => setUploadOnCreate(e.target.checked)}
                        className="mt-0.5 w-5 h-5 shrink-0 rounded accent-blue-600 cursor-pointer focus:ring-2 focus:ring-blue-500"
                      />
                      <div className="text-xs">
                        <span className="font-semibold text-gray-900 dark:text-white flex items-center gap-1">
                          <UploadCloud size={14} className="text-amber-600 dark:text-amber-400" />
                          {getBengaliSection(selectedSection)} শাখায় এই ফোনে থাকা{' '}
                          {toBengaliNum(localCountForCreate)} জন শিক্ষার্থীর তথ্য আপলোড করুন
                        </span>
                        <p className="text-gray-600 dark:text-gray-300 mt-0.5">
                          শুধুমাত্র যেসব শিক্ষার্থীর নম্বর, ফেইল বিষয় বা অবস্থা দেওয়া আছে তা আপলোড হবে।
                        </p>
                      </div>
                    </label>
                  )}

                  {/* Warning about the OTHER section on this phone being replaced by cloud copy */}
                  <div
                    className={clsx(
                      'p-3.5 rounded-xl border text-xs space-y-2.5',
                      otherSectionCountForCreate > 0
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                        : 'bg-gray-50 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                    )}
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle
                        size={16}
                        className={clsx(
                          'shrink-0 mt-0.5',
                          otherSectionCountForCreate > 0
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-gray-600 dark:text-gray-300'
                        )}
                      />
                      <div>
                        <span className="font-semibold">
                          অন্য শাখা ({getBengaliSection(otherCreateSection)} শাখা): এই ফোনে{' '}
                          {toBengaliNum(otherSectionCountForCreate)} জন শিক্ষার্থীর তথ্য রয়েছে।
                        </span>{' '}
                        পেয়ার করার সময় {getBengaliSection(otherCreateSection)} শাখার স্থানীয় নম্বর
                        ক্লাউডের তথ্যে প্রতিস্থাপিত হবে।
                      </div>
                    </div>

                    {otherSectionCountForCreate > 0 && (
                      <label
                        htmlFor="confirm-replace-on-create"
                        className="pt-2.5 border-t border-amber-200/80 dark:border-amber-800/80 flex items-start gap-2 cursor-pointer select-none"
                      >
                        <input
                          id="confirm-replace-on-create"
                          type="checkbox"
                          checked={confirmReplaceOnCreate}
                          onChange={(e) => setConfirmReplaceOnCreate(e.target.checked)}
                          className="mt-0.5 w-5 h-5 shrink-0 rounded accent-blue-600 cursor-pointer focus:ring-2 focus:ring-blue-500"
                        />
                        <span className="font-semibold text-amber-950 dark:text-amber-100">
                          আমি বুঝেছি যে এই ফোনে থাকা {getBengaliSection(otherCreateSection)} শাখার
                          স্থানীয় তথ্য প্রতিস্থাপিত হবে
                        </span>
                      </label>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={busy || (otherSectionCountForCreate > 0 && !confirmReplaceOnCreate)}
                    onClick={handleCreateWorkspace}
                    className="w-full min-h-[44px] py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    <span>
                      {busy
                        ? 'ওয়ার্কস্পেস তৈরি হচ্ছে...'
                        : `${getBengaliSection(selectedSection)} শাখার শিক্ষক হিসেবে ওয়ার্কস্পেস তৈরি করুন`}
                    </span>
                    <ArrowRight size={16} />
                  </button>
                </div>
              ) : (
                <div className="space-y-4 pt-1">
                  <form onSubmit={handleInspectCode} className="space-y-3">
                    <label
                      htmlFor="pair-code-input"
                      className="block text-xs font-bold tracking-wide text-gray-700 dark:text-gray-300"
                    >
                      সহকর্মীর ৬-অক্ষরের পেয়ার কোড লিখুন
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="pair-code-input"
                        type="text"
                        maxLength={6}
                        value={joinCodeInput}
                        onChange={(e) => {
                          const val = e.target.value
                            .toUpperCase()
                            .replace(/[^A-Z0-9]/g, '')
                            .slice(0, 6);
                          setJoinCodeInput(val);
                          setInspectedJoinInfo(null);
                          setConfirmReplaceOnJoin(false);
                          dismissErrorBanner();
                        }}
                        placeholder="যেমন: K7M4P9"
                        className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-center font-mono text-lg font-bold tracking-widest uppercase placeholder:text-gray-600 dark:placeholder:text-gray-400 focus:ring-2 focus:ring-blue-500"
                      />
                      {!inspectedJoinInfo && (
                        <button
                          type="submit"
                          disabled={busy || joinCodeInput.trim().length !== 6}
                          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer"
                        >
                          {busy ? 'যাচাই হচ্ছে...' : 'এগিয়ে যান'}
                        </button>
                      )}
                    </div>
                  </form>

                  {inspectedJoinInfo && !pendingUntickedSession && !pendingConflictSession && (
                    <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 space-y-3">
                      <div className="text-xs sm:text-sm text-gray-800 dark:text-gray-200">
                        {inspectedJoinInfo.alreadyMember ? (
                          <p>
                            আপনি ইতিমধ্যেই এই ওয়ার্কস্পেসে{' '}
                            <strong className="text-blue-700 dark:text-blue-300">
                              {getBengaliSection(inspectedJoinInfo.assignedSection)} শাখার
                            </strong>{' '}
                            শিক্ষক হিসেবে যুক্ত আছেন।
                          </p>
                        ) : (
                          <p>
                            কোড যাচাই হয়েছে! আপনি{' '}
                            <strong className="text-blue-700 dark:text-blue-300">
                              {getBengaliSection(inspectedJoinInfo.assignedSection)} শাখার
                            </strong>{' '}
                            শিক্ষক হিসেবে যোগ দেবেন।
                          </p>
                        )}
                      </div>

                      {inspectedJoinInfo.localCount > 0 && (
                        <label
                          htmlFor="upload-on-join-checkbox"
                          className="flex items-start gap-2.5 p-3 rounded-lg bg-white/90 dark:bg-gray-900/80 border border-blue-200 dark:border-blue-800/80 cursor-pointer"
                        >
                          <input
                            id="upload-on-join-checkbox"
                            type="checkbox"
                            checked={uploadOnJoin}
                            onChange={(e) => setUploadOnJoin(e.target.checked)}
                            className="mt-0.5 w-5 h-5 shrink-0 rounded accent-blue-600 cursor-pointer focus:ring-2 focus:ring-blue-500"
                          />
                          <div className="text-xs">
                            <span className="font-semibold text-gray-900 dark:text-white">
                              {getBengaliSection(inspectedJoinInfo.assignedSection)} শাখায় এই ফোনে থাকা{' '}
                              {toBengaliNum(inspectedJoinInfo.localCount)} জন শিক্ষার্থীর তথ্য আপলোড করুন
                            </span>
                            <p className="text-gray-600 dark:text-gray-300 mt-0.5">
                              শুধুমাত্র {getBengaliSection(inspectedJoinInfo.assignedSection)} শাখার পূরণকৃত
                              রেকর্ডগুলো আপলোড হবে।
                            </p>
                          </div>
                        </label>
                      )}

                      {/* Warning about the OTHER section on this phone being replaced by cloud copy */}
                      {(() => {
                        const otherJoinSec: SectionType =
                          inspectedJoinInfo.assignedSection === 'A' ? 'B' : 'A';
                        return (
                          <div
                            className={clsx(
                              'p-3 rounded-lg border text-xs space-y-2.5',
                              inspectedJoinInfo.otherSectionCount > 0
                                ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                                : 'bg-white/80 dark:bg-gray-900/60 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                            )}
                          >
                            <div className="flex items-start gap-2">
                              <AlertCircle
                                size={15}
                                className={clsx(
                                  'shrink-0 mt-0.5',
                                  inspectedJoinInfo.otherSectionCount > 0
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-gray-600 dark:text-gray-300'
                                )}
                              />
                              <div>
                                <span className="font-semibold">
                                  অন্য শাখা ({getBengaliSection(otherJoinSec)} শাখা): এই ফোনে{' '}
                                  {toBengaliNum(inspectedJoinInfo.otherSectionCount)} জন শিক্ষার্থীর তথ্য
                                  রয়েছে।
                                </span>{' '}
                                যোগ দিলে {getBengaliSection(otherJoinSec)} শাখার স্থানীয় নম্বর ক্লাউডের তথ্যে
                                প্রতিস্থাপিত হবে।
                              </div>
                            </div>

                            {inspectedJoinInfo.otherSectionCount > 0 && (
                              <label
                                htmlFor="confirm-replace-on-join"
                                className="pt-2.5 border-t border-amber-200/80 dark:border-amber-700/80 flex items-start gap-2 cursor-pointer select-none"
                              >
                                <input
                                  id="confirm-replace-on-join"
                                  type="checkbox"
                                  checked={confirmReplaceOnJoin}
                                  onChange={(e) => setConfirmReplaceOnJoin(e.target.checked)}
                                  className="mt-0.5 w-5 h-5 shrink-0 rounded accent-emerald-600 cursor-pointer focus:ring-2 focus:ring-emerald-500"
                                />
                                <span className="font-semibold text-amber-950 dark:text-amber-100">
                                  আমি বুঝেছি যে এই ফোনে থাকা {getBengaliSection(otherJoinSec)} শাখার স্থানীয়
                                  তথ্য প্রতিস্থাপিত হবে
                                </span>
                              </label>
                            )}
                          </div>
                        );
                      })()}

                      <button
                        type="button"
                        disabled={
                          busy ||
                          (inspectedJoinInfo.otherSectionCount > 0 && !confirmReplaceOnJoin)
                        }
                        onClick={handleConfirmJoin}
                        className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
                      >
                        <span>
                          {busy
                            ? 'ক্লাউড তথ্য যাচাই হচ্ছে...'
                            : `${getBengaliSection(inspectedJoinInfo.assignedSection)} শাখার শিক্ষক হিসেবে যোগ দিন`}
                        </span>
                        <ArrowRight size={16} />
                      </button>
                    </div>
                  )}

                  {/* Unticked Checkbox Warning Dialog (when both local and cloud have data) */}
                  {pendingUntickedSession && (
                    <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/60 border-2 border-amber-400 dark:border-amber-600 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <AlertCircle
                          size={18}
                          className="shrink-0 mt-0.5 text-amber-700 dark:text-amber-400"
                        />
                        <div className="space-y-1 text-xs sm:text-sm">
                          <h4 className="font-bold text-amber-950 dark:text-amber-100">
                            এই ফোনের এন্ট্রি ক্লাউডের কপি দিয়ে বদলে যাবে
                          </h4>
                          <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                            {getBengaliSection(pendingUntickedSession.assignedSection)} শাখা-এ এই ফোনে{' '}
                            <strong>{toBengaliNum(pendingUntickedSession.localNonEmptyCount)}</strong> জন
                            এবং ক্লাউডে{' '}
                            <strong>{toBengaliNum(pendingUntickedSession.cloudNonEmptyCount)}</strong> জন
                            শিক্ষার্থীর তথ্য আছে। আপনি আপলোড চেকবক্স আনটিক করেছেন—তাই নিশ্চিত করলে প্রথমে
                            স্বয়ংক্রিয়ভাবে একটি ব্যাকআপ ফাইল ডাউনলোড হবে এবং এরপর ক্লাউডের কপি দিয়ে
                            ফোনের তথ্য প্রতিস্থাপন করা হবে।
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleConfirmUntickedReplace}
                          className="flex-1 min-h-[40px] py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold text-xs sm:text-sm transition-colors cursor-pointer"
                        >
                          {busy ? 'ব্যাকআপ ও সিঙ্ক হচ্ছে...' : 'ব্যাকআপ নিয়ে ক্লাউডের কপি রাখুন'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleCancelPendingSession}
                          className="min-h-[40px] px-4 py-2.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 font-semibold text-xs sm:text-sm transition-colors cursor-pointer"
                        >
                          বাতিল
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Conflict Resolution Dialog (when Upload is ticked & differing rolls exist) */}
                  {pendingConflictSession && (
                    <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/60 border-2 border-amber-400 dark:border-amber-600 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <AlertCircle
                          size={18}
                          className="shrink-0 mt-0.5 text-amber-700 dark:text-amber-400"
                        />
                        <div className="space-y-1">
                          <h4 className="text-sm sm:text-base font-bold text-amber-950 dark:text-amber-100">
                            {toBengaliNum(pendingConflictSession.differingRolls.length)} টি রোলে তথ্য আলাদা
                          </h4>
                          <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                            {getBengaliSection(pendingConflictSession.assignedSection)} শাখা-এ এই ফোন ও
                            ক্লাউডের তথ্যে অমিল রয়েছে। কোন দিকের তথ্য রাখতে চান?
                          </p>
                        </div>
                      </div>

                      {/* List of first 10 differing rolls */}
                      <div className="p-2.5 rounded-lg bg-white/90 dark:bg-gray-900/80 border border-amber-200 dark:border-amber-800 space-y-1.5">
                        <div className="text-xs font-bold text-gray-700 dark:text-gray-300">
                          অমিল থাকা রোলসমূহ
                          {pendingConflictSession.differingRolls.length > 10
                            ? ` (প্রথম ১০টি, মোট ${toBengaliNum(pendingConflictSession.differingRolls.length)}টি)`
                            : ''}
                          :
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {pendingConflictSession.differingRolls.slice(0, 10).map((roll) => (
                            <span
                              key={roll}
                              className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/70 text-amber-950 dark:text-amber-100 border border-amber-300 dark:border-amber-700 text-xs font-bold"
                            >
                              রোল {toBengaliNum(roll)}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleResolveConflictChoice('keep_local')}
                          className="min-h-[40px] py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-xs transition-colors cursor-pointer"
                        >
                          এই ফোনেরটা রাখুন
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleResolveConflictChoice('keep_cloud')}
                          className="min-h-[40px] py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-xs transition-colors cursor-pointer"
                        >
                          ক্লাউডেরটা রাখুন
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleCancelPendingSession}
                          className="min-h-[40px] py-2.5 px-3 rounded-xl bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 font-semibold text-xs transition-colors cursor-pointer"
                        >
                          বাতিল
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STATE 3: PAIRED WORKSPACE ACTIVE */}
          {sync.user && isPaired && sync.workspace && (
            <div className="space-y-4">
              {/* Partner Left Banner */}
              {sync.partnerLeft && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 font-semibold">
                    <AlertCircle size={16} className="text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>সহকর্মী বিচ্ছিন্ন হয়েছেন। নতুন কোড তৈরি করুন</span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRegenerateCode}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                  >
                    <RefreshCw size={13} className={clsx(busy && 'animate-spin')} />
                    <span>নতুন কোড তৈরি</span>
                  </button>
                </div>
              )}

              {/* Pair Code Card */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50/70 dark:from-slate-900 dark:to-indigo-950/40 border border-blue-200/80 dark:border-indigo-800/60 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-bold tracking-wide text-blue-700 dark:text-blue-300">
                    ওয়ার্কস্পেস পেয়ার কোড
                  </span>
                  <div className="font-mono text-2xl font-extrabold tracking-widest text-gray-900 dark:text-white mt-0.5">
                    {sync.workspace.pairCode}
                  </div>
                  <p className="text-xs text-gray-600 dark:text-gray-300">
                    {sync.partnerMember
                      ? 'উভয় শিক্ষক যুক্ত আছেন (২/২ জন)'
                      : sync.partnerLeft
                      ? 'সহকর্মী বিচ্ছিন্ন হয়েছেন। নতুন সহকর্মী আমন্ত্রণ জানাতে নতুন কোড তৈরি করুন।'
                      : 'অন্য শাখার শিক্ষকের সাথে এই ৬-অক্ষরের কোডটি শেয়ার করুন'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-800 dark:text-gray-200 hover:bg-gray-50 transition-colors cursor-pointer shadow-2xs"
                  >
                    {copied ? (
                      <>
                        <Check size={14} className="text-emerald-600" />
                        <span>কপি হয়েছে</span>
                      </>
                    ) : (
                      <>
                        <Copy size={14} />
                        <span>কোড কপি করুন</span>
                      </>
                    )}
                  </button>

                  {!confirmRegenerate ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmRegenerate(true)}
                      aria-label="নতুন পেয়ার কোড তৈরি করুন"
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:text-blue-600 transition-colors cursor-pointer"
                      title="নতুন কোড তৈরি করুন"
                    >
                      <RefreshCw size={15} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRegenerateCode}
                      className="min-h-[40px] px-3 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition-colors cursor-pointer"
                    >
                      নিশ্চিত নতুন কোড
                    </button>
                  )}
                </div>
              </div>

              {/* Section Assignments */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(['A', 'B'] as SectionType[]).map((sec) => {
                  const member =
                    sec === 'A'
                      ? (sync.workspace?.sectionA ?? null)
                      : (sync.workspace?.sectionB ?? null);
                  const isMe = sync.mySection === sec;
                  return (
                    <div
                      key={sec}
                      className={clsx(
                        'p-3.5 rounded-xl border',
                        isMe
                          ? 'border-blue-400 dark:border-blue-500 bg-blue-50/40 dark:bg-blue-950/30'
                          : 'border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-900/40'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-xs font-bold text-gray-900 dark:text-white">
                          {getBengaliSection(sec)} শাখা
                        </span>
                        <span
                          className={clsx(
                            'text-xs font-bold px-2 py-0.5 rounded-full',
                            isMe
                              ? 'bg-blue-600 text-white'
                              : member
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                              : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                          )}
                        >
                          {isMe ? 'আপনি (সম্পাদনাযোগ্য)' : member ? 'সহকর্মী (শুধুমাত্র দেখুন)' : 'খালি পদ'}
                        </span>
                      </div>
                      {member ? (
                        <div>
                          <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                            {member.displayName}
                          </p>
                          <p className="text-xs text-gray-600 dark:text-gray-300 truncate">
                            {member.email}
                          </p>
                        </div>
                      ) : (
                        <p className="text-xs text-amber-800 dark:text-amber-300 italic py-1">
                          {sync.partnerLeft
                            ? 'সহকর্মী বিচ্ছিন্ন হয়েছেন। নতুন কোড তৈরি করুন'
                            : 'সহকর্মী কোড দিয়ে যোগ দেওয়ার অপেক্ষায়...'}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Connection & Offline Queue Status */}
              <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-700 text-xs">
                <div className="flex items-center gap-2">
                  {sync.status === 'synced' && (
                    <>
                      <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400" />
                      <span className="font-medium text-gray-800 dark:text-gray-200">
                        সব পরিবর্তন ক্লাউডে সিঙ্ক হয়েছে
                      </span>
                    </>
                  )}
                  {sync.status === 'pending' && (
                    <>
                      <RefreshCw
                        size={16}
                        className="text-blue-600 dark:text-blue-400 animate-spin"
                      />
                      <span className="font-medium text-gray-800 dark:text-gray-200">
                        পরিবর্তন সিঙ্ক হচ্ছে ({toBengaliNum(sync.pendingCount)}টি বাকি)...
                      </span>
                    </>
                  )}
                  {sync.status === 'offline' && (
                    <>
                      <CloudOff size={16} className="text-amber-600 dark:text-amber-400" />
                      <span className="font-medium text-amber-800 dark:text-amber-300">
                        অফলাইন মোড — তথ্য ফোনে সংরক্ষিত হচ্ছে ও অনলাইনে এলে স্বয়ংক্রিয়ভাবে সিঙ্ক হবে
                      </span>
                    </>
                  )}
                  {sync.status === 'connecting' && (
                    <>
                      <Cloud size={16} className="text-blue-600 dark:text-blue-400 animate-pulse" />
                      <span className="font-medium text-gray-700 dark:text-gray-300">
                        ওয়ার্কস্পেসে সংযুক্ত হচ্ছে...
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Unpair and Sign Out Actions */}
              <div className="pt-2 border-t border-gray-100 dark:border-gray-700 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                {!confirmUnpair ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmUnpair(true)}
                    className="flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800/80 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Unlink size={14} />
                    <span>ওয়ার্কস্পেস থেকে আলাদা হোন</span>
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 bg-rose-50 dark:bg-rose-950/40 p-2.5 rounded-xl border border-rose-200 dark:border-rose-800 flex-1">
                    <span className="text-xs text-rose-800 dark:text-rose-200 flex-1">
                      আলাদা হবেন? উভয় শাখার সিঙ্ক করা নম্বর এই ফোনে সংরক্ষিত থাকবে।
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleUnpair}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer"
                    >
                      হ্যাঁ, আলাদা হোন
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmUnpair(false)}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer"
                    >
                      বাতিল
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 self-end sm:self-auto shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleOpenClearPhone}
                    className="flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-bold transition-colors cursor-pointer"
                    title="এই ফোন থেকে সব ডেটা মুছুন"
                  >
                    <Trash2 size={13} />
                    <span>এই ফোন থেকে সব ডেটা মুছুন</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSignOut}
                    className="flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <LogOut size={14} />
                    <span>সাইন আউট ({sync.user.displayName.split(' ')[0]})</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Clear All Phone Data Modal */}
        <ClearPhoneDataModal
          isOpen={isClearPhoneModalOpen}
          onClose={() => setIsClearPhoneModalOpen(false)}
          onCompleted={() => {
            setIsClearPhoneModalOpen(false);
            setSyncModalOpen(false);
          }}
          autoBackupFileName={clearPhoneBackupFileName}
          autoBackupError={clearPhoneBackupError}
        />
      </div>
    </div>
  );
}
