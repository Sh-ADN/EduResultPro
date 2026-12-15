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
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  useSyncState,
  setSyncModalOpen,
  signInWithGoogle,
  signOutTeacher,
  createWorkspace,
  inspectPairCode,
  joinWorkspaceByCode,
  regenerateWorkspacePairCode,
  unpairFromWorkspace,
  clearSyncError,
  type SectionType,
} from '../services/syncService';
import { countNonEmptyStudentsInSection } from '../db';
import { getBengaliSection } from '../utils/bengali';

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
  const [localError, setLocalError] = useState<string | null>(null);

  const [busy, setBusy] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [confirmUnpair, setConfirmUnpair] = useState<boolean>(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState<boolean>(false);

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
      setInspectedJoinInfo(null);
      setConfirmReplaceOnCreate(false);
      setConfirmReplaceOnJoin(false);
      setLocalError(null);
    }
  }, [sync.isModalOpen]);

  if (!sync.isModalOpen) return null;

  const isPaired = Boolean(sync.workspace && sync.mySection);
  const otherCreateSection: SectionType = selectedSection === 'A' ? 'B' : 'A';
  const bannerError = localError || sync.errorMessage;

  const dismissErrorBanner = () => {
    setLocalError(null);
    clearSyncError();
  };

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setLocalError(null);
    try {
      await signInWithGoogle();
    } catch {
      // Error is stored in sync.errorMessage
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
    } catch {
      // Error is stored in sync.errorMessage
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
    } catch (err: any) {
      setInspectedJoinInfo(null);
      setConfirmReplaceOnJoin(false);
      setLocalError(err?.message || 'Invalid pair code.');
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
      await joinWorkspaceByCode(
        inspectedJoinInfo.code,
        uploadOnJoin && inspectedJoinInfo.localCount > 0
      );
      setInspectedJoinInfo(null);
      setConfirmReplaceOnJoin(false);
      setJoinCodeInput('');
    } catch {
      // Error is stored in sync.errorMessage
    } finally {
      setBusy(false);
    }
  };

  const handleCopyCode = async () => {
    if (!sync.workspace?.pairCode) return;
    try {
      await navigator.clipboard.writeText(sync.workspace.pairCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback if clipboard API is restricted
    }
  };

  const handleRegenerateCode = async () => {
    setBusy(true);
    try {
      await regenerateWorkspacePairCode();
      setConfirmRegenerate(false);
    } finally {
      setBusy(false);
    }
  };

  const handleUnpair = async () => {
    setBusy(true);
    try {
      await unpairFromWorkspace();
      setConfirmUnpair(false);
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await signOutTeacher();
      setConfirmUnpair(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fadeIn">
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-200 dark:border-gray-700 w-full max-w-lg overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-800/80">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Users size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900 dark:text-white">
                Two-Teacher Section Sync
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Real-time Section A (ক) &amp; Section B (খ) collaboration
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSyncModalOpen(false)}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:text-gray-200 dark:hover:bg-gray-700 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Error Banner */}
          {bannerError && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <div className="flex-1">{bannerError}</div>
              <button
                type="button"
                onClick={dismissErrorBanner}
                className="text-rose-500 hover:text-rose-700 font-bold"
              >
                ✕
              </button>
            </div>
          )}

          {/* Upload Progress Banner */}
          {sync.uploadProgress && (
            <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200 text-xs space-y-2">
              <div className="flex items-center justify-between font-semibold">
                <span className="flex items-center gap-1.5">
                  <RefreshCw size={14} className="animate-spin" />
                  Uploading section marks...
                </span>
                <span>
                  {sync.uploadProgress.uploaded} / {sync.uploadProgress.total}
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
                  How Two-Teacher Pairing Works:
                </p>
                <ul className="list-disc list-inside space-y-1 text-xs text-gray-600 dark:text-gray-400">
                  <li>
                    One teacher takes <strong>Section A (ক শাখা)</strong> and the other takes{' '}
                    <strong>Section B (খ শাখা)</strong>.
                  </li>
                  <li>
                    Each phone edits only its own section while seeing both sections update live.
                  </li>
                  <li>
                    Works offline — marks entered without internet sync automatically when back online.
                  </li>
                </ul>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2.5 shadow-sm transition-colors cursor-pointer"
              >
                <svg className="w-4 h-4 bg-white rounded-full p-0.5" viewBox="0 0 24 24">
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
                <span>{busy ? 'Signing in...' : 'Sign in with Google'}</span>
              </button>
            </div>
          )}

          {/* STATE 2: SIGNED IN, NOT PAIRED */}
          {sync.user && !isPaired && (
            <div className="space-y-4">
              {/* Signed-in Account Bar */}
              <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-700">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-gray-900 dark:text-white truncate">
                    {sync.user.displayName}
                  </p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                    {sync.user.email}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSignOut}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-gray-600 hover:text-rose-600 hover:bg-gray-200/60 dark:text-gray-300 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                >
                  <LogOut size={14} />
                  <span>Sign Out</span>
                </button>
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
                    'flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                    mode === 'create'
                      ? 'bg-white dark:bg-gray-800 text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900'
                  )}
                >
                  <PlusCircle size={15} />
                  <span>Create Workspace</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('join');
                    dismissErrorBanner();
                  }}
                  className={clsx(
                    'flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                    mode === 'join'
                      ? 'bg-white dark:bg-gray-800 text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900'
                  )}
                >
                  <KeyRound size={15} />
                  <span>Join with Code</span>
                </button>
              </div>

              {mode === 'create' ? (
                <div className="space-y-4 pt-1">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
                      1. Select Your Assigned Section
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      {(['A', 'B'] as SectionType[]).map((sec) => {
                        const active = selectedSection === sec;
                        return (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => setSelectedSection(sec)}
                            className={clsx(
                              'p-3.5 rounded-xl border text-left transition-all cursor-pointer',
                              active
                                ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200 ring-2 ring-blue-500/20'
                                : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
                            )}
                          >
                            <div className="font-bold text-sm">
                              Section {sec} ({getBengaliSection(sec)} শাখা)
                            </div>
                            <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                              Partner gets Section {sec === 'A' ? 'B (খ)' : 'A (ক)'}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Offer to upload existing local marks for selectedSection */}
                  {localCountForCreate > 0 && (
                    <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={uploadOnCreate}
                        onChange={(e) => setUploadOnCreate(e.target.checked)}
                        className="mt-0.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                      />
                      <div className="text-xs">
                        <span className="font-semibold text-gray-900 dark:text-white flex items-center gap-1">
                          <UploadCloud size={14} className="text-amber-600 dark:text-amber-400" />
                          Upload my {localCountForCreate} existing student record
                          {localCountForCreate > 1 ? 's' : ''} in Section {selectedSection}
                        </span>
                        <p className="text-gray-500 dark:text-gray-400 mt-0.5">
                          Only students with entered marks, failed subjects, or names will be uploaded.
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
                        : 'bg-gray-50 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400'
                    )}
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle
                        size={16}
                        className={clsx(
                          'shrink-0 mt-0.5',
                          otherSectionCountForCreate > 0
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-gray-400'
                        )}
                      />
                      <div>
                        <span className="font-semibold">
                          Other Section (Section {otherCreateSection} /{' '}
                          {getBengaliSection(otherCreateSection)} শাখা):{' '}
                          {otherSectionCountForCreate} student record
                          {otherSectionCountForCreate === 1 ? '' : 's'} on this phone.
                        </span>{' '}
                        Local marks in Section {otherCreateSection} will be replaced by the cloud
                        copy when pairing.
                      </div>
                    </div>

                    {otherSectionCountForCreate > 0 && (
                      <label className="pt-2.5 border-t border-amber-200/80 dark:border-amber-800/80 flex items-start gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={confirmReplaceOnCreate}
                          onChange={(e) => setConfirmReplaceOnCreate(e.target.checked)}
                          className="mt-0.5 rounded border-amber-400 text-blue-600 focus:ring-blue-500"
                        />
                        <span className="font-semibold text-amber-950 dark:text-amber-100">
                          I understand my local Section {otherCreateSection} marks on this phone will be replaced
                        </span>
                      </label>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={busy || (otherSectionCountForCreate > 0 && !confirmReplaceOnCreate)}
                    onClick={handleCreateWorkspace}
                    className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    <span>
                      {busy
                        ? 'Creating Workspace...'
                        : `Create Workspace as Section ${selectedSection} Teacher`}
                    </span>
                    <ArrowRight size={16} />
                  </button>
                </div>
              ) : (
                <div className="space-y-4 pt-1">
                  <form onSubmit={handleInspectCode} className="space-y-3">
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Enter Partner&apos;s 6-Character Pair Code
                    </label>
                    <div className="flex gap-2">
                      <input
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
                        placeholder="e.g. K7M4P9"
                        className="flex-1 px-4 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-center font-mono text-lg font-bold tracking-widest uppercase focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      {!inspectedJoinInfo && (
                        <button
                          type="submit"
                          disabled={busy || joinCodeInput.trim().length !== 6}
                          className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer"
                        >
                          {busy ? 'Checking...' : 'Continue'}
                        </button>
                      )}
                    </div>
                  </form>

                  {inspectedJoinInfo && (
                    <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 space-y-3">
                      <div className="text-xs sm:text-sm text-gray-800 dark:text-gray-200">
                        {inspectedJoinInfo.alreadyMember ? (
                          <p>
                            You are already a member of this workspace assigned to{' '}
                            <strong className="text-blue-700 dark:text-blue-300">
                              Section {inspectedJoinInfo.assignedSection} (
                              {getBengaliSection(inspectedJoinInfo.assignedSection)} শাখা)
                            </strong>
                            .
                          </p>
                        ) : (
                          <p>
                            Code verified! You will join as the{' '}
                            <strong className="text-blue-700 dark:text-blue-300">
                              Section {inspectedJoinInfo.assignedSection} (
                              {getBengaliSection(inspectedJoinInfo.assignedSection)} শাখা)
                            </strong>{' '}
                            teacher.
                          </p>
                        )}
                      </div>

                      {inspectedJoinInfo.localCount > 0 && (
                        <label className="flex items-start gap-2.5 p-3 rounded-lg bg-white/90 dark:bg-gray-900/80 border border-blue-200 dark:border-blue-800/80 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={uploadOnJoin}
                            onChange={(e) => setUploadOnJoin(e.target.checked)}
                            className="mt-0.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                          />
                          <div className="text-xs">
                            <span className="font-semibold text-gray-900 dark:text-white">
                              Upload my {inspectedJoinInfo.localCount} existing student record
                              {inspectedJoinInfo.localCount > 1 ? 's' : ''} in Section{' '}
                              {inspectedJoinInfo.assignedSection}
                            </span>
                            <p className="text-gray-500 dark:text-gray-400 mt-0.5">
                              Only non-empty records in Section {inspectedJoinInfo.assignedSection}{' '}
                              will be uploaded.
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
                                : 'bg-white/80 dark:bg-gray-900/60 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400'
                            )}
                          >
                            <div className="flex items-start gap-2">
                              <AlertCircle
                                size={15}
                                className={clsx(
                                  'shrink-0 mt-0.5',
                                  inspectedJoinInfo.otherSectionCount > 0
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-gray-400'
                                )}
                              />
                              <div>
                                <span className="font-semibold">
                                  Other Section (Section {otherJoinSec} /{' '}
                                  {getBengaliSection(otherJoinSec)} শাখা):{' '}
                                  {inspectedJoinInfo.otherSectionCount} student record
                                  {inspectedJoinInfo.otherSectionCount === 1 ? '' : 's'} on this
                                  phone.
                                </span>{' '}
                                Local marks in Section {otherJoinSec} will be replaced by the cloud
                                copy when joining.
                              </div>
                            </div>

                            {inspectedJoinInfo.otherSectionCount > 0 && (
                              <label className="pt-2.5 border-t border-amber-200/80 dark:border-amber-700/80 flex items-start gap-2 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={confirmReplaceOnJoin}
                                  onChange={(e) => setConfirmReplaceOnJoin(e.target.checked)}
                                  className="mt-0.5 rounded border-amber-400 text-emerald-600 focus:ring-emerald-500"
                                />
                                <span className="font-semibold text-amber-950 dark:text-amber-100">
                                  I understand my local Section {otherJoinSec} marks on this phone will be replaced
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
                        className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
                      >
                        <span>
                          {busy
                            ? 'Joining & Syncing...'
                            : `Join as Section ${inspectedJoinInfo.assignedSection} Teacher`}
                        </span>
                        <ArrowRight size={16} />
                      </button>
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
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 font-semibold">
                    <AlertCircle size={16} className="text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Partner left. Tap Regenerate Code</span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRegenerateCode}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                  >
                    <RefreshCw size={13} className={clsx(busy && 'animate-spin')} />
                    <span>Regenerate Code</span>
                  </button>
                </div>
              )}

              {/* Pair Code Card */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50/70 dark:from-slate-900 dark:to-indigo-950/40 border border-blue-200/80 dark:border-indigo-800/60 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                    Workspace Pair Code
                  </span>
                  <div className="font-mono text-2xl font-extrabold tracking-widest text-gray-900 dark:text-white mt-0.5">
                    {sync.workspace.pairCode}
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">
                    {sync.partnerMember
                      ? 'Both teachers are paired (2/2 members)'
                      : sync.partnerLeft
                      ? 'Partner left. Tap Regenerate Code to invite a new partner.'
                      : 'Share this 6-character code with the other section teacher'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-800 dark:text-gray-200 hover:bg-gray-50 transition-colors cursor-pointer shadow-2xs"
                  >
                    {copied ? (
                      <>
                        <Check size={14} className="text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy size={14} />
                        <span>Copy Code</span>
                      </>
                    )}
                  </button>

                  {!confirmRegenerate ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmRegenerate(true)}
                      className="p-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:text-blue-600 transition-colors cursor-pointer"
                      title="Regenerate Code"
                    >
                      <RefreshCw size={15} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRegenerateCode}
                      className="px-2.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition-colors cursor-pointer"
                    >
                      Confirm New Code
                    </button>
                  )}
                </div>
              </div>

              {/* Section Assignments */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(['A', 'B'] as SectionType[]).map((sec) => {
                  const member =
                    sec === 'A' ? sync.workspace!.sectionA : sync.workspace!.sectionB;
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
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-bold text-gray-900 dark:text-white">
                          Section {sec} ({getBengaliSection(sec)} শাখা)
                        </span>
                        <span
                          className={clsx(
                            'text-[10px] font-bold px-2 py-0.5 rounded-full',
                            isMe
                              ? 'bg-blue-600 text-white'
                              : member
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                              : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                          )}
                        >
                          {isMe ? 'You (Editable)' : member ? 'Partner (View Only)' : 'Open Slot'}
                        </span>
                      </div>
                      {member ? (
                        <div>
                          <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                            {member.displayName}
                          </p>
                          <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                            {member.email}
                          </p>
                        </div>
                      ) : (
                        <p className="text-xs text-amber-700 dark:text-amber-400 italic py-1">
                          {sync.partnerLeft
                            ? 'Partner left. Tap Regenerate Code'
                            : 'Waiting for partner teacher to join with code...'}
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
                        All changes synced with cloud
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
                        Syncing changes ({sync.pendingCount} pending)...
                      </span>
                    </>
                  )}
                  {sync.status === 'offline' && (
                    <>
                      <CloudOff size={16} className="text-amber-600 dark:text-amber-400" />
                      <span className="font-medium text-amber-800 dark:text-amber-300">
                        Offline mode — marks saved locally &amp; will auto-sync when online
                      </span>
                    </>
                  )}
                  {sync.status === 'connecting' && (
                    <>
                      <Cloud size={16} className="text-blue-500 animate-pulse" />
                      <span className="font-medium text-gray-700 dark:text-gray-300">
                        Connecting to workspace...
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
                    className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Unlink size={14} />
                    <span>Unpair from Workspace</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2 bg-rose-50 dark:bg-rose-950/40 p-2 rounded-xl border border-rose-200 dark:border-rose-800 flex-1">
                    <span className="text-[11px] text-rose-800 dark:text-rose-200 flex-1">
                      Unpair? Both sections&apos; synced marks will remain saved on this phone.
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleUnpair}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer"
                    >
                      Yes, Unpair
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmUnpair(false)}
                      className="px-2 py-1 rounded-lg text-xs text-gray-600 dark:text-gray-300"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSignOut}
                  className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <LogOut size={14} />
                  <span>Sign Out ({sync.user.displayName.split(' ')[0]})</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
