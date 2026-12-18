import React, { useState, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  History,
  RotateCcw,
  AlertTriangle,
  ShieldCheck,
  CheckCircle2,
  X,
  Lock,
} from 'lucide-react';
import { clsx } from 'clsx';
import { db, type ChangeLogEntry, type ChangeLogValue, type Student } from '../db';
import { useSyncState } from '../services/syncService';
import {
  formatChangeLogEntryDescription,
  formatChangeLogTime,
  formatChangeLogValue,
  getChangeLogFieldLabel,
  normalizeFieldValue,
  saveStudentEditsWithChangeLog,
} from '../utils/changeLog';
import { getBengaliSection, toBengaliNum } from '../utils/bengali';
import { beginLocalSave } from '../utils/pendingSaveTracker';

interface PendingUndoConfirm {
  entry: ChangeLogEntry;
  rollLabel: string;
  primaryMessage: string;
  conflictMessage: string | null;
  isDanger: boolean;
}

export default function ChangeLogView() {
  const sync = useSyncState();
  const isPaired = Boolean(sync.workspace && sync.mySection);

  const entries = useLiveQuery(
    () => db.changeLog.orderBy('id').reverse().toArray(),
    []
  );

  const [pendingConfirm, setPendingConfirm] = useState<PendingUndoConfirm | null>(null);
  const [undoingId, setUndoingId] = useState<number | null>(null);
  const [toast, setToast] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!pendingConfirm) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && undoingId === null) {
        setPendingConfirm(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingConfirm, undoingId]);

  const executeUndo = async (entry: ChangeLogEntry) => {
    if (isPaired && sync.mySection && entry.section !== sync.mySection) {
      setToast({
        type: 'error',
        message: 'সহকর্মীর শাখার তথ্য এখান থেকে পরিবর্তন করা যাবে না।',
      });
      return;
    }

    const endLocalSave = beginLocalSave();
    setUndoingId(entry.id ?? -1);

    try {
      const updates: Partial<Student> = {};
      if (entry.field === 'excluded' || entry.field === 'exempt') {
        updates[entry.field] = entry.oldValue === true ? true : undefined;
      } else if (entry.field === 'totalMarks') {
        updates.totalMarks =
          typeof entry.oldValue === 'number' ? entry.oldValue : undefined;
      } else if (entry.field === 'failedSubjects') {
        updates.failedSubjects =
          typeof entry.oldValue === 'number' ? entry.oldValue : undefined;
      } else if (entry.field === 'gpa') {
        updates.gpa = typeof entry.oldValue === 'number' ? entry.oldValue : undefined;
      }

      const { changed } = await saveStudentEditsWithChangeLog({
        section: entry.section,
        roll: entry.roll,
        updates,
      });

      setPendingConfirm(null);
      if (changed) {
        const rollLabel = `${getBengaliSection(entry.section)}-${toBengaliNum(entry.roll)}`;
        setToast({
          type: 'success',
          message: `${rollLabel}: পূর্বের অবস্থায় ফিরিয়ে নেওয়া হয়েছে।`,
        });
      } else {
        setToast({
          type: 'info',
          message: 'বর্তমান মান আগে থেকেই পূর্বের মানের সমান।',
        });
      }
    } catch (err) {
      setPendingConfirm(null);
      setToast({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'পূর্বাবস্থায় ফিরিয়ে নেওয়া যায়নি।',
      });
    } finally {
      setUndoingId(null);
      endLocalSave();
    }
  };

  const handleUndoClick = async (entry: ChangeLogEntry) => {
    if (undoingId !== null) return;
    if (isPaired && sync.mySection && entry.section !== sync.mySection) return;

    const currentStudent = await db.students
      .where('[section+roll]')
      .equals([entry.section, entry.roll])
      .first();

    if (!currentStudent || currentStudent.id === undefined) {
      setToast({
        type: 'error',
        message: 'শিক্ষার্থীর রেকর্ডটি খুঁজে পাওয়া যায়নি।',
      });
      return;
    }

    const rollLabel = `${getBengaliSection(entry.section)}-${toBengaliNum(entry.roll)}`;
    const currentValue: ChangeLogValue = normalizeFieldValue(
      entry.field,
      currentStudent[entry.field]
    );
    const hasChangedSince = currentValue !== entry.newValue;

    const fieldLabel = getChangeLogFieldLabel(entry.field);
    const expectedAfterStr = formatChangeLogValue(entry.field, entry.newValue);
    const currentStr = formatChangeLogValue(entry.field, currentValue);
    const oldStr = formatChangeLogValue(entry.field, entry.oldValue);

    const conflictMessage = hasChangedSince
      ? `রোল ${rollLabel}-এর ${fieldLabel} ওই পরিবর্তনের পর আবার বদলে গেছে (তখন হয়েছিল ${expectedAfterStr}, এখন আছে ${currentStr})। তবুও কি পূর্বের মান ${oldStr}-এ ফিরিয়ে নেবেন?`
      : null;

    if (entry.field === 'exempt') {
      const willBeExempt = entry.oldValue === true;
      const primaryMessage = willBeExempt
        ? `রোল ${rollLabel} কে বিশেষ ছাড় দেওয়া হবে। তিনি Min. Marks ও সর্বোচ্চ ফেইল বিষয়ের সীমা থেকে ছাড় পাবেন, উত্তীর্ণ গণ্য হবেন এবং বিশেষ বিবেচনায় সবার শেষে থাকবেন।`
        : `রোল ${rollLabel}-এর বিশেষ ছাড় বাতিল করা হবে। তিনি সাধারণ নিয়মে Min. Marks ও সর্বোচ্চ ফেইল বিষয়ের সীমা অনুযায়ী মূল্যায়িত হবেন।`;

      setPendingConfirm({
        entry,
        rollLabel,
        primaryMessage,
        conflictMessage,
        isDanger: !willBeExempt,
      });
      return;
    }

    if (entry.field === 'excluded') {
      const willBeExcluded = entry.oldValue === true;
      const primaryMessage = willBeExcluded
        ? `রোল ${rollLabel} কে ফলাফল থেকে বাদ দেওয়া হবে। তিনি র‍্যাংকিং ও ফলাফল তালিকায় গণ্য হবেন না।`
        : `রোল ${rollLabel}-এর বাদ অবস্থা বাতিল করা হবে। তিনি পুনরায় র‍্যাংকিং ও ফলাফল তালিকায় গণ্য হবেন।`;

      setPendingConfirm({
        entry,
        rollLabel,
        primaryMessage,
        conflictMessage,
        isDanger: willBeExcluded,
      });
      return;
    }

    if (conflictMessage) {
      setPendingConfirm({
        entry,
        rollLabel,
        primaryMessage: conflictMessage,
        conflictMessage: null,
        isDanger: false,
      });
      return;
    }

    await executeUndo(entry);
  };

  return (
    <div className="max-w-4xl mx-auto pb-20 space-y-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border-2 border-slate-300 dark:border-slate-700 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 flex items-center justify-center border-2 border-blue-300 dark:border-blue-800 shrink-0">
              <History size={20} />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-slate-950 dark:text-white">
                সাম্প্রতিক পরিবর্তন
              </h1>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                এই ফোনে করা সর্বশেষ {toBengaliNum(200)}টি পরিবর্তনের তালিকা (নতুনগুলো উপরে)
              </p>
            </div>
          </div>
          {entries && entries.length > 0 && (
            <span className="inline-flex items-center self-start sm:self-auto px-2.5 py-1 rounded-lg text-xs font-black bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700">
              মোট {toBengaliNum(entries.length)}টি
            </span>
          )}
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className={clsx(
            'flex items-center justify-between gap-2 px-4 py-3 rounded-xl border-2 text-sm font-bold shadow-xs',
            toast.type === 'success' &&
              'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 dark:border-emerald-700 text-emerald-950 dark:text-emerald-100',
            toast.type === 'error' &&
              'bg-rose-50 dark:bg-rose-950/60 border-rose-400 dark:border-rose-700 text-rose-950 dark:text-rose-100',
            toast.type === 'info' &&
              'bg-amber-50 dark:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-950 dark:text-amber-100'
          )}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <CheckCircle2 size={16} className="shrink-0" />
            ) : (
              <AlertTriangle size={16} className="shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            aria-label="বার্তা বন্ধ করুন"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {entries === undefined ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border-2 border-slate-200 dark:border-slate-800 text-center text-sm font-bold text-slate-600 dark:text-slate-300">
          তালিকা লোড হচ্ছে...
        </div>
      ) : entries.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 sm:p-10 border-2 border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
          <History size={28} className="mx-auto text-slate-600 dark:text-slate-400" />
          <p className="text-sm sm:text-base font-bold text-slate-700 dark:text-slate-300">
            এখনো কোনো পরিবর্তন সংরক্ষিত হয়নি।
          </p>
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
            নম্বর, ফেইল বিষয়, জিপিএ বা বিশেষ ছাড় পরিবর্তন করলে এখানে দেখা যাবে।
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {entries.map((entry, idx) => {
            const isLockedOtherSection = Boolean(
              isPaired && sync.mySection && entry.section !== sync.mySection
            );
            const isWorking = undoingId !== null && undoingId === entry.id;

            return (
              <div
                key={entry.id ?? `${entry.time}-${entry.section}-${entry.roll}-${entry.field}-${idx}`}
                className="bg-white dark:bg-slate-900 rounded-xl px-3.5 py-3 border-2 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 flex items-center justify-between gap-3 shadow-xs transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-sm sm:text-base font-black text-slate-950 dark:text-slate-50 leading-snug">
                    {formatChangeLogEntryDescription(entry)}
                  </p>
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {formatChangeLogTime(entry.time)}
                  </p>
                </div>

                {isLockedOtherSection ? (
                  <span className="inline-flex items-center gap-1 min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 shrink-0">
                    <Lock size={13} />
                    <span>অন্য শাখা</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={undoingId !== null}
                    onClick={() => handleUndoClick(entry)}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg text-xs sm:text-sm font-black bg-blue-50 hover:bg-blue-100 active:bg-blue-200 text-blue-900 dark:bg-blue-950/70 dark:hover:bg-blue-900/80 dark:text-blue-100 border-2 border-blue-300 dark:border-blue-700 transition-colors cursor-pointer shrink-0 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <RotateCcw size={14} className={clsx('shrink-0', isWorking && 'animate-spin')} />
                    <span>পূর্বাবস্থায়</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pendingConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="undo-confirm-title"
          onClick={() => {
            if (undoingId === null) setPendingConfirm(null);
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border-2 border-slate-300 dark:border-slate-700 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center gap-2.5">
                <div
                  className={clsx(
                    'w-9 h-9 rounded-lg border flex items-center justify-center shrink-0',
                    pendingConfirm.entry.field === 'exempt'
                      ? 'bg-teal-100 dark:bg-teal-950 border-teal-400 dark:border-teal-700 text-teal-800 dark:text-teal-200'
                      : 'bg-amber-100 dark:bg-amber-950 border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-200'
                  )}
                >
                  {pendingConfirm.entry.field === 'exempt' ? (
                    <ShieldCheck size={18} />
                  ) : (
                    <AlertTriangle size={18} />
                  )}
                </div>
                <h3
                  id="undo-confirm-title"
                  className="text-lg font-black text-slate-950 dark:text-white"
                >
                  {pendingConfirm.rollLabel} — পূর্বাবস্থায় নিশ্চিতকরণ
                </h3>
              </div>
              <button
                type="button"
                disabled={undoingId !== null}
                onClick={() => setPendingConfirm(null)}
                aria-label="বন্ধ করুন"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3">
              <p
                className={clsx(
                  'text-sm font-semibold leading-relaxed rounded-xl p-3.5 border',
                  pendingConfirm.entry.field === 'exempt'
                    ? 'text-slate-800 dark:text-slate-100 bg-teal-50/70 dark:bg-teal-950/40 border-teal-300 dark:border-teal-800'
                    : 'text-slate-800 dark:text-slate-100 bg-amber-50/70 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800'
                )}
              >
                {pendingConfirm.primaryMessage}
              </p>

              {pendingConfirm.conflictMessage && (
                <p className="text-sm font-semibold leading-relaxed text-amber-950 dark:text-amber-100 bg-amber-50 dark:bg-amber-950/50 border border-amber-400 dark:border-amber-700 rounded-xl p-3.5">
                  {pendingConfirm.conflictMessage}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={undoingId !== null}
                onClick={() => setPendingConfirm(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl text-sm font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 cursor-pointer disabled:opacity-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={undoingId !== null}
                onClick={() => executeUndo(pendingConfirm.entry)}
                className={clsx(
                  'min-h-[40px] px-4 py-2 rounded-xl text-sm font-black text-white cursor-pointer transition-colors disabled:opacity-60',
                  pendingConfirm.isDanger
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : pendingConfirm.entry.field === 'exempt'
                    ? 'bg-teal-600 hover:bg-teal-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                )}
              >
                নিশ্চিত করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
