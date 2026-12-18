import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Camera,
  BookmarkPlus,
  Download,
  Trash2,
  FolderOpen,
  X,
  Loader2,
  AlertTriangle,
  Lock,
  CheckCircle2,
} from 'lucide-react';
import { db, type Snapshot } from '../db';
import { useSyncState } from '../services/syncService';
import {
  deleteSnapshotById,
  exportSnapshotAsJson,
  loadSnapshotById,
  saveCurrentSnapshot,
} from '../utils/snapshots';

interface SnapshotsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotice: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function SnapshotsModal({
  isOpen,
  onClose,
  onNotice,
}: SnapshotsModalProps) {
  const sync = useSyncState();
  const isPaired = Boolean(sync.workspace && sync.mySection);
  const mySection = isPaired ? sync.mySection : null;

  const snapshots = useLiveQuery(async () => {
    const list = await db.snapshots.toArray();
    return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, []);

  const [isSaving, setIsSaving] = useState(false);
  const [confirmLoadId, setConfirmLoadId] = useState<number | null>(null);
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSaveSnapshot = async () => {
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const { snapshot } = await saveCurrentSnapshot({ mySection });
      onNotice('success', `স্ন্যাপশট সেভ হয়েছে: ${snapshot.name}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'স্ন্যাপশট সেভ করতে ব্যর্থ হয়েছে।');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmLoad = async (snap: Snapshot) => {
    if (!snap.id) return;
    setLoadingId(snap.id);
    setErrorMsg(null);
    try {
      const { backupFileName } = await loadSnapshotById(snap.id, { mySection });
      setConfirmLoadId(null);
      onNotice(
        'success',
        `স্ন্যাপশট লোড হয়েছে (${snap.name})। এর আগে ব্যাকআপ ডাউনলোড হয়েছে: ${backupFileName}`
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'স্ন্যাপশট লোড করতে ব্যর্থ হয়েছে।');
    } finally {
      setLoadingId(null);
    }
  };

  const handleConfirmDelete = async (id: number) => {
    setDeletingId(id);
    setErrorMsg(null);
    try {
      await deleteSnapshotById(id);
      setConfirmDeleteId(null);
      onNotice('info', 'স্ন্যাপশটটি মুছে ফেলা হয়েছে।');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'স্ন্যাপশট মুছতে সমস্যা হয়েছে।');
    } finally {
      setDeletingId(null);
    }
  };

  const handleExport = (snap: Snapshot) => {
    try {
      const fileName = exportSnapshotAsJson(snap);
      onNotice('success', `স্ন্যাপশট এক্সপোর্ট হয়েছে: ${fileName}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'এক্সপোর্ট করতে সমস্যা হয়েছে।');
    }
  };

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString('bn-BD', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="snapshots-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-xl w-full max-h-[88vh] flex flex-col shadow-2xl border-2 border-slate-400 dark:border-slate-600 overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b-2 border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0 border-2 border-blue-300 dark:border-blue-700">
              <Camera size={18} />
            </div>
            <div>
              <h4
                id="snapshots-modal-title"
                className="text-base sm:text-lg font-black text-slate-950 dark:text-white leading-tight"
              >
                স্ন্যাপশটসমূহ
              </h4>
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                শ্রেণি ও পরীক্ষা অনুযায়ী লোকাল ডাটা সংরক্ষণ, লোড ও এক্সপোর্ট করুন
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="বন্ধ করুন"
          >
            <X size={18} />
          </button>
        </div>

        {/* Save current snapshot + Paired info */}
        <div className="p-3.5 sm:px-5 bg-slate-50 dark:bg-slate-800/60 border-b-2 border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2.5">
          {isPaired && sync.mySection ? (
            <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900 dark:text-blue-200">
              <Lock size={14} className="shrink-0 text-blue-700 dark:text-blue-300" />
              <span>যুগল মোড: কেবল শাখা {sync.mySection === 'A' ? 'ক' : 'খ'} সেভ/লোড হবে</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 size={14} className="shrink-0" />
              <span>একক মোড: উভয় শাখা (ক + খ) সেভ/লোড হবে</span>
            </div>
          )}

          <button
            type="button"
            disabled={isSaving}
            onClick={handleSaveSnapshot}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-black bg-blue-600 hover:bg-blue-700 text-white shadow-xs cursor-pointer disabled:opacity-60"
          >
            {isSaving ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                <span>সেভ হচ্ছে...</span>
              </>
            ) : (
              <>
                <BookmarkPlus size={14} />
                <span>বর্তমান স্ন্যাপশট সেভ করুন</span>
              </>
            )}
          </button>
        </div>

        {errorMsg && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-red-50 dark:bg-red-950/70 border-2 border-red-500 text-xs font-bold text-red-900 dark:text-red-100 flex items-center gap-2">
            <AlertTriangle size={16} className="shrink-0 text-red-600 dark:text-red-300" />
            <span className="flex-1">{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              aria-label="ত্রুটি বন্ধ করুন"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-red-100 dark:hover:bg-red-900 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* Snapshot List */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-2.5">
          {snapshots === undefined ? (
            <div className="text-center py-10 text-xs font-bold text-slate-600 dark:text-slate-300">
              স্ন্যাপশট লোড হচ্ছে...
            </div>
          ) : snapshots.length === 0 ? (
            <div className="text-center py-10 px-4 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 space-y-2">
              <Camera size={28} className="mx-auto text-slate-600 dark:text-slate-400" />
              <p className="text-sm font-black text-slate-800 dark:text-slate-200">
                কোনো স্ন্যাপশট এখনো সেভ করা নেই
              </p>
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                উপরের বাটনে চাপ দিয়ে বর্তমান শ্রেণি ও পরীক্ষার ডাটা স্ন্যাপশট হিসেবে সংরক্ষণ করতে
                পারেন।
              </p>
            </div>
          ) : (
            snapshots.map((snap) => {
              const snapId = snap.id!;
              const isLoadConfirming = confirmLoadId === snapId;
              const isDeleteConfirming = confirmDeleteId === snapId;
              const isIncompatiblePaired =
                isPaired &&
                sync.mySection &&
                snap.scope !== 'BOTH' &&
                snap.scope !== sync.mySection;

              return (
                <div
                  key={snapId}
                  className="rounded-xl border-2 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/80 p-3 sm:p-3.5 space-y-2.5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <h5 className="text-sm sm:text-base font-black text-slate-950 dark:text-white leading-snug">
                        {snap.name}
                      </h5>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-xs font-bold text-slate-600 dark:text-slate-300">
                        <span
                          className={`px-2 py-0.5 rounded border font-black ${
                            snap.scope === 'BOTH'
                              ? 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-200 dark:border-emerald-700'
                              : 'bg-blue-100 text-blue-900 border-blue-300 dark:bg-blue-950 dark:text-blue-200 dark:border-blue-700'
                          }`}
                        >
                          {snap.scope === 'BOTH' ? 'উভয় শাখা (ক+খ)' : `শাখা ${snap.scope === 'A' ? 'ক' : 'খ'}`}
                        </span>
                        <span>•</span>
                        <span>{snap.studentCount} জন শিক্ষার্থী</span>
                        <span>•</span>
                        <span>{formatDate(snap.createdAt)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        disabled={Boolean(isIncompatiblePaired) || loadingId === snapId}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setConfirmLoadId(isLoadConfirming ? null : snapId);
                        }}
                        title={
                          isIncompatiblePaired
                            ? `কেবল শাখা ${snap.scope === 'A' ? 'ক' : 'খ'}-এর জন্য তৈরি`
                            : 'স্ন্যাপশট লোড করুন'
                        }
                        className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <FolderOpen size={13} />
                        <span>লোড</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExport(snap)}
                        className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-extrabold bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 dark:text-white dark:border-slate-600 cursor-pointer"
                      >
                        <Download size={13} />
                        <span>এক্সপোর্ট</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setConfirmLoadId(null);
                          setConfirmDeleteId(isDeleteConfirming ? null : snapId);
                        }}
                        className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-extrabold bg-red-50 hover:bg-red-100 text-red-700 border border-red-300 dark:bg-red-950/60 dark:hover:bg-red-950 dark:text-red-300 dark:border-red-700 cursor-pointer"
                      >
                        <Trash2 size={13} />
                        <span>মুছুন</span>
                      </button>
                    </div>
                  </div>

                  {/* Inline Load Confirmation */}
                  {isLoadConfirming && (
                    <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border-2 border-amber-400 dark:border-amber-700 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-amber-950 dark:text-amber-100">
                        লোড করার আগে স্বয়ংক্রিয়ভাবে বর্তমান ডাটার ব্যাকআপ ডাউনলোড হবে এবং ওয়ার্কিং
                        ডাটা প্রতিস্থাপিত হবে।
                      </span>
                      <div className="flex items-center gap-1.5 ml-auto">
                        <button
                          type="button"
                          disabled={loadingId === snapId}
                          onClick={() => setConfirmLoadId(null)}
                          className="min-h-[40px] px-3 py-1.5 rounded font-bold bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white cursor-pointer"
                        >
                          বাতিল
                        </button>
                        <button
                          type="button"
                          disabled={loadingId === snapId}
                          onClick={() => handleConfirmLoad(snap)}
                          className="inline-flex items-center gap-1 min-h-[40px] px-3.5 py-1.5 rounded font-black bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                        >
                          {loadingId === snapId ? (
                            <>
                              <Loader2 size={12} className="animate-spin" />
                              <span>লোড হচ্ছে...</span>
                            </>
                          ) : (
                            <span>হ্যাঁ, লোড করুন</span>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Delete Confirmation */}
                  {isDeleteConfirming && (
                    <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/60 border-2 border-red-400 dark:border-red-700 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-red-950 dark:text-red-100">
                        এই স্ন্যাপশটটি স্থায়ীভাবে মুছে ফেলতে চান?
                      </span>
                      <div className="flex items-center gap-1.5 ml-auto">
                        <button
                          type="button"
                          disabled={deletingId === snapId}
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[40px] px-3 py-1.5 rounded font-bold bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white cursor-pointer"
                        >
                          বাতিল
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === snapId}
                          onClick={() => handleConfirmDelete(snapId)}
                          className="inline-flex items-center gap-1 min-h-[40px] px-3.5 py-1.5 rounded font-black bg-red-600 hover:bg-red-700 text-white cursor-pointer"
                        >
                          {deletingId === snapId ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <span>হ্যাঁ, মুছুন</span>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
