import React, { useState, useEffect, useCallback, useRef } from 'react';
import { type Student, db } from '../db';
import { clsx } from 'clsx';
import { CheckCircle2, Save, Trophy, Medal, Lock } from 'lucide-react';
import { formatOldRoll, formatStudentRoll, getGpaGrade } from '../utils/bengali';
import { getStudentCategory, CATEGORY_DEFINITIONS } from '../types/student';
import { syncSingleStudentToCloud } from '../services/syncService';

interface StudentRowProps {
  student: Student;
  rank?: number; // True section-wide serial rank (1-indexed)
  readOnly?: boolean;
  isGpaClass?: boolean;
  isClass10?: boolean;
  key?: React.Key;
}

export default function StudentRow({
  student,
  rank,
  readOnly = false,
  isGpaClass = false,
  isClass10 = false,
}: StudentRowProps) {
  const [totalMarks, setTotalMarks] = useState<string>(student.totalMarks?.toString() || '');
  const [gpa, setGpa] = useState<string>(student.gpa !== undefined && student.gpa !== null ? student.gpa.toString() : '');
  const [failedSubjects, setFailedSubjects] = useState<number | undefined>(student.failedSubjects);
  const [name, setName] = useState<string>(student.name || '');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');

  // Track whether the teacher is actively focused in an input on this row
  const isFocusedRef = useRef(false);

  // Sync internal state when external student prop changes (unless actively typing in this row)
  useEffect(() => {
    if (isFocusedRef.current) return;
    setTotalMarks(student.totalMarks?.toString() || '');
    setGpa(student.gpa !== undefined && student.gpa !== null ? student.gpa.toString() : '');
    setFailedSubjects(student.failedSubjects);
    setName(student.name || '');
  }, [student.totalMarks, student.gpa, student.failedSubjects, student.name]);

  const saveToDb = useCallback(
    async (updated: Partial<Student>) => {
      if (!student.id || readOnly) return;
      setSaveStatus('saving');
      try {
        // Mark dirty=true ONLY on a real teacher edit
        await db.students.update(student.id, {
          ...updated,
          dirty: true,
        });
        setSaveStatus('saved');

        // Push to Firestore (handles offline persistence and clears dirty=false once confirmed)
        syncSingleStudentToCloud(student.section, student.roll);

        const timer = setTimeout(() => setSaveStatus('idle'), 1800);
        return () => clearTimeout(timer);
      } catch (e) {
        console.error('Failed to save student record', e);
        setSaveStatus('idle');
      }
    },
    [student.id, student.section, student.roll, readOnly]
  );

  // Debounced auto-save effect
  useEffect(() => {
    if (readOnly) return;

    const timer = setTimeout(() => {
      let hasChanges = false;
      const updates: Partial<Student> = {};

      const parsedMarks = totalMarks.trim() === '' ? undefined : parseInt(totalMarks, 10);
      const isMarksValid =
        parsedMarks === undefined || (!isNaN(parsedMarks) && parsedMarks >= 0 && parsedMarks <= 1150);

      const parsedGpa = gpa.trim() === '' ? undefined : parseFloat(gpa);
      const isGpaValid =
        parsedGpa === undefined || (!isNaN(parsedGpa) && parsedGpa >= 0 && parsedGpa <= 5.0);

      if (isMarksValid && parsedMarks !== student.totalMarks) {
        updates.totalMarks = parsedMarks;
        hasChanges = true;
      }

      // GPA input is only active when failedSubjects === 0 for Class 9 & 10
      if (failedSubjects !== undefined && failedSubjects > 0 && isGpaClass) {
        if (student.gpa !== undefined) {
          updates.gpa = undefined;
          hasChanges = true;
        }
      } else if (isGpaClass && failedSubjects === 0 && isGpaValid && parsedGpa !== student.gpa) {
        updates.gpa = parsedGpa;
        hasChanges = true;
      }

      if (failedSubjects !== student.failedSubjects) {
        updates.failedSubjects = failedSubjects;
        hasChanges = true;
      }

      if (name !== student.name) {
        updates.name = name;
        hasChanges = true;
      }

      if (hasChanges) {
        saveToDb(updates);
      }
    }, 800);

    return () => clearTimeout(timer);
  }, [totalMarks, gpa, failedSubjects, name, student, saveToDb, readOnly, isGpaClass]);

  // Immediate save on blur to guarantee instant database sync
  const handleBlur = () => {
    isFocusedRef.current = false;
    if (readOnly) return;

    let hasChanges = false;
    const updates: Partial<Student> = {};

    const parsedMarks = totalMarks.trim() === '' ? undefined : parseInt(totalMarks, 10);
    const isMarksValid =
      parsedMarks === undefined || (!isNaN(parsedMarks) && parsedMarks >= 0 && parsedMarks <= 1150);

    const parsedGpa = gpa.trim() === '' ? undefined : parseFloat(gpa);
    const isGpaValid =
      parsedGpa === undefined || (!isNaN(parsedGpa) && parsedGpa >= 0 && parsedGpa <= 5.0);

    if (isMarksValid && parsedMarks !== student.totalMarks) {
      updates.totalMarks = parsedMarks;
      hasChanges = true;
    }

    if (failedSubjects !== undefined && failedSubjects > 0 && isGpaClass) {
      if (student.gpa !== undefined) {
        updates.gpa = undefined;
        hasChanges = true;
      }
    } else if (isGpaClass && failedSubjects === 0 && isGpaValid && parsedGpa !== student.gpa) {
      updates.gpa = parsedGpa;
      hasChanges = true;
    }

    if (failedSubjects !== student.failedSubjects) {
      updates.failedSubjects = failedSubjects;
      hasChanges = true;
    }

    if (name !== student.name) {
      updates.name = name;
      hasChanges = true;
    }

    if (hasChanges) {
      saveToDb(updates);
    }
  };

  const handleFailedSubjectsClick = (num: number) => {
    if (readOnly) return;
    const nextVal = failedSubjects === num ? undefined : num;
    setFailedSubjects(nextVal);
    // If failed subjects becomes > 0, clear GPA so failed students have no GPA active
    if (nextVal !== 0 && isGpaClass) {
      setGpa('');
      saveToDb({ failedSubjects: nextVal, gpa: undefined });
    } else {
      saveToDb({ failedSubjects: nextVal });
    }
  };

  // Derive current student category for card badge feedback
  const category = getStudentCategory({
    totalMarks: totalMarks.trim() === '' ? undefined : parseInt(totalMarks, 10),
    failedSubjects,
  });

  const categoryMeta = CATEGORY_DEFINITIONS[category];

  const isPassed = failedSubjects === 0;
  const isFailed = failedSubjects !== undefined && failedSubjects > 0;
  const showGpaInput = isGpaClass && failedSubjects === 0;

  return (
    <div
      className={clsx(
        'flex flex-col lg:flex-row items-start lg:items-center p-3 sm:p-3.5 mb-2 rounded-xl shadow-xs transition-all duration-150 gap-3 sm:gap-4 border-2',
        // Passed student: solid, high-contrast blue border with soft clean background
        isPassed &&
          'border-blue-500 dark:border-blue-500 bg-blue-50/60 dark:bg-slate-900 hover:border-blue-600 shadow-blue-500/10',
        // Failed student: solid, high-contrast warm amber/orange border
        isFailed &&
          'border-amber-500 dark:border-amber-500 bg-amber-50/60 dark:bg-amber-950/40 hover:border-amber-600 shadow-amber-500/10',
        // Not yet graded / pending: crisp solid gray border on white
        !isPassed &&
          !isFailed &&
          'border-gray-300 dark:border-gray-600 bg-white dark:bg-slate-900 hover:border-gray-400 dark:hover:border-gray-500'
      )}
    >
      {/* Student Identification: Roll, True Rank Badge, Name */}
      <div className="w-full lg:w-4/12 flex items-center justify-between lg:justify-start gap-3">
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
              title={`True Section Rank: #${rank}`}
            >
              {rank === 1 && <Trophy size={14} className="text-amber-800 dark:text-amber-300 shrink-0" />}
              {rank === 2 && <Medal size={14} className="text-slate-800 dark:text-slate-300 shrink-0" />}
              {rank === 3 && <Medal size={14} className="text-orange-800 dark:text-orange-300 shrink-0" />}
              <span>#{rank}</span>
            </div>
          ) : (
            <span
              className="text-xs font-bold text-gray-500 dark:text-gray-400 px-2.5 py-1 rounded-lg border-2 border-dashed border-gray-300 dark:border-gray-600 shrink-0"
              title="Not yet ranked (Enter marks to see rank)"
            >
              —
            </span>
          )}

          {/* Roll Number with Bengali & English Display */}
          <div className="flex flex-col min-w-0 flex-1">
            <span className="font-black text-gray-950 dark:text-white text-base sm:text-lg leading-tight tracking-tight">
              Roll {student.roll}{' '}
              <span className="text-blue-700 dark:text-blue-400 font-black">
                ({formatStudentRoll(student.roll, student.section, isClass10)})
              </span>
            </span>
            <input
              type="text"
              disabled={readOnly}
              placeholder={readOnly ? 'No name entered' : 'Student Name (optional)'}
              value={name}
              onFocus={() => {
                isFocusedRef.current = true;
              }}
              onChange={(e) => setName(e.target.value)}
              onBlur={handleBlur}
              className={clsx(
                'text-xs sm:text-sm font-bold bg-transparent border-b-2 border-gray-300 focus:border-blue-600 focus:outline-none text-gray-950 dark:text-gray-100 placeholder:text-gray-500 w-full max-w-[200px] sm:max-w-[230px] mt-0.5 transition-colors',
                !readOnly && 'hover:border-gray-500 dark:hover:border-gray-400',
                readOnly && 'cursor-not-allowed opacity-80'
              )}
            />
          </div>
        </div>

        {/* Category Badge Tag for instant visual feedback */}
        {category !== 'pending' && (
          <span
            className={clsx(
              'text-xs font-black px-2.5 py-0.5 rounded-md shrink-0 lg:ml-auto border-2',
              category === 'merit' &&
                'bg-emerald-100 dark:bg-emerald-950 text-emerald-950 dark:text-emerald-200 border-emerald-400 dark:border-emerald-700',
              category === 'first_consideration' &&
                'bg-amber-100 dark:bg-amber-950 text-amber-950 dark:text-amber-200 border-amber-400 dark:border-amber-700',
              category === 'second_consideration' &&
                'bg-orange-100 dark:bg-orange-950 text-orange-950 dark:text-orange-200 border-orange-400 dark:border-orange-700',
              category === 'special_consideration' &&
                'bg-rose-100 dark:bg-rose-950 text-rose-950 dark:text-rose-200 border-rose-400 dark:border-rose-700'
            )}
          >
            {categoryMeta.shortLabel}
          </span>
        )}
      </div>

      {/* Input controls: Marks, GPA (only for 0 fail in Class 9 & 10), Failed Subjects Buttons, and Save Status */}
      <div className="w-full lg:w-8/12 flex flex-col sm:flex-row gap-3 sm:gap-4 items-start sm:items-center justify-between">
        <div className="flex items-center gap-2.5 sm:gap-3 w-full sm:w-auto flex-wrap">
          {/* Total Marks Input */}
          <div className="flex flex-col gap-1 w-full sm:w-auto">
            <label className="text-[11px] font-black text-gray-700 dark:text-gray-300 uppercase tracking-wide">
              Total Marks
            </label>
            <div className="relative">
              <input
                type="number"
                min="0"
                max="1150"
                disabled={readOnly}
                value={totalMarks}
                onFocus={() => {
                  isFocusedRef.current = true;
                }}
                onChange={(e) => setTotalMarks(e.target.value)}
                onBlur={handleBlur}
                className={clsx(
                  'w-full sm:w-32 h-10 sm:h-11 px-3 border-2 border-gray-400 dark:border-gray-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 bg-white dark:bg-gray-900 text-gray-950 dark:text-gray-50 text-base sm:text-lg font-black tabular-nums shadow-xs',
                  readOnly && 'opacity-75 cursor-not-allowed'
                )}
                placeholder="0–1150"
              />
            </div>
          </div>

          {/* GPA Input for Class 9 & 10: ONLY active when failedSubjects === 0 */}
          {showGpaInput && (
            <div className="flex flex-col gap-1 w-full sm:w-auto animate-in fade-in zoom-in-95 duration-100">
              <div className="flex items-center justify-between gap-1">
                <label className="text-[11px] font-black text-purple-900 dark:text-purple-300 uppercase tracking-wide flex items-center gap-1">
                  <span>GPA (Grade)</span>
                </label>
                {gpa.trim() !== '' && !isNaN(Number(gpa)) && (
                  <span className="text-[10px] font-black px-1.5 py-0.2 rounded bg-purple-200 text-purple-950 dark:bg-purple-900 dark:text-purple-100 border border-purple-400 dark:border-purple-600">
                    {getGpaGrade(Number(gpa), failedSubjects)}
                  </span>
                )}
              </div>
              <input
                type="number"
                step="0.01"
                min="0"
                max="5"
                disabled={readOnly}
                value={gpa}
                onFocus={() => {
                  isFocusedRef.current = true;
                }}
                onChange={(e) => setGpa(e.target.value)}
                onBlur={handleBlur}
                className={clsx(
                  'w-full sm:w-28 h-10 sm:h-11 px-3 border-2 border-purple-500 dark:border-purple-400 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-600 bg-purple-50/50 dark:bg-gray-900 text-purple-950 dark:text-purple-50 text-base sm:text-lg font-black tabular-nums shadow-xs',
                  readOnly && 'opacity-75 cursor-not-allowed'
                )}
                placeholder="0.00–5.00"
              />
            </div>
          )}
        </div>

        {/* Failed Subjects Selector Buttons */}
        <div className="flex flex-col gap-1 w-full sm:w-auto">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-black text-gray-700 dark:text-gray-300 uppercase tracking-wide">
              Failed Subjects
            </label>
            {failedSubjects !== undefined && (
              <span className="text-[11px] font-extrabold text-gray-700 dark:text-gray-300">
                {failedSubjects === 0
                  ? 'Passed all (0)'
                  : `${failedSubjects} fail${failedSubjects > 1 ? 's' : ''}`}
              </span>
            )}
          </div>
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label={`Select failed subjects count for roll ${student.roll}`}
          >
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => {
              const isSelected = failedSubjects === num;
              return (
                <button
                  key={num}
                  type="button"
                  disabled={readOnly}
                  onClick={() => handleFailedSubjectsClick(num)}
                  aria-pressed={isSelected}
                  aria-label={`${num} failed subjects`}
                  className={clsx(
                    'w-8 h-9 sm:w-9 sm:h-10 rounded-lg flex items-center justify-center text-sm sm:text-base font-black tabular-nums transition-all duration-150 min-h-[36px] min-w-[32px] border-2',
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

        {/* Status Indicator */}
        <div className="flex items-center justify-end w-full sm:w-auto min-w-[75px] h-8 self-end sm:self-center">
          {readOnly ? (
            <span className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center gap-1 font-bold">
              <Lock size={12} /> View Only
            </span>
          ) : (
            <>
              {saveStatus === 'saving' && (
                <span
                  className="text-xs text-blue-700 dark:text-blue-400 flex items-center gap-1 font-bold animate-pulse"
                  role="status"
                >
                  <Save size={14} className="animate-spin" /> Saving...
                </span>
              )}
              {saveStatus === 'saved' && (
                <span
                  className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1 font-black"
                  role="status"
                >
                  <CheckCircle2 size={14} /> Saved
                </span>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
