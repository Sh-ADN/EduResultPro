import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { type Student } from '../db';
import { clsx } from 'clsx';
import { CheckCircle2, Save, Trophy, Medal, Lock, ShieldCheck, X, UserX } from 'lucide-react';
import {
  formatStudentRoll,
  getBengaliSection,
  getGpaGrade,
  toAsciiDigits,
  toBengaliNum,
} from '../utils/bengali';
import { CATEGORY_DEFINITIONS } from '../types/student';
import { classifyStudent } from '../utils/engine';
import { saveStudentEditsWithChangeLog } from '../utils/changeLog';
import { beginLocalSave, setPendingDebounce } from '../utils/pendingSaveTracker';
import {
  GPA_DECIMAL_PLACES,
  MAX_GPA,
  MAX_TOTAL_MARKS,
  MIN_GPA,
  MIN_TOTAL_MARKS,
} from '../constants/limits';

interface StudentRowProps {
  student: Student;
  rank?: number; // True section-wide serial rank (1-indexed)
  readOnly?: boolean;
  isGpaClass?: boolean;
  isClass10?: boolean;
  minMarks?: number;
  maxFailedSubjects?: number | null;
  key?: React.Key;
}

interface MarksValidationResult {
  isValid: boolean;
  value?: number;
  error?: string;
}

interface GpaValidationResult {
  isValid: boolean;
  value?: number;
  roundedValue?: number;
  hasUpToTwoDecimals: boolean;
  error?: string;
}

const MARKS_ERROR_MSG = `${toBengaliNum(MIN_TOTAL_MARKS)}–${toBengaliNum(MAX_TOTAL_MARKS)} এর মধ্যে পূর্ণ সংখ্যা দিন`;
const GPA_ERROR_MSG = `${toBengaliNum(MIN_GPA)}–${toBengaliNum(MAX_GPA)} এর মধ্যে জিপিএ দিন`;

function validateTotalMarksInput(raw: string): MarksValidationResult {
  const trimmed = toAsciiDigits(raw).trim();
  if (trimmed === '') {
    return { isValid: true, value: undefined };
  }
  // Strict whole-number ASCII digits only (rejects decimals, negatives, letters, 1e3)
  if (!/^\d+$/.test(trimmed)) {
    return { isValid: false, error: MARKS_ERROR_MSG };
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < MIN_TOTAL_MARKS || num > MAX_TOTAL_MARKS) {
    return { isValid: false, error: MARKS_ERROR_MSG };
  }
  return { isValid: true, value: num };
}

function validateGpaInput(raw: string): GpaValidationResult {
  const trimmed = toAsciiDigits(raw).trim();
  if (trimmed === '') {
    return {
      isValid: true,
      value: undefined,
      roundedValue: undefined,
      hasUpToTwoDecimals: true,
    };
  }
  // Positive decimal syntax only (rejects negatives, letters, scientific notation like 1e3)
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) {
    return { isValid: false, hasUpToTwoDecimals: false, error: GPA_ERROR_MSG };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < MIN_GPA || num > MAX_GPA) {
    return { isValid: false, hasUpToTwoDecimals: false, error: GPA_ERROR_MSG };
  }
  const dotIndex = trimmed.indexOf('.');
  const decimalLength = dotIndex === -1 ? 0 : trimmed.length - dotIndex - 1;
  const roundedValue = Number(num.toFixed(GPA_DECIMAL_PLACES));
  return {
    isValid: true,
    value: num,
    roundedValue,
    hasUpToTwoDecimals: decimalLength <= GPA_DECIMAL_PLACES,
  };
}

function areStudentRowPropsEqual(prev: StudentRowProps, next: StudentRowProps): boolean {
  return (
    prev.rank === next.rank &&
    prev.readOnly === next.readOnly &&
    prev.isGpaClass === next.isGpaClass &&
    prev.isClass10 === next.isClass10 &&
    prev.minMarks === next.minMarks &&
    prev.maxFailedSubjects === next.maxFailedSubjects &&
    prev.student.id === next.student.id &&
    prev.student.roll === next.student.roll &&
    prev.student.section === next.student.section &&
    prev.student.totalMarks === next.student.totalMarks &&
    prev.student.failedSubjects === next.student.failedSubjects &&
    prev.student.gpa === next.student.gpa &&
    prev.student.exempt === next.student.exempt &&
    prev.student.excluded === next.student.excluded
  );
}

const StudentRow = React.memo(function StudentRow({
  student,
  rank,
  readOnly = false,
  isGpaClass = false,
  isClass10 = false,
  minMarks = 0,
  maxFailedSubjects = null,
}: StudentRowProps) {
  const [totalMarks, setTotalMarks] = useState<string>(
    student.totalMarks !== undefined && student.totalMarks !== null
      ? String(student.totalMarks)
      : ''
  );
  const [gpa, setGpa] = useState<string>(
    student.gpa !== undefined && student.gpa !== null
      ? student.gpa.toFixed(GPA_DECIMAL_PLACES)
      : ''
  );
  const [failedSubjects, setFailedSubjects] = useState<number | undefined>(student.failedSubjects);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [exemptSheetStep, setExemptSheetStep] = useState<'closed' | 'action' | 'confirm'>('closed');
  const [confirmActionType, setConfirmActionType] = useState<'exempt' | 'excluded'>('exempt');
  const [isPressingRollBadge, setIsPressingRollBadge] = useState(false);

  const marksFocusedRef = useRef(false);
  const gpaFocusedRef = useRef(false);
  const marksInputRef = useRef<HTMLInputElement | null>(null);
  const gpaInputRef = useRef<HTMLInputElement | null>(null);
  const lastFocusedInputRef = useRef<'marks' | 'gpa' | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveStatusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastTouchTimestampRef = useRef<number>(0);

  const studentRef = useRef(student);
  studentRef.current = student;
  const totalMarksRef = useRef(totalMarks);
  totalMarksRef.current = totalMarks;
  const gpaRef = useRef(gpa);
  gpaRef.current = gpa;

  // Sync each field independently from the saved record so an invalid value in one box
  // is never silently overwritten when another field updates.
  useEffect(() => {
    if (marksFocusedRef.current) return;
    setTotalMarks(
      student.totalMarks !== undefined && student.totalMarks !== null
        ? String(student.totalMarks)
        : ''
    );
  }, [student.totalMarks]);

  useEffect(() => {
    if (gpaFocusedRef.current) return;
    setGpa(
      student.gpa !== undefined && student.gpa !== null
        ? student.gpa.toFixed(GPA_DECIMAL_PLACES)
        : ''
    );
  }, [student.gpa]);

  useEffect(() => {
    setFailedSubjects(student.failedSubjects);
  }, [student.failedSubjects]);

  useEffect(() => {
    if (readOnly) {
      setExemptSheetStep('closed');
    }
  }, [readOnly]);

  useEffect(() => {
    if (exemptSheetStep === 'closed') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExemptSheetStep('closed');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [exemptSheetStep]);

  const rowTrackerKey = `${student.section}_${student.roll}`;

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (saveStatusTimerRef.current) clearTimeout(saveStatusTimerRef.current);
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      setPendingDebounce(rowTrackerKey, false);
    };
  }, [rowTrackerKey]);

  const clearDebounceTimer = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setPendingDebounce(rowTrackerKey, false);
  }, [rowTrackerKey]);

  const saveToDb = useCallback(
    async (updated: Partial<Student>) => {
      if (!student.id || readOnly) return;
      const endLocalSave = beginLocalSave();
      setSaveStatus('saving');
      if (saveStatusTimerRef.current) {
        clearTimeout(saveStatusTimerRef.current);
        saveStatusTimerRef.current = null;
      }

      try {
        await saveStudentEditsWithChangeLog({
          section: student.section === 'B' ? 'B' : 'A',
          roll: student.roll,
          updates: updated,
        });
        setSaveStatus('saved');

        saveStatusTimerRef.current = setTimeout(() => {
          setSaveStatus('idle');
          saveStatusTimerRef.current = null;
        }, 1800);
      } catch {
        setSaveStatus('idle');
      } finally {
        endLocalSave();
      }
    },
    [student.id, student.section, student.roll, readOnly]
  );

  // Single unified save path for text boxes (called by either 800ms debounce OR blur, never both)
  const commitTextInputs = useCallback(
    (marksRaw: string, gpaRaw: string, options?: { fromDebounce?: boolean }) => {
      clearDebounceTimer();
      if (readOnly) return;

      const currentStudent = studentRef.current;
      const marksCheck = validateTotalMarksInput(marksRaw);
      const gpaCheck = validateGpaInput(gpaRaw);

      let hasChanges = false;
      const updates: Partial<Student> = {};

      if (marksCheck.isValid && marksCheck.value !== currentStudent.totalMarks) {
        updates.totalMarks = marksCheck.value;
        hasChanges = true;
      }

      if (
        isGpaClass &&
        currentStudent.failedSubjects === 0 &&
        currentStudent.exempt !== true &&
        gpaCheck.isValid &&
        (!options?.fromDebounce || gpaCheck.hasUpToTwoDecimals) &&
        gpaCheck.roundedValue !== currentStudent.gpa
      ) {
        updates.gpa = gpaCheck.roundedValue;
        hasChanges = true;
      }

      if (hasChanges) {
        saveToDb(updates);
      }
    },
    [clearDebounceTimer, isGpaClass, readOnly, saveToDb]
  );

  const scheduleDebouncedSave = useCallback(
    (nextMarks: string, nextGpa: string) => {
      if (readOnly) return;
      clearDebounceTimer();
      setPendingDebounce(rowTrackerKey, true);
      debounceTimerRef.current = setTimeout(() => {
        commitTextInputs(nextMarks, nextGpa, { fromDebounce: true });
      }, 800);
    },
    [clearDebounceTimer, commitTextInputs, readOnly, rowTrackerKey]
  );

  const handleTotalMarksChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = e.target.value;
    setTotalMarks(nextVal);
    if (saveStatus === 'saved') setSaveStatus('idle');
    scheduleDebouncedSave(nextVal, gpaRef.current);
  };

  const handleGpaChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = e.target.value;
    setGpa(nextVal);
    if (saveStatus === 'saved') setSaveStatus('idle');
    scheduleDebouncedSave(totalMarksRef.current, nextVal);
  };

  const handleTotalMarksBlur = () => {
    marksFocusedRef.current = false;
    if (readOnly) return;

    const marksCheck = validateTotalMarksInput(totalMarksRef.current);
    let normalizedMarks = totalMarksRef.current;
    if (marksCheck.isValid) {
      normalizedMarks = marksCheck.value !== undefined ? String(marksCheck.value) : '';
      if (normalizedMarks !== totalMarksRef.current) {
        setTotalMarks(normalizedMarks);
      }
    }
    commitTextInputs(normalizedMarks, gpaRef.current);
  };

  const handleGpaBlur = () => {
    gpaFocusedRef.current = false;
    if (readOnly) return;

    const gpaCheck = validateGpaInput(gpaRef.current);
    let normalizedGpa = gpaRef.current;
    if (gpaCheck.isValid) {
      normalizedGpa =
        gpaCheck.roundedValue !== undefined
          ? gpaCheck.roundedValue.toFixed(GPA_DECIMAL_PLACES)
          : '';
      if (normalizedGpa !== gpaRef.current) {
        setGpa(normalizedGpa);
      }
    }
    commitTextInputs(totalMarksRef.current, normalizedGpa);
  };

  const handleFailedSubjectMouseDown = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (readOnly) {
      lastFocusedInputRef.current = null;
      return;
    }
    const active = document.activeElement;
    if (marksInputRef.current && active === marksInputRef.current) {
      lastFocusedInputRef.current = 'marks';
    } else if (gpaInputRef.current && active === gpaInputRef.current) {
      lastFocusedInputRef.current = 'gpa';
    } else {
      lastFocusedInputRef.current = null;
    }
  };

  const handleFailedSubjectsClick = (num: number) => {
    if (readOnly) {
      lastFocusedInputRef.current = null;
      return;
    }
    const nextVal = failedSubjects === num ? undefined : num;
    setFailedSubjects(nextVal);
    // Keep stored GPA intact when failedSubjects > 0; only failedSubjects changes.
    saveToDb({ failedSubjects: nextVal });

    const prevFocused = lastFocusedInputRef.current;
    lastFocusedInputRef.current = null;
    if (prevFocused) {
      const target = prevFocused === 'marks' ? marksInputRef.current : gpaInputRef.current;
      if (target && target.isConnected && document.activeElement !== target) {
        target.focus({ preventScroll: true });
      }
    }
  };

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressStartPosRef.current = null;
    setIsPressingRollBadge(false);
  }, []);

  const openExemptSheet = useCallback(() => {
    if (readOnly) return;
    setExemptSheetStep('action');
  }, [readOnly]);

  const handleRollBadgePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (readOnly) return;
    if (e.pointerType === 'touch') {
      lastTouchTimestampRef.current = Date.now();
    }
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    clearLongPressTimer();
    pressStartPosRef.current = { x: e.clientX, y: e.clientY };
    setIsPressingRollBadge(true);
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      pressStartPosRef.current = null;
      setIsPressingRollBadge(false);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(35);
      }
      openExemptSheet();
    }, 1000);
  };

  const handleRollBadgePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pressStartPosRef.current || !longPressTimerRef.current) return;
    const dx = e.clientX - pressStartPosRef.current.x;
    const dy = e.clientY - pressStartPosRef.current.y;
    if (Math.hypot(dx, dy) > 8) {
      clearLongPressTimer();
    }
  };

  const handleRollBadgeTouchStart = () => {
    lastTouchTimestampRef.current = Date.now();
  };

  const handleRollBadgeTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!pressStartPosRef.current || !longPressTimerRef.current || e.touches.length === 0) return;
    const touch = e.touches[0];
    const dx = touch.clientX - pressStartPosRef.current.x;
    const dy = touch.clientY - pressStartPosRef.current.y;
    if (Math.hypot(dx, dy) > 8) {
      clearLongPressTimer();
    }
  };

  const handleRollBadgeContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const nativePointerType = (e.nativeEvent as PointerEvent | undefined)?.pointerType;
    const isTouchContextMenu =
      nativePointerType === 'touch' ||
      (nativePointerType !== 'mouse' && Date.now() - lastTouchTimestampRef.current < 1500);
    if (!isTouchContextMenu && !readOnly) {
      clearLongPressTimer();
      openExemptSheet();
    }
  };

  const handleConfirmExemptChange = () => {
    if (readOnly) return;
    const nextExempt = student.exempt === true ? undefined : true;
    setExemptSheetStep('closed');
    saveToDb({ exempt: nextExempt });
  };

  const handleConfirmExcludedChange = () => {
    if (readOnly) return;
    const nextExcluded = student.excluded === true ? undefined : true;
    setExemptSheetStep('closed');
    if (nextExcluded === true && student.exempt === true) {
      saveToDb({ excluded: true, exempt: undefined });
    } else {
      saveToDb({ excluded: nextExcluded });
    }
  };

  const marksValidation = validateTotalMarksInput(totalMarks);
  const gpaValidation = validateGpaInput(gpa);

  const isExemptSaved = student.exempt === true;
  const isExcludedSaved = student.excluded === true;
  const hasSavedMarks =
    student.totalMarks !== undefined && student.totalMarks !== null && !isNaN(student.totalMarks);
  const hasSavedOtherData =
    (student.failedSubjects !== undefined &&
      student.failedSubjects !== null &&
      !isNaN(student.failedSubjects)) ||
    (student.gpa !== undefined && student.gpa !== null && !isNaN(student.gpa));
  const rollLabel = `${getBengaliSection(student.section)}-${toBengaliNum(student.roll)}`;
  const showGpaInput = isGpaClass && failedSubjects === 0 && !isExemptSaved;

  // Derive category badge and hints strictly from the SAVED student record,
  // never from un-saved or invalid text currently typed in the boxes.
  const classification = classifyStudent(
    {
      totalMarks: student.totalMarks,
      failedSubjects: student.failedSubjects,
      gpa: student.gpa,
      exempt: student.exempt,
      excluded: student.excluded,
    },
    {
      minMarks,
      maxFailedSubjects,
      isGpaClass,
    }
  );

  const category = classification.category;
  const categoryMeta = CATEGORY_DEFINITIONS[category];

  const isMerit = category === 'merit';
  const isNotPassed = category === 'not_passed';
  const isExemptPassed = !isExcludedSaved && student.exempt === true && !classification.isIncomplete;
  const isConsWithFails =
    !isExemptPassed &&
    (category === 'first_consideration' ||
      category === 'second_consideration' ||
      category === 'special_consideration');
  const needsGpaHint =
    !isExcludedSaved &&
    isGpaClass &&
    student.exempt !== true &&
    student.failedSubjects === 0 &&
    student.totalMarks !== undefined &&
    student.totalMarks !== null &&
    !isNaN(student.totalMarks) &&
    (student.gpa === undefined || student.gpa === null || isNaN(student.gpa));

  const isMarksMatchingSaved =
    marksValidation.isValid && marksValidation.value === student.totalMarks;
  const isGpaMatchingSaved =
    !showGpaInput ||
    (gpaValidation.isValid && gpaValidation.value === student.gpa);
  const allBoxesMatchSaved = isMarksMatchingSaved && isGpaMatchingSaved;

  return (
    <div
      className={clsx(
        'flex flex-col lg:flex-row items-start lg:items-center p-3 sm:p-3.5 mb-2 rounded-xl shadow-xs transition-all duration-150 gap-3 sm:gap-4 border-2',
        isExcludedSaved &&
          'opacity-60 border-gray-300 dark:border-gray-600 bg-gray-100/80 dark:bg-slate-900/70',
        !isExcludedSaved &&
          isNotPassed &&
          'border-rose-500 dark:border-rose-500 bg-rose-50/70 dark:bg-rose-950/35 hover:border-rose-600 shadow-rose-500/10',
        !isExcludedSaved &&
          isExemptPassed &&
          'border-teal-500 dark:border-teal-500 bg-teal-50/60 dark:bg-teal-950/35 hover:border-teal-600 shadow-teal-500/10',
        !isExcludedSaved &&
          isMerit &&
          'border-blue-500 dark:border-blue-500 bg-blue-50/60 dark:bg-slate-900 hover:border-blue-600 shadow-blue-500/10',
        !isExcludedSaved &&
          isConsWithFails &&
          'border-amber-500 dark:border-amber-500 bg-amber-50/60 dark:bg-amber-950/40 hover:border-amber-600 shadow-amber-500/10',
        !isExcludedSaved &&
          category === 'pending' &&
          student.exempt !== true &&
          'border-gray-300 dark:border-gray-600 bg-white dark:bg-slate-900 hover:border-gray-400 dark:hover:border-gray-500',
        !isExcludedSaved &&
          category === 'pending' &&
          student.exempt === true &&
          'border-teal-400 dark:border-teal-700 bg-teal-50/30 dark:bg-slate-900'
      )}
    >
      {/* Student Identification: Roll, True Rank Badge, Category & Exempt Badges */}
      <div className="w-full lg:w-4/12 flex items-center justify-between lg:justify-start gap-2.5 flex-wrap sm:flex-nowrap">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          {/* True Section Rank Badge */}
          {rank !== undefined ? (
            <div
              className={clsx(
                'flex items-center gap-1 font-black rounded-lg px-2.5 py-1 text-xs sm:text-sm shrink-0 shadow-xs border-2 tabular-nums transition-transform',
                rank === 1 &&
                  'bg-amber-200 dark:bg-amber-900 text-amber-950 dark:text-amber-100 border-amber-500 font-black',
                rank === 2 &&
                  'bg-slate-200 dark:bg-slate-800 text-slate-950 dark:text-slate-100 border-slate-500 font-black',
                rank === 3 &&
                  'bg-orange-200 dark:bg-orange-950 text-orange-950 dark:text-orange-100 border-orange-500 font-black',
                rank > 3 &&
                  'bg-blue-100 dark:bg-blue-950 text-blue-950 dark:text-blue-100 border-blue-400 dark:border-blue-700'
              )}
              title={`শাখাগত মেধাক্রম: #${toBengaliNum(rank)}`}
            >
              {rank === 1 && <Trophy size={14} className="text-amber-800 dark:text-amber-300 shrink-0" />}
              {rank === 2 && <Medal size={14} className="text-slate-800 dark:text-slate-300 shrink-0" />}
              {rank === 3 && <Medal size={14} className="text-orange-800 dark:text-orange-300 shrink-0" />}
              <span>#{toBengaliNum(rank)}</span>
            </div>
          ) : (
            <span
              className="text-xs font-bold text-gray-600 dark:text-gray-300 px-2.5 py-1 rounded-lg border-2 border-dashed border-gray-300 dark:border-gray-600 shrink-0"
              title="এখনো মেধাক্রম নির্ধারিত হয়নি (সম্পূর্ণ নম্বর দিন)"
            >
              —
            </span>
          )}

          {/* Roll Number Badge (Long press ~1000ms or right-click to manage বিশেষ ছাড়) */}
          <div className="flex flex-col min-w-0 flex-1">
            <div
              onPointerDown={handleRollBadgePointerDown}
              onPointerMove={handleRollBadgePointerMove}
              onPointerUp={clearLongPressTimer}
              onPointerCancel={clearLongPressTimer}
              onPointerLeave={clearLongPressTimer}
              onTouchStart={handleRollBadgeTouchStart}
              onTouchMove={handleRollBadgeTouchMove}
              onTouchEnd={clearLongPressTimer}
              onTouchCancel={clearLongPressTimer}
              onContextMenu={handleRollBadgeContextMenu}
              className={clsx(
                'inline-flex w-fit items-center rounded-lg px-1.5 py-0.5 -mx-1.5 select-none [-webkit-user-select:none] [-webkit-touch-callout:none] transition-colors',
                isPressingRollBadge && 'bg-teal-100/80 dark:bg-teal-900/50'
              )}
            >
              <span className="font-black text-gray-950 dark:text-white text-base sm:text-lg leading-tight tracking-tight">
                রোল {toBengaliNum(student.roll)}{' '}
                <span className="text-blue-700 dark:text-blue-400 font-black">
                  ({formatStudentRoll(student.roll, student.section, isClass10)})
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* Visible Status Badges (derived strictly from SAVED student record) */}
        <div className="flex items-center gap-1.5 shrink-0 lg:ml-auto flex-wrap justify-end">
          {isExcludedSaved && (
            <button
              type="button"
              disabled={readOnly}
              onClick={openExemptSheet}
              title={readOnly ? undefined : 'বাদ অবস্থা পরিবর্তন করতে ট্যাপ করুন'}
              className={clsx(
                'inline-flex items-center gap-1 min-h-[40px] text-xs font-black px-2.5 py-1 rounded-md border-2 bg-rose-100 dark:bg-rose-950 text-rose-950 dark:text-rose-200 border-rose-500 dark:border-rose-600 whitespace-nowrap transition-colors',
                readOnly
                  ? 'cursor-default'
                  : 'cursor-pointer hover:bg-rose-200 dark:hover:bg-rose-900'
              )}
            >
              <UserX size={13} className="shrink-0" />
              বাদ
            </button>
          )}

          {isExemptSaved && (
            <button
              type="button"
              disabled={readOnly}
              onClick={openExemptSheet}
              title={readOnly ? undefined : 'বিশেষ ছাড় পরিবর্তন করতে ট্যাপ করুন'}
              className={clsx(
                'inline-flex items-center gap-1 min-h-[40px] text-xs font-black px-2.5 py-1 rounded-md border-2 bg-teal-100 dark:bg-teal-950 text-teal-950 dark:text-teal-200 border-teal-500 dark:border-teal-600 whitespace-nowrap transition-colors',
                readOnly
                  ? 'cursor-default'
                  : 'cursor-pointer hover:bg-teal-200 dark:hover:bg-teal-900'
              )}
            >
              <ShieldCheck size={13} className="shrink-0" />
              বিশেষ ছাড়
            </button>
          )}

          {needsGpaHint && (
            <span className="text-xs font-black px-2 py-0.5 rounded-md border-2 bg-purple-100 dark:bg-purple-950 text-purple-950 dark:text-purple-200 border-purple-400 dark:border-purple-600 whitespace-nowrap">
              GPA বাকি
            </span>
          )}

          {category !== 'pending' && (
            <span
              className={clsx(
                'text-xs font-black px-2.5 py-0.5 rounded-md shrink-0 border-2 whitespace-nowrap',
                category === 'merit' &&
                  'bg-emerald-100 dark:bg-emerald-950 text-emerald-950 dark:text-emerald-200 border-emerald-400 dark:border-emerald-700',
                category === 'first_consideration' &&
                  'bg-amber-100 dark:bg-amber-950 text-amber-950 dark:text-amber-200 border-amber-400 dark:border-amber-700',
                category === 'second_consideration' &&
                  'bg-orange-100 dark:bg-orange-950 text-orange-950 dark:text-orange-200 border-orange-400 dark:border-orange-700',
                category === 'special_consideration' &&
                  'bg-indigo-100 dark:bg-indigo-950 text-indigo-950 dark:text-indigo-200 border-indigo-400 dark:border-indigo-700',
                category === 'not_passed' &&
                  'bg-rose-100 dark:bg-rose-950 text-rose-950 dark:text-rose-200 border-rose-500 dark:border-rose-700'
              )}
            >
              {categoryMeta.shortLabel}
            </span>
          )}
        </div>
      </div>

      {/* Input controls: Marks, GPA (only for 0 fail in Class 9 & 10 when not exempt), Failed Subjects Buttons, Exempt Toggle, and Save Status */}
      <div className="w-full lg:w-8/12 flex flex-col sm:flex-row gap-3 sm:gap-4 items-start sm:items-center justify-between">
        <div className="flex items-start gap-2.5 sm:gap-3 w-full sm:w-auto flex-wrap">
          {/* Total Marks Input */}
          <div className="flex flex-col gap-1 w-full sm:w-auto">
            <label
              htmlFor={`marks-${student.section}-${student.roll}`}
              className="text-xs font-black text-gray-700 dark:text-gray-300 tracking-wide"
            >
              মোট নম্বর
            </label>
            <div className="relative">
              <input
                ref={marksInputRef}
                id={`marks-${student.section}-${student.roll}`}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                disabled={readOnly}
                value={totalMarks}
                onFocus={() => {
                  marksFocusedRef.current = true;
                }}
                onChange={handleTotalMarksChange}
                onBlur={handleTotalMarksBlur}
                aria-invalid={!marksValidation.isValid}
                className={clsx(
                  'w-full sm:w-32 h-10 sm:h-11 px-3 border-2 rounded-lg focus:ring-2 text-base sm:text-lg font-black tabular-nums shadow-xs placeholder:text-gray-600 dark:placeholder:text-gray-400',
                  marksValidation.isValid
                    ? 'border-gray-400 dark:border-gray-500 focus:ring-blue-600 bg-white dark:bg-gray-900 text-gray-950 dark:text-gray-50'
                    : 'border-rose-600 dark:border-rose-500 ring-2 ring-rose-500/25 focus:ring-rose-600 bg-rose-50/60 dark:bg-rose-950/30 text-rose-950 dark:text-rose-100',
                  readOnly && 'opacity-75 cursor-not-allowed'
                )}
                placeholder={`${MIN_TOTAL_MARKS}–${MAX_TOTAL_MARKS}`}
              />
            </div>
            {!marksValidation.isValid && (
              <div className="space-y-0.5 max-w-[165px]">
                <p className="text-xs font-bold text-rose-700 dark:text-rose-400 leading-tight">
                  {marksValidation.error}
                </p>
                <p className="text-xs font-semibold text-gray-600 dark:text-gray-400 leading-tight">
                  সংরক্ষিত:{' '}
                  {student.totalMarks !== undefined && student.totalMarks !== null
                    ? toBengaliNum(student.totalMarks)
                    : 'নেই'}
                </p>
              </div>
            )}
          </div>

          {/* GPA Input for Class 9 & 10: ONLY active when failedSubjects === 0 and not exempt */}
          {showGpaInput && (
            <div className="flex flex-col gap-1 w-full sm:w-auto">
              <div className="flex items-center justify-between gap-1">
                <label
                  htmlFor={`gpa-${student.section}-${student.roll}`}
                  className="text-xs font-black text-purple-900 dark:text-purple-300 tracking-wide flex items-center gap-1"
                >
                  <span>জিপিএ (গ্রেড)</span>
                </label>
                {student.gpa !== undefined &&
                  student.gpa !== null &&
                  student.failedSubjects === 0 && (
                    <span className="text-xs font-black px-1.5 py-0.5 rounded bg-purple-200 text-purple-950 dark:bg-purple-900 dark:text-purple-100 border border-purple-400 dark:border-purple-600">
                      {getGpaGrade(student.gpa, student.failedSubjects)}
                    </span>
                  )}
              </div>
              <input
                ref={gpaInputRef}
                id={`gpa-${student.section}-${student.roll}`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                disabled={readOnly}
                value={gpa}
                onFocus={() => {
                  gpaFocusedRef.current = true;
                }}
                onChange={handleGpaChange}
                onBlur={handleGpaBlur}
                aria-invalid={!gpaValidation.isValid}
                className={clsx(
                  'w-full sm:w-28 h-10 sm:h-11 px-3 border-2 rounded-lg focus:ring-2 text-base sm:text-lg font-black tabular-nums shadow-xs placeholder:text-gray-600 dark:placeholder:text-gray-400',
                  gpaValidation.isValid
                    ? 'border-purple-500 dark:border-purple-400 focus:ring-purple-600 bg-purple-50/50 dark:bg-gray-900 text-purple-950 dark:text-purple-50'
                    : 'border-rose-600 dark:border-rose-500 ring-2 ring-rose-500/25 focus:ring-rose-600 bg-rose-50/60 dark:bg-rose-950/30 text-rose-950 dark:text-rose-100',
                  readOnly && 'opacity-75 cursor-not-allowed'
                )}
                placeholder="0.00–5.00"
              />
              {!gpaValidation.isValid && (
                <div className="space-y-0.5 max-w-[155px]">
                  <p className="text-xs font-bold text-rose-700 dark:text-rose-400 leading-tight">
                    {gpaValidation.error}
                  </p>
                  <p className="text-xs font-semibold text-gray-600 dark:text-gray-400 leading-tight">
                    সংরক্ষিত:{' '}
                    {student.gpa !== undefined && student.gpa !== null
                      ? toBengaliNum(student.gpa.toFixed(GPA_DECIMAL_PLACES))
                      : 'নেই'}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Failed Subjects Selector Buttons */}
        <div className="flex flex-col gap-1 w-full sm:w-auto">
          <div className="flex items-center justify-between gap-2">
            <span
              id={`failed-label-${student.section}-${student.roll}`}
              className="text-xs font-black text-gray-700 dark:text-gray-300 tracking-wide"
            >
              {isExemptSaved ? 'ফেইল বিষয় (ঐচ্ছিক)' : 'ফেইল বিষয়'}
            </span>
            {isExemptSaved ? (
              <span className="text-xs font-extrabold text-teal-700 dark:text-teal-300">
                শুধু মোট নম্বরই যথেষ্ট
              </span>
            ) : (
              failedSubjects !== undefined && (
                <span className="text-xs font-extrabold text-gray-700 dark:text-gray-300">
                  {failedSubjects === 0
                    ? 'সব বিষয়ে উত্তীর্ণ (০)'
                    : `${toBengaliNum(failedSubjects)}টি ফেইল`}
                </span>
              )
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-labelledby={`failed-label-${student.section}-${student.roll}`}
            >
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => {
                const isSelected = failedSubjects === num;
                return (
                  <button
                    key={num}
                    type="button"
                    disabled={readOnly}
                    onMouseDown={handleFailedSubjectMouseDown}
                    onClick={() => handleFailedSubjectsClick(num)}
                    aria-pressed={isSelected}
                    aria-label={`${toBengaliNum(num)}টি ফেইল বিষয়`}
                    className={clsx(
                      'w-10 h-10 min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-sm sm:text-base font-black tabular-nums transition-all duration-150 border-2',
                      readOnly ? 'cursor-not-allowed opacity-80' : 'cursor-pointer',
                      isSelected
                        ? num === 0
                          ? 'bg-emerald-600 text-white border-emerald-700 ring-2 ring-emerald-400 shadow-xs'
                          : num === 1
                          ? 'bg-amber-500 text-white border-amber-600 ring-2 ring-amber-400 shadow-xs'
                          : num === 2
                          ? 'bg-orange-600 text-white border-orange-700 ring-2 ring-orange-400 shadow-xs'
                          : 'bg-rose-600 text-white border-rose-700 ring-2 ring-rose-400 shadow-xs'
                        : 'bg-gray-100 text-gray-950 hover:bg-gray-200 border-gray-300 dark:bg-gray-800 dark:text-gray-100 dark:border-gray-600'
                    )}
                  >
                    {num}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Status Indicator (never reports Saved while any box disagrees with saved record) */}
        <div className="flex items-center justify-end w-full sm:w-auto min-w-[90px] h-8 self-end sm:self-center">
          {readOnly ? (
            <span className="text-xs text-gray-600 dark:text-gray-300 flex items-center gap-1 font-bold">
              <Lock size={12} /> শুধুমাত্র দেখুন
            </span>
          ) : (
            <>
              {saveStatus === 'saving' && (
                <span
                  className="text-xs text-blue-700 dark:text-blue-400 flex items-center gap-1 font-bold animate-pulse"
                  role="status"
                >
                  <Save size={14} className="animate-spin" /> সংরক্ষণ হচ্ছে...
                </span>
              )}
              {saveStatus === 'saved' && allBoxesMatchSaved && (
                <span
                  className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1 font-black"
                  role="status"
                >
                  <CheckCircle2 size={14} /> সংরক্ষিত
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {/* Bottom Sheet + Bengali Confirmation for বিশেষ ছাড় */}
      {exemptSheetStep !== 'closed' &&
        !readOnly &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setExemptSheetStep('closed')}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`exempt-sheet-title-${student.section}-${student.roll}`}
          >
            <div
              className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl border-t-2 sm:border-2 border-slate-300 dark:border-slate-700 shadow-2xl p-5 pb-6"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 pb-3 mb-4 border-b border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-teal-100 dark:bg-teal-950 border border-teal-400 dark:border-teal-700 flex items-center justify-center text-teal-800 dark:text-teal-200 shrink-0">
                    <ShieldCheck size={18} />
                  </div>
                  <h3
                    id={`exempt-sheet-title-${student.section}-${student.roll}`}
                    className="text-lg font-black text-slate-950 dark:text-white"
                  >
                    {rollLabel}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setExemptSheetStep('closed')}
                  aria-label="বন্ধ করুন"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {exemptSheetStep === 'action' ? (
                <div className="space-y-2.5">
                  {isExcludedSaved ? (
                    <p className="w-full py-2.5 px-3.5 rounded-xl text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-center">
                      আগে বাদ বাতিল করুন
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmActionType('exempt');
                        setExemptSheetStep('confirm');
                      }}
                      className={clsx(
                        'w-full min-h-[44px] py-3 px-4 rounded-xl text-sm sm:text-base font-black border-2 flex items-center justify-center gap-2 transition-colors cursor-pointer',
                        isExemptSaved
                          ? 'bg-rose-50 hover:bg-rose-100 text-rose-900 border-rose-400 dark:bg-rose-950/60 dark:hover:bg-rose-950 dark:text-rose-100 dark:border-rose-700'
                          : 'bg-teal-600 hover:bg-teal-700 text-white border-teal-700'
                      )}
                    >
                      <ShieldCheck size={18} className="shrink-0" />
                      <span>
                        {isExemptSaved ? 'বিশেষ ছাড় বাতিল করুন' : 'বিশেষ ছাড় দিন'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmActionType('excluded');
                      setExemptSheetStep('confirm');
                    }}
                    className={clsx(
                      'w-full min-h-[44px] py-3 px-4 rounded-xl text-sm sm:text-base font-black border-2 flex items-center justify-center gap-2 transition-colors cursor-pointer',
                      isExcludedSaved
                        ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-950/60 dark:hover:bg-emerald-950 dark:text-emerald-100 dark:border-emerald-700'
                        : 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700'
                    )}
                  >
                    <UserX size={18} className="shrink-0" />
                    <span>{isExcludedSaved ? 'বাদ বাতিল করুন' : 'বাদ দিন'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExemptSheetStep('closed')}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 cursor-pointer"
                  >
                    বাতিল
                  </button>
                </div>
              ) : confirmActionType === 'exempt' ? (
                <div className="space-y-4">
                  <p className="text-sm font-semibold leading-relaxed text-slate-800 dark:text-slate-100 bg-teal-50/70 dark:bg-teal-950/40 border border-teal-300 dark:border-teal-800 rounded-xl p-3.5">
                    {isExemptSaved
                      ? `রোল ${rollLabel}-এর বিশেষ ছাড় বাতিল করা হবে। তিনি সাধারণ নিয়মে Min. Marks ও সর্বোচ্চ ফেইল বিষয়ের সীমা অনুযায়ী মূল্যায়িত হবেন।`
                      : `রোল ${rollLabel} কে বিশেষ ছাড় দেওয়া হবে। তিনি Min. Marks ও সর্বোচ্চ ফেইল বিষয়ের সীমা থেকে ছাড় পাবেন, উত্তীর্ণ গণ্য হবেন এবং বিশেষ বিবেচনায় সবার শেষে থাকবেন।`}
                  </p>
                  <div className="flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={() => setExemptSheetStep('closed')}
                      className="min-h-[40px] px-4 py-2 rounded-xl text-sm font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 cursor-pointer"
                    >
                      বাতিল
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmExemptChange}
                      className={clsx(
                        'min-h-[40px] px-4 py-2 rounded-xl text-sm font-black text-white cursor-pointer transition-colors',
                        isExemptSaved
                          ? 'bg-rose-600 hover:bg-rose-700'
                          : 'bg-teal-600 hover:bg-teal-700'
                      )}
                    >
                      নিশ্চিত করুন
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="text-sm font-semibold leading-relaxed text-slate-800 dark:text-slate-100 bg-rose-50/70 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 rounded-xl p-3.5 space-y-2">
                    <p>
                      {isExcludedSaved
                        ? `রোল ${rollLabel}-কে পুনরায় ফলাফল তালিকায় ফিরিয়ে আনা হবে।`
                        : `রোল ${rollLabel} কে ফলাফল থেকে বাদ দেওয়া হবে। তিনি র‍্যাংকিং ও ফলাফল তালিকায় গণ্য হবেন না।`}
                    </p>
                    {!isExcludedSaved && (hasSavedMarks || hasSavedOtherData) && (
                      <p className="text-xs font-bold text-amber-900 dark:text-amber-200 bg-amber-100/80 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 rounded-lg px-2.5 py-1.5">
                        {hasSavedMarks
                          ? 'এই রোলের নম্বর ইতিমধ্যে এন্ট্রি করা আছে।'
                          : 'এই রোলের তথ্য ইতিমধ্যে এন্ট্রি করা আছে।'}
                      </p>
                    )}
                    {!isExcludedSaved && isExemptSaved && (
                      <p className="text-xs font-bold text-teal-900 dark:text-teal-200 bg-teal-100/80 dark:bg-teal-950/60 border border-teal-300 dark:border-teal-700 rounded-lg px-2.5 py-1.5">
                        একই সাথে এই শিক্ষার্থীর বিশেষ ছাড় বাতিল করা হবে।
                      </p>
                    )}
                  </div>
                  <div className="flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={() => setExemptSheetStep('closed')}
                      className="min-h-[40px] px-4 py-2 rounded-xl text-sm font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 cursor-pointer"
                    >
                      বাতিল
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmExcludedChange}
                      className={clsx(
                        'min-h-[40px] px-4 py-2 rounded-xl text-sm font-black text-white cursor-pointer transition-colors',
                        isExcludedSaved
                          ? 'bg-emerald-600 hover:bg-emerald-700'
                          : 'bg-rose-600 hover:bg-rose-700'
                      )}
                    >
                      নিশ্চিত করুন
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}, areStudentRowPropsEqual);

export default StudentRow;
