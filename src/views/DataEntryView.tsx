import React, { useState, useMemo, useEffect, useRef } from 'react';
import Dexie from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  hasAnyStudentMarks,
  isStudentRecordNonEmpty,
  type Student,
} from '../db';
import StudentRow from '../components/StudentRow';
import CategoryStatsStickyBar from '../components/CategoryStatsStickyBar';
import { DataSafetyButtons, ResetConfirmationModal } from '../components/DataSafetyControls';
import ContextChangeGuardModal, {
  type PendingContextChange,
} from '../components/ContextChangeGuardModal';
import SnapshotsModal from '../components/SnapshotsModal';
import type { ConsiderationCategory } from '../types/student';
import {
  classifyStudent,
  DEFAULT_LAST_ROLL,
  getPendingRolls,
  parseLastRoll,
  parseMaxFailedSubjects,
  rankAndClassifyStudents,
} from '../utils/engine';
import {
  Users,
  ArrowDownWideNarrow,
  ArrowUpDown,
  Lock,
  ArrowRight,
  GraduationCap,
  ShieldAlert,
  RefreshCw,
  Loader2,
  CheckCircle2,
  X,
  Camera,
  Pencil,
  Check,
} from 'lucide-react';
import {
  DEFAULT_COMBINED_SECTION_NAME,
  getBengaliSection,
  getDefaultExamYear,
  toBengaliNum,
} from '../utils/bengali';
import { downloadBackupJson } from '../utils/backup';
import { buildSnapshotName } from '../utils/snapshots';
import {
  useSyncState,
  clearMySectionInCloud,
  syncWorkspaceSettingsToCloud,
  setSettingsFieldFocus,
  extractSyncErrorMessage,
  type SectionType,
  type WorkspaceSettings,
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
  const [examType, setExamType] = useState<string>(() => {
    return localStorage.getItem('examType') ?? 'বার্ষিক পরীক্ষা';
  });
  const [examYear, setExamYear] = useState<string>(() => {
    return localStorage.getItem('examYear') ?? getDefaultExamYear();
  });
  const [minMarks, setMinMarks] = useState<number>(() =>
    Number(localStorage.getItem('minMarks') || 0)
  );
  const [maxFailedSubjects, setMaxFailedSubjects] = useState<number | null>(() =>
    parseMaxFailedSubjects(localStorage.getItem('maxFailedSubjects'))
  );
  const [specConsSortMode, setSpecConsSortMode] = useState<'marks' | 'failed_then_marks'>(() =>
    localStorage.getItem('specConsSortMode') === 'failed_then_marks'
      ? 'failed_then_marks'
      : 'marks'
  );
  const [isEditingExamMeta, setIsEditingExamMeta] = useState(false);
  const [draftExamType, setDraftExamType] = useState(examType);
  const [draftExamYear, setDraftExamYear] = useState(examYear);
  const isEditingExamMetaRef = useRef(false);
  const isExamTypeFocusedRef = useRef(false);
  const isExamYearFocusedRef = useRef(false);
  const isLastRollFocusedRef = useRef(false);
  const lastRollDirtyRef = useRef(false);
  const lastRollSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mySectionRef = useRef<SectionType | null>(sync.mySection);
  isEditingExamMetaRef.current = isEditingExamMeta;
  mySectionRef.current = sync.mySection;

  useEffect(() => {
    return () => {
      setSettingsFieldFocus('examType', false);
      setSettingsFieldFocus('examYear', false);
      setSettingsFieldFocus('lastRollA', false);
      setSettingsFieldFocus('lastRollB', false);
      if (lastRollSyncTimerRef.current) {
        clearTimeout(lastRollSyncTimerRef.current);
      }
    };
  }, []);
  const [pendingContextChange, setPendingContextChange] =
    useState<PendingContextChange | null>(null);
  const [isSnapshotsOpen, setIsSnapshotsOpen] = useState(false);

  const [selectedSection, setSelectedSection] = useState<string>('A');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<ConsiderationCategory>('all');
  const [configuredLocalLastRoll, setConfiguredLocalLastRoll] = useState<number | undefined>(() => {
    return parseLastRoll(localStorage.getItem('entryLastRoll')) ?? undefined;
  });
  const [lastRollLimit, setLastRollLimit] = useState<number>(() => {
    return parseLastRoll(localStorage.getItem('entryLastRoll')) ?? DEFAULT_LAST_ROLL;
  });
  const [lastRollInput, setLastRollInput] = useState<string>(() => {
    const saved = parseLastRoll(localStorage.getItem('entryLastRoll')) ?? DEFAULT_LAST_ROLL;
    return String(saved);
  });
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [autoBackupFileName, setAutoBackupFileName] = useState<string | null>(null);
  const [autoBackupError, setAutoBackupError] = useState<string | null>(null);
  const [isRetryingCloudReset, setIsRetryingCloudReset] = useState(false);
  const [cloudRetryError, setCloudRetryError] = useState<string | null>(null);
  const [toastNotice, setToastNotice] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const isClass10 = className === '১০ম';
  const isGpaClass = className === '৯ম' || className === '১০ম';
  const snapshotCount = useLiveQuery(() => db.snapshots.count(), []) ?? 0;

  useEffect(() => {
    if (!toastNotice) return;
    const timer = setTimeout(() => setToastNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [toastNotice]);

  // Keep className, examType, examYear synchronized with Results tab, workspace sync, snapshots, and backup restores
  useEffect(() => {
    const handleSettingsSync = (e: Event) => {
      const custom = e as CustomEvent<Partial<WorkspaceSettings> | undefined>;
      const detail = custom.detail;
      if (!detail) return;
      if (detail.className) {
        setClassName(detail.className);
      }
      if (typeof detail.examType === 'string') {
        setExamType(detail.examType);
        if (!isExamTypeFocusedRef.current && !isEditingExamMetaRef.current) {
          setDraftExamType(detail.examType);
        }
      }
      if (typeof detail.examYear === 'string') {
        setExamYear(detail.examYear);
        if (!isExamYearFocusedRef.current && !isEditingExamMetaRef.current) {
          setDraftExamYear(detail.examYear);
        }
      }
      if (detail.minMarks !== undefined) {
        setMinMarks(Number(detail.minMarks ?? 0));
      }
      if (detail.maxFailedSubjects !== undefined) {
        setMaxFailedSubjects(parseMaxFailedSubjects(detail.maxFailedSubjects));
      }
      if (detail.specConsSortMode !== undefined) {
        setSpecConsSortMode(
          detail.specConsSortMode === 'failed_then_marks'
            ? 'failed_then_marks'
            : 'marks'
        );
      }
      if (!isLastRollFocusedRef.current && mySectionRef.current) {
        const ownRemote =
          mySectionRef.current === 'A' ? detail.lastRollA : detail.lastRollB;
        const parsedOwn = parseLastRoll(ownRemote);
        if (parsedOwn !== null) {
          setLastRollLimit(parsedOwn);
          setLastRollInput(String(parsedOwn));
        }
      }
    };
    const handleBackupRestored = () => {
      const nextClass = localStorage.getItem('className') || '৬ষ্ঠ';
      const nextExam = localStorage.getItem('examType') ?? 'বার্ষিক পরীক্ষা';
      const nextYear = localStorage.getItem('examYear') ?? getDefaultExamYear();
      setClassName(nextClass);
      setExamType(nextExam);
      setExamYear(nextYear);
      setDraftExamType(nextExam);
      setDraftExamYear(nextYear);
      setMinMarks(Number(localStorage.getItem('minMarks') || 0));
      setMaxFailedSubjects(parseMaxFailedSubjects(localStorage.getItem('maxFailedSubjects')));
      setSpecConsSortMode(
        localStorage.getItem('specConsSortMode') === 'failed_then_marks'
          ? 'failed_then_marks'
          : 'marks'
      );
      const rawRestoredLastRoll = parseLastRoll(localStorage.getItem('entryLastRoll')) ?? undefined;
      setConfiguredLocalLastRoll(rawRestoredLastRoll);
      const restoredLastRoll = rawRestoredLastRoll ?? DEFAULT_LAST_ROLL;
      setLastRollLimit(restoredLastRoll);
      setLastRollInput(String(restoredLastRoll));
    };
    window.addEventListener('eduresult-settings-synced', handleSettingsSync);
    window.addEventListener('eduresult-backup-restored', handleBackupRestored);
    return () => {
      window.removeEventListener('eduresult-settings-synced', handleSettingsSync);
      window.removeEventListener('eduresult-backup-restored', handleBackupRestored);
    };
  }, []);

  const commitContextDirectly = (
    nextClassName: string,
    nextExamType: string,
    nextExamYear: string
  ) => {
    const isClassChanged = nextClassName !== className;

    setClassName(nextClassName);
    setExamType(nextExamType);
    setExamYear(nextExamYear);
    setDraftExamType(nextExamType);
    setDraftExamYear(nextExamYear);
    localStorage.setItem('className', nextClassName);
    localStorage.setItem('examType', nextExamType);
    localStorage.setItem('examYear', nextExamYear);

    if (isClassChanged) {
      setMinMarks(0);
      setMaxFailedSubjects(null);
      setSpecConsSortMode('marks');
      localStorage.setItem('minMarks', '0');
      localStorage.removeItem('maxFailedSubjects');
      localStorage.setItem('specConsSortMode', 'marks');
      localStorage.setItem('sectionName', DEFAULT_COMBINED_SECTION_NAME);
      localStorage.setItem('teacher1', '');
      localStorage.setItem('teacher2', '');
    }

    const syncDetail = {
      className: nextClassName,
      examType: nextExamType,
      examYear: nextExamYear,
      ...(isClassChanged
        ? {
            minMarks: 0,
            maxFailedSubjects: null,
            specConsSortMode: 'marks' as const,
            sectionName: DEFAULT_COMBINED_SECTION_NAME,
            teacher1: '',
            teacher2: '',
          }
        : {}),
    };

    window.dispatchEvent(
      new CustomEvent('eduresult-settings-synced', {
        detail: syncDetail,
      })
    );
    if (sync.workspace) {
      syncWorkspaceSettingsToCloud(syncDetail);
    }
  };

  const requestContextChange = async (
    nextClassName: string,
    nextExamType: string,
    nextExamYear: string
  ) => {
    if (
      nextClassName === className &&
      nextExamType === examType &&
      nextExamYear === examYear
    ) {
      setIsEditingExamMeta(false);
      return;
    }

    const activeScopeSection = sync.workspace && sync.mySection ? sync.mySection : null;
    const marksExist = await hasAnyStudentMarks(activeScopeSection);
    if (marksExist) {
      setPendingContextChange({
        currentClassName: className,
        currentExamType: examType,
        currentExamYear: examYear,
        nextClassName,
        nextExamType,
        nextExamYear,
      });
      return;
    }

    commitContextDirectly(nextClassName, nextExamType, nextExamYear);
    setIsEditingExamMeta(false);
  };

  const handleClassChange = (newClass: string) => {
    requestContextChange(newClass, examType, examYear);
  };

  const handleApplyExamMeta = () => {
    const cleanExam = draftExamType.trim() || 'বার্ষিক পরীক্ষা';
    const cleanYear = draftExamYear.trim() || getDefaultExamYear();
    setDraftExamType(cleanExam);
    setDraftExamYear(cleanYear);
    requestContextChange(className, cleanExam, cleanYear);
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

  const myCloudLastRoll = isPaired
    ? sync.mySection === 'A'
      ? sync.workspace?.settings?.lastRollA
      : sync.workspace?.settings?.lastRollB
    : undefined;

  useEffect(() => {
    if (!isPaired || isLastRollFocusedRef.current) return;
    const parsed = parseLastRoll(myCloudLastRoll);
    if (parsed !== null) {
      setLastRollLimit(parsed);
      setLastRollInput(String(parsed));
    }
  }, [isPaired, myCloudLastRoll]);

  const partnerCloudLastRoll = isReadOnlyPartnerSection
    ? selectedSection === 'A'
      ? sync.workspace?.settings?.lastRollA
      : sync.workspace?.settings?.lastRollB
    : undefined;

  const activeSectionLastRoll = isReadOnlyPartnerSection
    ? (parseLastRoll(partnerCloudLastRoll) ?? DEFAULT_LAST_ROLL)
    : lastRollLimit;

  const activeConfiguredLastRoll: number | undefined = isReadOnlyPartnerSection
    ? (parseLastRoll(partnerCloudLastRoll) ?? undefined)
    : isPaired
    ? (parseLastRoll(myCloudLastRoll) ?? configuredLocalLastRoll)
    : configuredLocalLastRoll;

  const displayedLastRollInput = isReadOnlyPartnerSection
    ? String(activeSectionLastRoll)
    : lastRollInput;

  // Load all students for the selected section reactively using compound index [section+roll]
  const sectionStudents = useLiveQuery(
    async () => {
      if (!selectedSection) return [];
      return await db.students
        .where('[section+roll]')
        .between([selectedSection, Dexie.minKey], [selectedSection, Dexie.maxKey])
        .toArray();
    },
    [selectedSection]
  );

  const highestRollWithData = useMemo(() => {
    if (!sectionStudents) return 0;
    let maxRoll = 0;
    for (const s of sectionStudents) {
      if (isStudentRecordNonEmpty(s) && s.roll > maxRoll) {
        maxRoll = s.roll;
      }
    }
    return maxRoll;
  }, [sectionStudents]);

  const visibleMaxRoll = Math.min(200, Math.max(activeSectionLastRoll, highestRollWithData));

  const pushOwnLastRollToCloud = (nextVal: number, immediate: boolean) => {
    if (!isPaired || !sync.mySection) return;
    const payload: Partial<WorkspaceSettings> =
      sync.mySection === 'A' ? { lastRollA: nextVal } : { lastRollB: nextVal };
    if (lastRollSyncTimerRef.current) {
      clearTimeout(lastRollSyncTimerRef.current);
      lastRollSyncTimerRef.current = null;
    }
    if (immediate) {
      syncWorkspaceSettingsToCloud(payload);
    } else {
      lastRollSyncTimerRef.current = setTimeout(() => {
        lastRollSyncTimerRef.current = null;
        syncWorkspaceSettingsToCloud(payload);
      }, 400);
    }
  };

  const updateLastRollLimit = (nextRoll: number) => {
    if (isReadOnlyPartnerSection) return;
    const clamped = Math.max(1, Math.min(200, Math.trunc(nextRoll)));
    setConfiguredLocalLastRoll(clamped);
    setLastRollLimit(clamped);
    setLastRollInput(String(clamped));
    localStorage.setItem('entryLastRoll', String(clamped));
    pushOwnLastRollToCloud(clamped, true);
  };

  const handleLastRollInputChange = (raw: string) => {
    if (isReadOnlyPartnerSection) return;
    lastRollDirtyRef.current = true;
    setLastRollInput(raw);
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (num >= 1 && num <= 200) {
        setConfiguredLocalLastRoll(num);
        setLastRollLimit(num);
        localStorage.setItem('entryLastRoll', String(num));
        pushOwnLastRollToCloud(num, false);
      }
    }
  };

  const handleLastRollInputFocus = () => {
    if (isReadOnlyPartnerSection) return;
    isLastRollFocusedRef.current = true;
    lastRollDirtyRef.current = false;
    if (isPaired && sync.mySection) {
      setSettingsFieldFocus(sync.mySection === 'A' ? 'lastRollA' : 'lastRollB', true);
    }
  };

  const handleLastRollInputBlur = () => {
    isLastRollFocusedRef.current = false;
    setSettingsFieldFocus('lastRollA', false);
    setSettingsFieldFocus('lastRollB', false);
    if (isReadOnlyPartnerSection) return;
    const wasDirty = lastRollDirtyRef.current;
    lastRollDirtyRef.current = false;
    const trimmed = lastRollInput.trim();
    if (wasDirty && /^\d+$/.test(trimmed)) {
      updateLastRollLimit(Number(trimmed));
    } else if (!/^\d+$/.test(trimmed)) {
      setLastRollInput(String(lastRollLimit));
    }
  };

  const handleShowMoreRolls = () => {
    if (isReadOnlyPartnerSection) return;
    updateLastRollLimit(Math.min(200, visibleMaxRoll + 20));
  };

  // When switching sections: automatically reset active filter and search query to show all students
  const handleSectionChange = (newSection: string) => {
    setSelectedSection(newSection);
    setActiveFilter('all');
    setSearchQuery('');
  };

  const classificationSettings = useMemo(
    () => ({
      minMarks,
      maxFailedSubjects,
      isGpaClass,
    }),
    [minMarks, maxFailedSubjects, isGpaClass]
  );

  // Authoritative pending rolls for the active section (empty section => 0; unset শেষ রোল => auto mode; excluding বাদ)
  const pendingRolls = useMemo(() => {
    if (!sectionStudents) return [];
    return getPendingRolls(sectionStudents, classificationSettings, {
      targetSection: selectedSection,
      lastRoll: activeConfiguredLastRoll,
    });
  }, [sectionStudents, classificationSettings, selectedSection, activeConfiguredLastRoll]);

  const pendingRollSet = useMemo(() => {
    return new Set(pendingRolls.map((s) => s.roll));
  }, [pendingRolls]);

  // Feature 1: Memoized category statistics across the entire active section using shared classifyStudent
  const categoryStats = useMemo(() => {
    if (!sectionStudents) {
      return {
        all: 0,
        merit: 0,
        first_consideration: 0,
        second_consideration: 0,
        special_consideration: 0,
        not_passed: 0,
        pending: 0,
      };
    }

    let merit = 0;
    let first_consideration = 0;
    let second_consideration = 0;
    let special_consideration = 0;
    let not_passed = 0;

    for (const s of sectionStudents) {
      if (s.excluded === true) continue;
      const { category } = classifyStudent(s, classificationSettings);
      if (category === 'merit') merit++;
      else if (category === 'first_consideration') first_consideration++;
      else if (category === 'second_consideration') second_consideration++;
      else if (category === 'special_consideration') special_consideration++;
      else if (category === 'not_passed') not_passed++;
    }

    return {
      all: sectionStudents.length,
      merit,
      first_consideration,
      second_consideration,
      special_consideration,
      not_passed,
      pending: pendingRolls.length,
    };
  }, [sectionStudents, classificationSettings, pendingRolls]);

  // Feature 2: Section-wide Serial Rank Map calculation using shared rankAndClassifyStudents
  const sectionRankMap = useMemo(() => {
    if (!sectionStudents) return new Map<number, number>();

    const ranked = rankAndClassifyStudents(sectionStudents, {
      ...classificationSettings,
      specConsSortMode,
    });

    const rankMap = new Map<number, number>();
    ranked.forEach((student, index) => {
      rankMap.set(student.roll, student.newRoll ?? index + 1);
    });

    return rankMap;
  }, [sectionStudents, classificationSettings, specConsSortMode]);

  // Feature 2: Category-triggered ranking-aligned sorting and filtering
  const displayedStudents = useMemo(() => {
    if (!sectionStudents) return [];

    // 1. Cap rendered rolls to শেষ রোল (or highest roll with data) when not searching
    let list = sectionStudents;
    if (!searchQuery.trim()) {
      list = list.filter((s) => s.roll <= visibleMaxRoll);
    }

    // 2. Filter by category using authoritative pendingRollSet for 'pending' and classifyStudent otherwise
    if (activeFilter === 'pending') {
      list = list.filter((s) => pendingRollSet.has(s.roll));
    } else if (activeFilter !== 'all') {
      list = list.filter(
        (s) => classifyStudent(s, classificationSettings).category === activeFilter
      );
    }

    // 3. Filter by roll search query
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter((s) => s.roll.toString().includes(q));
    }

    // 4. Category-Triggered Sorting:
    // When Any Ranked Category Filter is Active, follow exact sectionRankMap order from engine.ts
    const isConsiderationFilterActive =
      activeFilter === 'merit' ||
      activeFilter === 'first_consideration' ||
      activeFilter === 'second_consideration' ||
      activeFilter === 'special_consideration' ||
      activeFilter === 'not_passed';

    if (isConsiderationFilterActive) {
      return [...list].sort((a, b) => {
        const rankA = sectionRankMap.get(a.roll) ?? Number.MAX_SAFE_INTEGER;
        const rankB = sectionRankMap.get(b.roll) ?? Number.MAX_SAFE_INTEGER;
        if (rankA !== rankB) return rankA - rankB;
        return a.roll - b.roll;
      });
    }

    // Default (No filter or Pending): Natural roster order by roll ascending
    return [...list].sort((a, b) => a.roll - b.roll);
  }, [
    sectionStudents,
    visibleMaxRoll,
    activeFilter,
    searchQuery,
    classificationSettings,
    pendingRollSet,
    sectionRankMap,
  ]);

  const handleOpenResetModal = async () => {
    setAutoBackupFileName(null);
    setAutoBackupError(null);
    setIsResetModalOpen(true);
    try {
      const { fileName } = await downloadBackupJson();
      setAutoBackupFileName(fileName);
    } catch (err) {
      setAutoBackupError(
        err instanceof Error ? err.message : 'স্বয়ংক্রিয় ব্যাকআপ ডাউনলোড ব্যর্থ হয়েছে।'
      );
    }
  };

  const handleResetCompleted = () => {
    setActiveFilter('all');
    setSearchQuery('');
    setCloudRetryError(null);
    setToastNotice({
      type: 'success',
      message: isPaired
        ? `Section ${sync.mySection}-এর ডাটা ব্যাকআপসহ সফলভাবে রিসেট করা হয়েছে।`
        : 'সকল শিক্ষার্থীর ডাটা ব্যাকআপসহ সফলভাবে রিসেট করা হয়েছে।',
    });
  };

  const handleRetryCloudClearBanner = async () => {
    if (!isPaired || !sync.mySection) return;
    setIsRetryingCloudReset(true);
    setCloudRetryError(null);
    try {
      await clearMySectionInCloud(sync.mySection);
      setToastNotice({
        type: 'success',
        message: `ক্লাউড থেকে Section ${sync.mySection}-এর পুরোনো ডাটা সফলভাবে মুছে ফেলা হয়েছে।`,
      });
    } catch (err) {
      setCloudRetryError(
        extractSyncErrorMessage(err, 'ক্লাউড রিসেট ব্যর্থ হয়েছে। ইন্টারনেট সংযোগ পরীক্ষা করুন।')
      );
    } finally {
      setIsRetryingCloudReset(false);
    }
  };

  const isConsiderationFilterActive =
    activeFilter === 'merit' ||
    activeFilter === 'first_consideration' ||
    activeFilter === 'second_consideration' ||
    activeFilter === 'special_consideration' ||
    activeFilter === 'not_passed';

  return (
    <div className="max-w-6xl mx-auto space-y-2.5">
      {/* Class Selection Bar + Visible Working Label + Snapshots Trigger */}
      <div className="bg-white dark:bg-gray-800 rounded-xl p-2.5 sm:p-3 border-2 border-gray-300 dark:border-gray-600 shadow-sm space-y-2.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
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
                <p className="text-xs font-bold text-gray-600 dark:text-gray-300 hidden md:block">
                  নম্বর এন্ট্রির আগে নির্ধারিত শ্রেণি নির্বাচন করুন
                </p>
              </div>
            </div>
            <span className="text-xs font-black text-purple-800 dark:text-purple-300 md:hidden bg-purple-50 dark:bg-purple-950/60 px-2 py-0.5 rounded border border-purple-200 dark:border-purple-800">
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
                  className={`min-h-[42px] py-1.5 sm:py-2 px-1 rounded-lg text-xs font-black transition-all duration-150 cursor-pointer flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 text-center border-2 select-none leading-none ${
                    isSelected
                      ? 'bg-blue-600 text-white border-blue-700 shadow-sm ring-1 ring-blue-400'
                      : 'bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-950 dark:text-gray-50 border-gray-300 dark:border-gray-500'
                  }`}
                >
                  <span>{c.label}</span>
                  {c.isGpa ? (
                    <span
                      className={`text-xs px-1 py-0.2 rounded font-black tracking-tight ${
                        isSelected
                          ? 'bg-blue-800 text-white'
                          : 'bg-purple-200 text-purple-950 dark:bg-purple-900 dark:text-purple-100'
                      }`}
                    >
                      GPA
                    </span>
                  ) : (
                    <span className="hidden sm:inline text-xs opacity-85 font-bold">শ্রেণি</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Visible Working Label: class · exam name · year + Quick Edit + Snapshots */}
        <div className="pt-2 border-t border-gray-200 dark:border-gray-700 flex flex-wrap items-center justify-between gap-2">
          {isEditingExamMeta ? (
            <div className="flex flex-wrap items-center gap-1.5 flex-1">
              <label htmlFor="entry-exam-type" className="sr-only">
                পরীক্ষার নাম
              </label>
              <input
                id="entry-exam-type"
                type="text"
                value={draftExamType}
                onChange={(e) => setDraftExamType(e.target.value)}
                onFocus={() => {
                  isExamTypeFocusedRef.current = true;
                  setSettingsFieldFocus('examType', true);
                }}
                onBlur={() => {
                  isExamTypeFocusedRef.current = false;
                  setSettingsFieldFocus('examType', false);
                }}
                placeholder="পরীক্ষার নাম"
                className="min-h-[40px] h-10 px-2.5 rounded-lg border-2 border-blue-500 bg-white dark:bg-gray-900 text-xs font-black text-gray-950 dark:text-white placeholder:text-gray-600 dark:placeholder:text-gray-400 w-44 sm:w-52"
              />
              <label htmlFor="entry-exam-year" className="sr-only">
                পরীক্ষার সাল
              </label>
              <input
                id="entry-exam-year"
                type="text"
                value={draftExamYear}
                onChange={(e) => setDraftExamYear(e.target.value)}
                onFocus={() => {
                  isExamYearFocusedRef.current = true;
                  setSettingsFieldFocus('examYear', true);
                }}
                onBlur={() => {
                  isExamYearFocusedRef.current = false;
                  setSettingsFieldFocus('examYear', false);
                }}
                placeholder="সাল (যেমন ২০২৬)"
                className="min-h-[40px] h-10 px-2.5 rounded-lg border-2 border-blue-500 bg-white dark:bg-gray-900 text-xs font-black text-gray-950 dark:text-white placeholder:text-gray-600 dark:placeholder:text-gray-400 w-28"
              />
              <button
                type="button"
                onClick={handleApplyExamMeta}
                className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-lg text-xs font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              >
                <Check size={13} />
                <span>প্রয়োগ</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftExamType(examType);
                  setDraftExamYear(examYear);
                  setIsEditingExamMeta(false);
                }}
                className="min-h-[40px] px-3 rounded-lg text-xs font-bold bg-gray-200 hover:bg-gray-300 dark:bg-gray-700 dark:text-white cursor-pointer"
              >
                বাতিল
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-bold text-gray-600 dark:text-gray-300">সক্রিয় ডাটা:</span>
              <span className="font-black text-slate-950 dark:text-white bg-slate-100 dark:bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600">
                {buildSnapshotName(className, examType, examYear)}
              </span>
              <button
                type="button"
                onClick={() => {
                  setDraftExamType(examType);
                  setDraftExamYear(examYear);
                  setIsEditingExamMeta(true);
                }}
                className="inline-flex items-center gap-1 min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs font-extrabold text-blue-700 dark:text-blue-300 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 border border-blue-300 dark:border-blue-700 cursor-pointer"
                title="পরীক্ষার নাম বা সাল পরিবর্তন করুন"
              >
                <Pencil size={12} />
                <span>পরীক্ষা / সাল</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsSnapshotsOpen(true)}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-black bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border-2 border-indigo-300 dark:bg-indigo-950/60 dark:hover:bg-indigo-950 dark:text-indigo-200 dark:border-indigo-700 cursor-pointer shrink-0"
          >
            <Camera size={13} className="shrink-0" />
            <span>স্ন্যাপশট ({toBengaliNum(snapshotCount)})</span>
          </button>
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
            <Lock size={14} className="text-amber-700 dark:text-amber-400 shrink-0" />
            <span>
              <strong>{isClass10 ? (selectedSection === 'A' ? "শাখা 'ক'" : "শাখা 'খ'") : `${getBengaliSection(selectedSection)} শাখা`}</strong>{' '}
              <strong>শুধুমাত্র দেখার মোডে</strong> দেখছেন
              {sync.partnerMember?.displayName
                ? ` (${sync.partnerMember.displayName})`
                : ''}
              ।
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleSectionChange(sync.mySection!)}
            className="flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer"
          >
            <span>{getBengaliSection(sync.mySection)} শাখা এন্ট্রি করুন</span>
            <ArrowRight size={12} />
          </button>
        </div>
      )}

      {/* Persistent Error Banner if Paired Local Reset Couldn't Clear Cloud */}
      {isPaired && sync.pendingCloudReset && sync.mySection && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-red-50 dark:bg-red-950/70 border-2 border-red-500 text-red-950 dark:text-red-100 text-xs sm:text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-sm"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert size={18} className="text-red-700 dark:text-red-300 shrink-0 mt-0.5" />
            <div className="space-y-0.5 font-bold">
              <p className="font-black text-red-800 dark:text-red-200">
                ক্লাউড থেকে {getBengaliSection(sync.mySection)} শাখার ডাটা মুছা এখনো বাকি রয়েছে!
              </p>
              <p className="text-xs leading-snug">
                {cloudRetryError ||
                  'লোকাল ডাটা মুছে ফেলা হয়েছে এবং পরবর্তী সিঙ্কেও পুরোনো ডাটা ফিরে আসবে না। অনলাইনে এসে নিচের বাটনে চাপ দিয়ে ক্লাউড থেকেও মুছে দিন।'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isRetryingCloudReset}
            onClick={handleRetryCloudClearBanner}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-black shrink-0 cursor-pointer disabled:opacity-60"
          >
            {isRetryingCloudReset ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>চেষ্টা চলছে...</span>
              </>
            ) : (
              <>
                <RefreshCw size={13} />
                <span>ক্লাউড রিসেট আবার চেষ্টা করুন</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Compact Roster Toolbar: Student Count, শেষ রোল, Sort Info & Data Safety Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-gray-800 dark:text-gray-200">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-black text-gray-950 dark:text-white">
            {toBengaliNum(displayedStudents.length)} জন শিক্ষার্থী
          </span>
          {displayedStudents.length !== (sectionStudents?.length || 0) && (
            <span className="text-gray-600 dark:text-gray-300 font-bold">
              (মোট {toBengaliNum(sectionStudents?.length || 0)})
            </span>
          )}
          <span className="text-gray-600 dark:text-gray-400">•</span>
          {isConsiderationFilterActive ? (
            <span className="text-blue-700 dark:text-blue-400 font-extrabold flex items-center gap-1">
              <ArrowDownWideNarrow size={13} />
              {isGpaClass && activeFilter === 'merit'
                ? 'সর্বোচ্চ জিপিএ ও নম্বর অনুযায়ী'
                : 'সর্বোচ্চ নম্বর অনুযায়ী'}
            </span>
          ) : (
            <span className="text-gray-700 dark:text-gray-300 font-bold flex items-center gap-1">
              <ArrowUpDown size={13} />
              রোল ১–{toBengaliNum(visibleMaxRoll)}
            </span>
          )}

          <div className="inline-flex items-center gap-1.5 ml-1 bg-white dark:bg-gray-800 px-2.5 min-h-[40px] rounded-lg border border-gray-300 dark:border-gray-600">
            <label
              htmlFor="entry-last-roll"
              className="font-extrabold text-gray-700 dark:text-gray-200 cursor-pointer"
            >
              শেষ রোল:
            </label>
            <input
              id="entry-last-roll"
              type="text"
              inputMode="numeric"
              disabled={isReadOnlyPartnerSection}
              value={displayedLastRollInput}
              onChange={(e) => handleLastRollInputChange(e.target.value)}
              onFocus={handleLastRollInputFocus}
              onBlur={handleLastRollInputBlur}
              className={`w-12 h-9 text-center font-black text-gray-950 dark:text-white bg-transparent border-b border-gray-400 dark:border-gray-500 focus:border-blue-600 tabular-nums ${
                isReadOnlyPartnerSection ? 'opacity-60 cursor-not-allowed' : ''
              }`}
            />
          </div>
        </div>

        <DataSafetyButtons
          showResetButton={!isReadOnlyPartnerSection}
          onShowResetModal={handleOpenResetModal}
          onNotice={(type, message) => setToastNotice({ type, message })}
        />
      </div>

      {/* Student List */}
      <div>
        {!selectedSection ? (
          <div className="text-center py-12 text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 rounded-2xl border border-dashed border-gray-200 dark:border-gray-700">
            নম্বর এন্ট্রি শুরু করতে অনুগ্রহ করে একটি শাখা নির্বাচন করুন।
          </div>
        ) : sectionStudents === undefined ? (
          <div className="text-center py-16 text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700">
            <div className="animate-pulse space-y-3 max-w-sm mx-auto">
              <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-3/4 mx-auto"></div>
              <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-1/2 mx-auto"></div>
            </div>
            <p className="mt-4 text-sm">শিক্ষার্থীর তালিকা লোড হচ্ছে...</p>
          </div>
        ) : displayedStudents.length === 0 ? (
          <div className="text-center py-16 bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 p-6 space-y-3">
            <div className="w-12 h-12 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center mx-auto text-gray-600 dark:text-gray-300">
              <Users size={24} />
            </div>
            <p className="text-base font-semibold text-gray-800 dark:text-gray-200">
              কোনো শিক্ষার্থী পাওয়া যায়নি
            </p>
            <p className="text-sm text-gray-600 dark:text-gray-300 max-w-md mx-auto">
              {searchQuery
                ? `${getBengaliSection(selectedSection)} শাখায় "${searchQuery}" রোলের সাথে মিলে এমন কোনো শিক্ষার্থী পাওয়া যায়নি।`
                : activeFilter !== 'all'
                ? 'এই শাখায় নির্বাচিত ক্যাটাগরিতে এখনো কোনো শিক্ষার্থী নেই।'
                : 'এই শাখায় এখনো কোনো শিক্ষার্থীর তথ্য নেই।'}
            </p>
            {(searchQuery || activeFilter !== 'all') && (
              <div className="pt-2 flex justify-center gap-2">
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="min-h-[40px] px-3.5 py-1.5 text-xs font-bold rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:text-white cursor-pointer"
                  >
                    সার্চ মুছুন
                  </button>
                )}
                {activeFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setActiveFilter('all')}
                    className="min-h-[40px] px-3.5 py-1.5 text-xs font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                  >
                    সকল শিক্ষার্থী দেখুন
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
                minMarks={minMarks}
                maxFailedSubjects={maxFailedSubjects}
              />
            ))}

            {!isReadOnlyPartnerSection &&
              visibleMaxRoll < 200 &&
              !searchQuery.trim() &&
              (activeFilter === 'all' || activeFilter === 'pending') && (
                <div className="pt-2 pb-4 flex justify-center">
                  <button
                    type="button"
                    onClick={handleShowMoreRolls}
                    className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-black bg-white hover:bg-blue-50 dark:bg-gray-800 dark:hover:bg-gray-700 text-blue-700 dark:text-blue-300 border-2 border-blue-400 dark:border-blue-700 shadow-xs transition-colors cursor-pointer"
                  >
                    <span>
                      আরও রোল দেখান ({toBengaliNum(visibleMaxRoll + 1)}–
                      {toBengaliNum(Math.min(200, visibleMaxRoll + 20))})
                    </span>
                  </button>
                </div>
              )}
          </div>
        )}
      </div>

      {/* Context Switch Guard Modal */}
      <ContextChangeGuardModal
        pendingChange={pendingContextChange}
        onCancel={() => {
          setPendingContextChange(null);
          setDraftExamType(examType);
          setDraftExamYear(examYear);
        }}
        onCompleted={(res) => {
          setPendingContextChange(null);
          setIsEditingExamMeta(false);
          setClassName(res.nextClassName);
          setExamType(res.nextExamType);
          setExamYear(res.nextExamYear);
          setDraftExamType(res.nextExamType);
          setDraftExamYear(res.nextExamYear);
          setActiveFilter('all');
          setSearchQuery('');

          if (res.cloudClearError) {
            setCloudRetryError(res.cloudClearError);
            setToastNotice({
              type: 'error',
              message: `নতুন শ্রেণি/পরীক্ষায় পরিবর্তন হয়েছে, তবে ক্লাউড ডাটা মুছতে ব্যর্থ হয়েছে: ${res.cloudClearError}`,
            });
          } else if (res.mode === 'snapshot') {
            setToastNotice({
              type: 'success',
              message: `স্ন্যাপশট সেভ হয়েছে (${res.snapshotName}) এবং নতুন তালিকায় পরিবর্তন সম্পন্ন হয়েছে।`,
            });
          } else {
            setToastNotice({
              type: 'success',
              message: `ব্যাকআপ ডাউনলোড (${res.backupFileName}) করে নতুন তালিকায় শুরু হয়েছে।`,
            });
          }
        }}
      />

      {/* Snapshots Screen Modal */}
      <SnapshotsModal
        isOpen={isSnapshotsOpen}
        onClose={() => setIsSnapshotsOpen(false)}
        onNotice={(type, message) => setToastNotice({ type, message })}
      />

      {/* Reset Confirmation Modal with Auto-Backup + Typed Confirmation */}
      <ResetConfirmationModal
        isOpen={isResetModalOpen}
        onClose={() => setIsResetModalOpen(false)}
        onResetCompleted={handleResetCompleted}
        autoBackupFileName={autoBackupFileName}
        autoBackupError={autoBackupError}
      />

      {/* Toast Notification */}
      {toastNotice && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 max-w-sm">
          <div
            className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border-2 text-xs sm:text-sm font-bold ${
              toastNotice.type === 'success'
                ? 'bg-emerald-950 text-emerald-50 border-emerald-500'
                : toastNotice.type === 'error'
                ? 'bg-red-950 text-red-50 border-red-500'
                : 'bg-slate-900 text-slate-50 border-slate-600'
            }`}
          >
            {toastNotice.type === 'success' ? (
              <CheckCircle2 size={17} className="text-emerald-400 shrink-0" />
            ) : (
              <ShieldAlert size={17} className="text-amber-400 shrink-0" />
            )}
            <span className="flex-1 leading-snug">{toastNotice.message}</span>
            <button
              type="button"
              onClick={() => setToastNotice(null)}
              aria-label="বার্তা বন্ধ করুন"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
