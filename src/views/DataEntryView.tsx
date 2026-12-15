import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, resetDatabase, resetSectionDatabase, type Student } from '../db';
import StudentRow from '../components/StudentRow';
import CategoryStatsStickyBar from '../components/CategoryStatsStickyBar';
import type { ConsiderationCategory } from '../types/student';
import { getStudentCategory } from '../types/student';
import {
  RotateCcw,
  Users,
  ArrowDownWideNarrow,
  ArrowUpDown,
  Lock,
  ArrowRight,
  GraduationCap,
} from 'lucide-react';
import { getBengaliSection } from '../utils/bengali';
import {
  useSyncState,
  clearMySectionInCloud,
  syncWorkspaceSettingsToCloud,
  type SectionType,
} from '../services/syncService';

const CLASSES = [
  { value: '৬ষ্ঠ', label: '৬ষ্ঠ', isGpa: false },
  { value: '৭ম', label: '৭ম', isGpa: false },
  { value: '৮ম', label: '৮ম', isGpa: false },
  { value: '৯ম', label: '৯ম', isGpa: true },
  { value: '১০ম', label: '১০ম', isGpa: true },
];

export default function DataEntryView() {
  const sync = useSyncState();
  const [className, setClassName] = useState<string>(() => {
    return localStorage.getItem('className') || '৬ষ্ঠ';
  });
  const [selectedSection, setSelectedSection] = useState<string>('A');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<ConsiderationCategory>('all');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  const isClass10 = className === '১০ম';
  const isGpaClass = className === '৯ম' || className === '১০ম';

  // Keep className synchronized with Results tab and remote workspace sync
  useEffect(() => {
    const handleSettingsSync = (e: Event) => {
      const custom = e as CustomEvent<any>;
      if (custom.detail?.className && custom.detail.className !== className) {
        setClassName(custom.detail.className);
      }
    };
    window.addEventListener('eduresult-settings-synced', handleSettingsSync);
    return () => window.removeEventListener('eduresult-settings-synced', handleSettingsSync);
  }, [className]);

  const handleClassChange = (newClass: string) => {
    setClassName(newClass);
    localStorage.setItem('className', newClass);
    window.dispatchEvent(
      new CustomEvent('eduresult-settings-synced', {
        detail: { className: newClass },
      })
    );
    if (sync.workspace) {
      syncWorkspaceSettingsToCloud({ className: newClass });
    }
  };

  // Automatically switch to the teacher's assigned section when pairing becomes active
  const lastPairedSectionRef = useRef<SectionType | null>(null);
  useEffect(() => {
    if (sync.mySection && sync.mySection !== lastPairedSectionRef.current) {
      lastPairedSectionRef.current = sync.mySection;
      setSelectedSection(sync.mySection);
      setActiveFilter('all');
      setSearchQuery('');
    } else if (!sync.mySection) {
      lastPairedSectionRef.current = null;
    }
  }, [sync.mySection]);

  const isPaired = Boolean(sync.workspace && sync.mySection);
  const isReadOnlyPartnerSection = isPaired && selectedSection !== sync.mySection;

  // Load all students for the selected section reactively
  const sectionStudents = useLiveQuery(
    async () => {
      if (!selectedSection) return [];
      return await db.students.where('section').equals(selectedSection).sortBy('roll');
    },
    [selectedSection]
  );

  // When switching sections: automatically reset active filter and search query to show all students
  const handleSectionChange = (newSection: string) => {
    setSelectedSection(newSection);
    setActiveFilter('all');
    setSearchQuery('');
    setShowResetConfirm(false);
  };

  // Feature 1: Memoized category statistics across the entire active section
  const categoryStats = useMemo(() => {
    if (!sectionStudents) {
      return {
        all: 0,
        merit: 0,
        first_consideration: 0,
        second_consideration: 0,
        special_consideration: 0,
        pending: 0,
      };
    }

    let merit = 0;
    let first_consideration = 0;
    let second_consideration = 0;
    let special_consideration = 0;
    let pending = 0;

    for (const s of sectionStudents) {
      const cat = getStudentCategory(s);
      if (cat === 'merit') merit++;
      else if (cat === 'first_consideration') first_consideration++;
      else if (cat === 'second_consideration') second_consideration++;
      else if (cat === 'special_consideration') special_consideration++;
      else if (cat === 'pending') pending++;
    }

    return {
      all: sectionStudents.length,
      merit,
      first_consideration,
      second_consideration,
      special_consideration,
      pending,
    };
  }, [sectionStudents]);

  // Feature 2: Section-wide Serial Rank Map calculation
  // For Class 9 & 10 (isGpaClass): Students with 0 failed subjects are ranked 1st by GPA descending,
  // 2nd by Total Marks descending, 3rd by roll ascending.
  // For Class 6, 7 & 8: Sorted purely by Total Marks descending, then roll ascending.
  const sectionRankMap = useMemo(() => {
    if (!sectionStudents) return new Map<number, number>();

    const entered = sectionStudents.filter(
      (s): s is Student & { totalMarks: number; failedSubjects: number } =>
        s.totalMarks !== undefined &&
        s.totalMarks !== null &&
        !isNaN(s.totalMarks) &&
        s.failedSubjects !== undefined &&
        s.failedSubjects !== null
    );

    const sorted = [...entered].sort((a, b) => {
      if (isGpaClass) {
        const aFailed = a.failedSubjects > 0;
        const bFailed = b.failedSubjects > 0;

        // Passed all (0 failed) students rank above those with failed subjects
        if (!aFailed && bFailed) return -1;
        if (aFailed && !bFailed) return 1;

        if (!aFailed && !bFailed) {
          // Both passed all (0 failed): Rank by GPA descending, then total marks descending
          const gpaA = a.gpa ?? 0;
          const gpaB = b.gpa ?? 0;
          const gpaDiff = gpaB - gpaA;
          if (Math.abs(gpaDiff) > 0.0001) return gpaDiff;

          const marksDiff = b.totalMarks - a.totalMarks;
          if (marksDiff !== 0) return marksDiff;

          return a.roll - b.roll;
        }

        // Both have failed subjects: fewer failed subjects first, then marks descending, then roll
        if (a.failedSubjects !== b.failedSubjects) {
          return a.failedSubjects - b.failedSubjects;
        }
        const marksDiff = b.totalMarks - a.totalMarks;
        if (marksDiff !== 0) return marksDiff;
        return a.roll - b.roll;
      } else {
        // Class 6, 7, 8: Purely totalMarks descending, roll ascending
        const marksDiff = b.totalMarks - a.totalMarks;
        if (marksDiff !== 0) return marksDiff;
        return a.roll - b.roll;
      }
    });

    const rankMap = new Map<number, number>();
    sorted.forEach((student, index) => {
      rankMap.set(student.roll, index + 1);
    });

    return rankMap;
  }, [sectionStudents, isGpaClass]);

  // Feature 2: Category-triggered marks-based sorting and filtering
  const displayedStudents = useMemo(() => {
    if (!sectionStudents) return [];

    // 1. Filter by category
    let list = sectionStudents;
    if (activeFilter !== 'all') {
      list = list.filter((s) => getStudentCategory(s) === activeFilter);
    }

    // 2. Filter by search query
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter((s) => {
        const rollMatch = s.roll.toString().includes(q);
        const nameMatch = s.name ? s.name.toLowerCase().includes(q) : false;
        return rollMatch || nameMatch;
      });
    }

    // 3. Category-Triggered Sorting:
    // Default (No Filter / "All"): Keep natural roster order (ordered by Roll ascending)
    // When Any Consideration Filter is Active (Merit or 1st/2nd/Special Consideration):
    // If merit filter is active and isGpaClass: sort by GPA descending, then marks, then roll
    const isConsiderationFilterActive =
      activeFilter === 'merit' ||
      activeFilter === 'first_consideration' ||
      activeFilter === 'second_consideration' ||
      activeFilter === 'special_consideration';

    if (isConsiderationFilterActive) {
      return [...list].sort((a, b) => {
        if (isGpaClass && activeFilter === 'merit') {
          const gpaA = a.gpa ?? 0;
          const gpaB = b.gpa ?? 0;
          const gpaDiff = gpaB - gpaA;
          if (Math.abs(gpaDiff) > 0.0001) return gpaDiff;
        }
        const marksA = a.totalMarks ?? -1;
        const marksB = b.totalMarks ?? -1;
        const marksDiff = marksB - marksA;
        if (marksDiff !== 0) return marksDiff;
        return a.roll - b.roll;
      });
    }

    // Default (No filter or Pending): Natural roster order by roll ascending
    return [...list].sort((a, b) => a.roll - b.roll);
  }, [sectionStudents, activeFilter, searchQuery, isGpaClass]);

  const handleConfirmReset = async () => {
    setIsResetting(true);
    try {
      if (isPaired && sync.mySection) {
        await resetSectionDatabase(sync.mySection);
        await clearMySectionInCloud(sync.mySection);
      } else {
        await resetDatabase();
      }
      setActiveFilter('all');
      setSearchQuery('');
      setShowResetConfirm(false);
    } finally {
      setIsResetting(false);
    }
  };

  const isConsiderationFilterActive =
    activeFilter === 'merit' ||
    activeFilter === 'first_consideration' ||
    activeFilter === 'second_consideration' ||
    activeFilter === 'special_consideration';

  return (
    <div className="max-w-6xl mx-auto space-y-2.5">
      {/* Class Selection Bar (Guaranteed Single-Line for all 5 Classes) */}
      <div className="bg-white dark:bg-gray-800 rounded-xl p-2.5 sm:p-3 border-2 border-gray-300 dark:border-gray-600 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="flex items-center justify-between md:justify-start gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0 border border-blue-300 dark:border-blue-700">
              <GraduationCap size={18} />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs sm:text-sm font-black text-gray-950 dark:text-white leading-tight">
                  শ্রেণি নির্বাচন
                </span>
                <span className="text-xs font-black text-blue-800 dark:text-blue-200 bg-blue-100 dark:bg-blue-950/80 px-2 py-0.5 rounded border border-blue-300 dark:border-blue-700">
                  {className} শ্রেণি
                </span>
              </div>
              <p className="text-[11px] font-bold text-gray-600 dark:text-gray-300 hidden md:block">
                নম্বর এন্ট্রির আগে নির্ধারিত শ্রেণি নির্বাচন করুন
              </p>
            </div>
          </div>
          <span className="text-[11px] font-black text-purple-700 dark:text-purple-300 md:hidden bg-purple-50 dark:bg-purple-950/60 px-2 py-0.5 rounded border border-purple-200 dark:border-purple-800">
            {isGpaClass ? 'GPA সিস্টেম' : 'নম্বর সিস্টেম'}
          </span>
        </div>

        {/* 5-Column Single Line Buttons: Guaranteed Never to Wrap into multiple lines */}
        <div className="grid grid-cols-5 gap-1 sm:gap-1.5 w-full md:max-w-md">
          {CLASSES.map((c) => {
            const isSelected = className === c.value;
            return (
              <button
                key={c.value}
                type="button"
                onClick={() => handleClassChange(c.value)}
                className={`py-1.5 sm:py-2 px-1 rounded-lg text-xs font-black transition-all duration-150 cursor-pointer flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 text-center border-2 select-none leading-none ${
                  isSelected
                    ? 'bg-blue-600 text-white border-blue-700 shadow-sm ring-1 ring-blue-400'
                    : 'bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-950 dark:text-gray-50 border-gray-300 dark:border-gray-500'
                }`}
              >
                <span>{c.label}</span>
                {c.isGpa ? (
                  <span
                    className={`text-[8.5px] sm:text-[9.5px] px-1 py-0.2 rounded font-black tracking-tight ${
                      isSelected
                        ? 'bg-blue-800 text-white'
                        : 'bg-purple-200 text-purple-950 dark:bg-purple-900 dark:text-purple-100'
                    }`}
                  >
                    GPA
                  </span>
                ) : (
                  <span className="hidden sm:inline text-[10px] opacity-75 font-bold">শ্রেণি</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sticky Live Information Area with Consideration Category Counters & Search */}
      <CategoryStatsStickyBar
        stats={categoryStats}
        activeFilter={activeFilter}
        onSelectFilter={setActiveFilter}
        selectedSection={selectedSection}
        onSectionChange={handleSectionChange}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        isClass10={isClass10}
      />

      {/* Read-Only Partner Section Banner when Paired */}
      {isReadOnlyPartnerSection && sync.mySection && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50/90 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs">
          <div className="flex items-center gap-2">
            <Lock size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              Viewing <strong>Section {selectedSection} ({isClass10 ? (selectedSection === 'A' ? "শাখা 'ক'" : "শাখা 'খ'") : `${getBengaliSection(selectedSection)} শাখা`})</strong> in{' '}
              <strong>Read-Only Mode</strong>
              {sync.partnerMember?.displayName
                ? ` (${sync.partnerMember.displayName})`
                : ''}
              .
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleSectionChange(sync.mySection!)}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer"
          >
            <span>Edit Section {sync.mySection}</span>
            <ArrowRight size={12} />
          </button>
        </div>
      )}

      {/* Compact Roster Toolbar: Student Count, Sort Info & Reset Button */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-gray-800 dark:text-gray-200">
        <div className="flex items-center gap-2">
          <span className="font-black text-gray-950 dark:text-white">
            {displayedStudents.length} Students
          </span>
          {displayedStudents.length !== (sectionStudents?.length || 0) && (
            <span className="text-gray-600 dark:text-gray-400 font-bold">
              (of {sectionStudents?.length || 0})
            </span>
          )}
          <span className="text-gray-400 dark:text-gray-500">•</span>
          {isConsiderationFilterActive ? (
            <span className="text-blue-700 dark:text-blue-400 font-extrabold flex items-center gap-1">
              <ArrowDownWideNarrow size={13} />
              {isGpaClass && activeFilter === 'merit' ? 'Highest GPA & Marks First' : 'Highest Marks First'}
            </span>
          ) : (
            <span className="text-gray-700 dark:text-gray-300 font-bold flex items-center gap-1">
              <ArrowUpDown size={13} />
              Roll 1–{sectionStudents?.length || 200}
            </span>
          )}
        </div>

        {!isReadOnlyPartnerSection && (
          <div>
            {!showResetConfirm ? (
              <button
                type="button"
                onClick={() => setShowResetConfirm(true)}
                className="flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-red-700 hover:bg-red-100 dark:text-red-300 dark:hover:bg-red-950/60 rounded-md transition-colors cursor-pointer border border-red-300 dark:border-red-800"
              >
                <RotateCcw size={12} />
                {isPaired ? `Reset Sec ${sync.mySection}` : 'Reset All'}
              </button>
            ) : (
              <div className="flex items-center gap-1.5 bg-red-100 dark:bg-red-950 border-2 border-red-400 dark:border-red-700 px-2.5 py-1 rounded-lg">
                <span className="text-[11px] font-black text-red-950 dark:text-red-100">
                  {isPaired ? `Clear Sec ${sync.mySection}?` : 'Clear A & B?'}
                </span>
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={handleConfirmReset}
                  className="px-2 py-0.5 text-[11px] font-black bg-red-600 text-white rounded hover:bg-red-700 cursor-pointer shadow-xs"
                >
                  {isResetting ? '...' : 'Confirm'}
                </button>
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={() => setShowResetConfirm(false)}
                  className="px-1.5 py-0.5 text-[11px] font-bold text-gray-800 dark:text-gray-200 hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Student List */}
      <div>
        {!selectedSection ? (
          <div className="text-center py-12 text-gray-500 dark:text-gray-400 bg-white dark:bg-gray-800 rounded-2xl border border-dashed border-gray-200 dark:border-gray-700">
            Please select a section to begin data entry.
          </div>
        ) : sectionStudents === undefined ? (
          <div className="text-center py-16 text-gray-500 dark:text-gray-400 bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700">
            <div className="animate-pulse space-y-3 max-w-sm mx-auto">
              <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-3/4 mx-auto"></div>
              <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-1/2 mx-auto"></div>
            </div>
            <p className="mt-4 text-sm">Loading student database...</p>
          </div>
        ) : displayedStudents.length === 0 ? (
          <div className="text-center py-16 bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 p-6 space-y-3">
            <div className="w-12 h-12 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center mx-auto text-gray-400">
              <Users size={24} />
            </div>
            <p className="text-base font-semibold text-gray-800 dark:text-gray-200">
              No students found
            </p>
            <p className="text-sm text-gray-500 dark:text-gray-400 max-w-md mx-auto">
              {searchQuery
                ? `No students in section ${selectedSection} matched the search query "${searchQuery}".`
                : activeFilter !== 'all'
                ? `No students in this section currently belong to the selected category.`
                : 'No student records found in this section.'}
            </p>
            {(searchQuery || activeFilter !== 'all') && (
              <div className="pt-2 flex justify-center gap-2">
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:text-white"
                  >
                    Clear Search
                  </button>
                )}
                {activeFilter !== 'all' && (
                  <button
                    onClick={() => setActiveFilter('all')}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                  >
                    Show All Students
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1">
            {displayedStudents.map((student) => (
              <StudentRow
                key={student.id ?? `${student.section}-${student.roll}`}
                student={student}
                rank={sectionRankMap.get(student.roll)}
                readOnly={isReadOnlyPartnerSection}
                isGpaClass={isGpaClass}
                isClass10={isClass10}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
