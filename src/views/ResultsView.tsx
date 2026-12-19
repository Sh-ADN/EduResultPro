import React, { useState, useEffect, useId, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, hasAnyStudentMarks, type Student } from '../db';
import {
  compileResults,
  formatPendingRollsWarning,
  getEmptySections,
  getPendingRolls,
  parseLastRoll,
  parseMaxFailedSubjects,
  TIE_BREAKER_RULE,
  CAT_MERIT,
  CAT_1ST_CONS,
  CAT_2ND_CONS,
  CAT_SPEC_CONS,
  CAT_NOT_PASSED,
} from '../utils/engine';
import {
  DEFAULT_COMBINED_SECTION_NAME,
  formatOldRoll,
  formatStudentRoll,
  getBengaliSection,
  getPrintedSectionLabel,
  sanitizeSharedSectionName,
  toBengaliNum,
  formatGpaDisplay,
  getDefaultExamYear,
} from '../utils/bengali';
import {
  RefreshCw,
  Settings2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Printer,
  Share2,
  ChevronDown,
  Check,
  ArrowDownWideNarrow,
  GraduationCap,
  BookOpen,
  Calendar,
  Layers,
  Hash,
  ShieldAlert,
  ShieldCheck,
  Info,
  Loader2,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  setSettingsFieldFocus,
  syncWorkspaceSettingsToCloud,
  useSyncState,
  type WorkspaceSettings,
} from '../services/syncService';
import {
  generateA4PdfBlob,
  generateCsvBlob,
  generateDocBlob,
  getExportFileBaseName,
  PRINT_FONT_FAMILY,
  triggerBlobDownload,
  type CsvExportRow,
  type DocExportData,
} from '../utils/pdfGenerator';
import { DataSafetyButtons } from '../components/DataSafetyControls';
import ContextChangeGuardModal, {
  type PendingContextChange,
} from '../components/ContextChangeGuardModal';
import { readLocalSettingsForBackup } from '../utils/backup';
import {
  buildContextLabel,
  readTopNamesForContext,
  writeTopNamesForContext,
} from '../utils/topNames';

type ActionPromptType =
  | 'download-pdf'
  | 'share-pdf'
  | 'download-doc'
  | 'share-doc'
  | 'print-pdf'
  | 'download-csv';

interface SelectOption<T extends string> {
  value: T;
  label: string;
  sublabel?: string;
  badge?: string;
}

function PremiumSelect<T extends string>({
  label,
  icon,
  value,
  options,
  onChange,
  className = '',
}: {
  label: string;
  icon?: React.ReactNode;
  value: T;
  options: SelectOption<T>[];
  onChange: (val: T) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const selectId = useId();

  const selectedOption = options.find((o) => o.value === value) || options[0];

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={`flex flex-col gap-1.5 relative ${className}`}>
      <label
        id={`${selectId}-label`}
        htmlFor={selectId}
        className="text-xs font-black tracking-tight text-slate-800 dark:text-slate-200 flex items-center gap-1.5 select-none"
      >
        {icon && <span className="text-slate-600 dark:text-slate-300 shrink-0">{icon}</span>}
        <span className="truncate">{label}</span>
      </label>

      <button
        id={selectId}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${selectId}-label ${selectId}`}
        onClick={() => setOpen((prev) => !prev)}
        className={`group relative w-full min-h-[40px] h-10 px-3 rounded-lg text-left flex items-center justify-between gap-2 transition-all duration-150 cursor-pointer border-2 ${
          open
            ? 'bg-white dark:bg-slate-900 border-blue-600 dark:border-blue-400 ring-2 ring-blue-500/20 shadow-xs'
            : 'bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 border-slate-300 hover:border-slate-400 dark:border-slate-600 shadow-2xs'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="text-xs sm:text-sm font-black text-slate-950 dark:text-slate-50 truncate">
            {selectedOption?.label}
          </span>
          {selectedOption?.badge && (
            <span className="hidden sm:inline-block text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0">
              · {selectedOption.badge}
            </span>
          )}
        </div>
        <span
          className={`w-5 h-5 rounded-md flex items-center justify-center text-slate-600 group-hover:text-slate-800 dark:text-slate-300 dark:group-hover:text-slate-100 transition-transform duration-150 shrink-0 ${
            open ? 'rotate-180 text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60' : ''
          }`}
        >
          <ChevronDown size={14} strokeWidth={2.25} />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-labelledby={`${selectId}-label`}
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 min-w-[220px] bg-white/98 dark:bg-slate-900/98 backdrop-blur-xl rounded-xl border border-slate-200/90 dark:border-slate-700/90 shadow-xl shadow-slate-900/12 dark:shadow-black/50 p-1.5"
        >
          <div className="space-y-0.5">
            {options.map((option) => {
              const isSelected = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className={`w-full min-h-[44px] text-left px-2.5 py-2 rounded-lg flex items-start justify-between gap-2.5 transition-colors duration-100 cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50/90 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-xs sm:text-sm leading-snug ${
                          isSelected ? 'font-bold text-blue-700 dark:text-blue-300' : 'font-semibold'
                        }`}
                      >
                        {option.label}
                      </span>
                      {option.badge && (
                        <span className="text-xs text-slate-600 dark:text-slate-300 font-normal">
                          · {option.badge}
                        </span>
                      )}
                    </div>
                    {option.sublabel && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-tight">
                        {option.sublabel}
                      </p>
                    )}
                  </div>
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 mt-0.5 transition-opacity ${
                      isSelected
                        ? 'bg-blue-600 text-white opacity-100 shadow-2xs'
                        : 'opacity-0'
                    }`}
                  >
                    <Check size={11} strokeWidth={3} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const SPEC_CONS_OPTIONS: SelectOption<'marks' | 'failed_then_marks'>[] = [
  {
    value: 'marks',
    label: 'মোট নম্বর অগ্রাধিকার',
    badge: 'সাধারণ',
    sublabel: 'ফেইল সংখ্যা বিবেচনা না করে সর্বোচ্চ মোট নম্বর অনুযায়ী ক্রম',
  },
  {
    value: 'failed_then_marks',
    label: 'ফেইল সংখ্যা আগে, তারপর নম্বর',
    badge: 'কঠোর',
    sublabel: 'কম ফেইল বিষয় আগে, তারপর মোট নম্বর অনুযায়ী ক্রম',
  },
];

const CLASS_NAME_OPTIONS: SelectOption<string>[] = [
  { value: '৬ষ্ঠ', label: '৬ষ্ঠ শ্রেণি', badge: 'নম্বর ভিত্তিক' },
  { value: '৭ম', label: '৭ম শ্রেণি', badge: 'নম্বর ভিত্তিক' },
  { value: '৮ম', label: '৮ম শ্রেণি', badge: 'নম্বর ভিত্তিক' },
  { value: '৯ম', label: '৯ম শ্রেণি', badge: 'জিপিএ সহ' },
  { value: '১০ম', label: '১০ম শ্রেণি', badge: 'জিপিএ সহ' },
];

const CLASS_10_SECTION_OPTIONS: SelectOption<'A' | 'B'>[] = [
  { value: 'A', label: "শাখা 'ক'", badge: 'শাখা ক' },
  { value: 'B', label: "শাখা 'খ'", badge: 'শাখা খ' },
];

const MAX_FAILED_OPTIONS: SelectOption<string>[] = [
  {
    value: 'na',
    label: 'N/A',
    badge: 'সাধারণ',
    sublabel: 'কোনো সীমা নেই (সকল পাশ-ফেল বিবেচিত হবে)',
  },
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
    value: String(n),
    label: `${toBengaliNum(n)} টি`,
    sublabel: `${toBengaliNum(n)}টির বেশি বিষয়ে ফেইল করলে অনুত্তীর্ণ`,
  })),
];

export default function ResultsView({
  onGoToEntry,
}: {
  onGoToEntry?: () => void;
} = {}) {
  const sync = useSyncState();
  const [results, setResults] = useState<Student[]>([]);
  const [pendingIncomplete, setPendingIncomplete] = useState<Student[]>([]);
  const [emptySections, setEmptySections] = useState<('A' | 'B')[]>([]);
  const [loading, setLoading] = useState(true);
  const [topStudentNames, setTopStudentNames] = useState<Record<string, string>>(() =>
    readTopNamesForContext(
      buildContextLabel(
        localStorage.getItem('className') || '৬ষ্ঠ',
        localStorage.getItem('examType') ?? 'বার্ষিক পরীক্ষা',
        localStorage.getItem('examYear') ?? getDefaultExamYear()
      )
    )
  );

  // Configuration States
  const [minMarks, setMinMarks] = useState<number>(() =>
    Number(localStorage.getItem('minMarks') || 0)
  );
  const [maxFailedSubjects, setMaxFailedSubjects] = useState<number | null>(() =>
    parseMaxFailedSubjects(localStorage.getItem('maxFailedSubjects'))
  );
  const [specConsSortMode, setSpecConsSortMode] = useState<'marks' | 'failed_then_marks'>(
    () =>
      (localStorage.getItem('specConsSortMode') as 'marks' | 'failed_then_marks') ||
      'marks'
  );
  const [examType, setExamType] = useState(
    () => localStorage.getItem('examType') ?? 'বার্ষিক পরীক্ষা'
  );
  const [examYear, setExamYear] = useState(
    () => localStorage.getItem('examYear') ?? getDefaultExamYear()
  );
  const [draftExamType, setDraftExamType] = useState(examType);
  const [draftExamYear, setDraftExamYear] = useState(examYear);
  const [pendingContextChange, setPendingContextChange] =
    useState<PendingContextChange | null>(null);
  const [className, setClassName] = useState(() => {
    const saved = localStorage.getItem('className');
    return saved || '৬ষ্ঠ';
  });
  const [sectionName, setSectionName] = useState(() =>
    sanitizeSharedSectionName(localStorage.getItem('sectionName'))
  );
  const [class10Section, setClass10Section] = useState<'A' | 'B'>(() => {
    const saved = localStorage.getItem('class10Section');
    return saved === 'B' ? 'B' : 'A';
  });

  const [teacher1, setTeacher1] = useState(() => localStorage.getItem('teacher1') || '');
  const [teacher2, setTeacher2] = useState(() => localStorage.getItem('teacher2') || '');
  const [localEntryLastRoll, setLocalEntryLastRoll] = useState<number | undefined>(
    () => parseLastRoll(localStorage.getItem('entryLastRoll')) ?? undefined
  );
  const [remoteLastRollA, setRemoteLastRollA] = useState<number | undefined>(() =>
    parseLastRoll(sync.workspace?.settings?.lastRollA) ?? undefined
  );
  const [remoteLastRollB, setRemoteLastRollB] = useState<number | undefined>(() =>
    parseLastRoll(sync.workspace?.settings?.lastRollB) ?? undefined
  );

  // Confirmation Modal & Export States
  const [pendingAction, setPendingAction] = useState<ActionPromptType | null>(null);
  const [isProcessingExport, setIsProcessingExport] = useState(false);
  const [isPrebuildingPdf, setIsPrebuildingPdf] = useState(false);
  const [prebuildPdfError, setPrebuildPdfError] = useState<string | null>(null);
  const [restoreTick, setRestoreTick] = useState(0);
  const [toastNotice, setToastNotice] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  const preparedPdfBlobRef = useRef<Blob | null>(null);
  const preparedPdfErrorRef = useRef<Error | null>(null);
  const pdfPromiseRef = useRef<Promise<Blob | null> | null>(null);

  const isApplyingRemoteSettingsRef = useRef(false);
  const compileRequestIdRef = useRef(0);
  const classNameRef = useRef(className);
  classNameRef.current = className;

  const focusedFieldsRef = useRef<{
    minMarks: boolean;
    examType: boolean;
    examYear: boolean;
    sectionName: boolean;
    teacher1: boolean;
    teacher2: boolean;
  }>({
    minMarks: false,
    examType: false,
    examYear: false,
    sectionName: false,
    teacher1: false,
    teacher2: false,
  });

  const handleFieldFocus = (
    field: 'minMarks' | 'examType' | 'examYear' | 'sectionName' | 'teacher1' | 'teacher2'
  ) => {
    focusedFieldsRef.current[field] = true;
    setSettingsFieldFocus(field, true);
  };

  const handleFieldBlur = (
    field: 'minMarks' | 'examType' | 'examYear' | 'sectionName' | 'teacher1' | 'teacher2'
  ) => {
    focusedFieldsRef.current[field] = false;
    setSettingsFieldFocus(field, false);
  };

  useEffect(() => {
    return () => {
      setSettingsFieldFocus('minMarks', false);
      setSettingsFieldFocus('examType', false);
      setSettingsFieldFocus('examYear', false);
      setSettingsFieldFocus('sectionName', false);
      setSettingsFieldFocus('teacher1', false);
      setSettingsFieldFocus('teacher2', false);
    };
  }, []);

  const topN = 3;

  const showToast = (type: 'success' | 'info' | 'error', message: string) => {
    setToastNotice({ type, message });
  };

  useEffect(() => {
    if (!toastNotice) return;
    const timer = setTimeout(() => setToastNotice(null), 4500);
    return () => clearTimeout(timer);
  }, [toastNotice]);

  const isClass10 = className === '১০ম';
  const isGpaClass = className === '৯ম' || className === '১০ম';
  const isPaired = Boolean(sync.workspace && sync.mySection);
  const partnerSection: 'A' | 'B' | null =
    isPaired && sync.mySection ? (sync.mySection === 'A' ? 'B' : 'A') : null;
  const lastRollA: number | undefined = isPaired
    ? (parseLastRoll(sync.workspace?.settings?.lastRollA ?? remoteLastRollA) ??
      (sync.mySection === 'A' ? localEntryLastRoll : undefined))
    : localEntryLastRoll;
  const lastRollB: number | undefined = isPaired
    ? (parseLastRoll(sync.workspace?.settings?.lastRollB ?? remoteLastRollB) ??
      (sync.mySection === 'B' ? localEntryLastRoll : undefined))
    : localEntryLastRoll;
  const effectiveSectionName = getPrintedSectionLabel(
    className,
    class10Section,
    sectionName
  );
  const classDisplayName = isClass10 ? '১০ম শ্রেণি' : (className ? `${className} শ্রেণি` : '');
  const currentContextLabel = buildContextLabel(className, examType, examYear);

  useEffect(() => {
    setTopStudentNames(readTopNamesForContext(currentContextLabel));
  }, [currentContextLabel, restoreTick]);

  // Listen for incoming workspace settings synced from partner phone or local context switches
  useEffect(() => {
    const handleRemoteSettings = (e: Event) => {
      const customEvent = e as CustomEvent<Partial<WorkspaceSettings>>;
      const remote = customEvent.detail;
      if (!remote) return;
      isApplyingRemoteSettingsRef.current = true;

      const nextClass =
        remote.className !== undefined ? remote.className || '৬ষ্ঠ' : classNameRef.current;
      const isClassChanged =
        remote.className !== undefined && nextClass !== classNameRef.current;

      if (remote.className !== undefined) {
        setClassName(nextClass);
      }

      if (!focusedFieldsRef.current.minMarks) {
        if (remote.minMarks !== undefined) {
          setMinMarks(Number(remote.minMarks ?? 0));
        } else if (isClassChanged) {
          setMinMarks(0);
        }
      }

      if (remote.maxFailedSubjects !== undefined) {
        setMaxFailedSubjects(parseMaxFailedSubjects(remote.maxFailedSubjects));
      } else if (isClassChanged) {
        setMaxFailedSubjects(null);
      }

      if (remote.specConsSortMode !== undefined) {
        setSpecConsSortMode(remote.specConsSortMode || 'marks');
      } else if (isClassChanged) {
        setSpecConsSortMode('marks');
      }

      if (remote.examType !== undefined) {
        setExamType(remote.examType);
        if (!focusedFieldsRef.current.examType) {
          setDraftExamType(remote.examType);
        }
      }

      if (remote.examYear !== undefined) {
        setExamYear(remote.examYear);
        if (!focusedFieldsRef.current.examYear) {
          setDraftExamYear(remote.examYear);
        }
      }

      if (!focusedFieldsRef.current.sectionName) {
        if (remote.sectionName !== undefined) {
          setSectionName(sanitizeSharedSectionName(remote.sectionName));
        } else if (isClassChanged) {
          setSectionName(DEFAULT_COMBINED_SECTION_NAME);
        }
      }

      if (!focusedFieldsRef.current.teacher1) {
        if (remote.teacher1 !== undefined) {
          setTeacher1(remote.teacher1 ?? '');
        } else if (isClassChanged) {
          setTeacher1('');
        }
      }

      if (!focusedFieldsRef.current.teacher2) {
        if (remote.teacher2 !== undefined) {
          setTeacher2(remote.teacher2 ?? '');
        } else if (isClassChanged) {
          setTeacher2('');
        }
      }

      if (remote.lastRollA !== undefined) {
        const parsedA = parseLastRoll(remote.lastRollA);
        if (parsedA !== null) setRemoteLastRollA(parsedA);
      }

      if (remote.lastRollB !== undefined) {
        const parsedB = parseLastRoll(remote.lastRollB);
        if (parsedB !== null) setRemoteLastRollB(parsedB);
      }

      setTimeout(() => {
        isApplyingRemoteSettingsRef.current = false;
      }, 50);
    };

    const handleBackupRestored = () => {
      isApplyingRemoteSettingsRef.current = true;
      const restored = readLocalSettingsForBackup();
      setMinMarks(restored.minMarks);
      setMaxFailedSubjects(restored.maxFailedSubjects);
      setSpecConsSortMode(restored.specConsSortMode);
      setExamType(restored.examType);
      setDraftExamType(restored.examType);
      setExamYear(restored.examYear);
      setDraftExamYear(restored.examYear);
      setClassName(restored.className);
      setSectionName(sanitizeSharedSectionName(restored.sectionName));
      setClass10Section(restored.class10Section);
      setTeacher1(restored.teacher1);
      setTeacher2(restored.teacher2);
      setLocalEntryLastRoll(
        parseLastRoll(localStorage.getItem('entryLastRoll')) ?? undefined
      );
      setTopStudentNames(
        readTopNamesForContext(
          buildContextLabel(restored.className, restored.examType, restored.examYear)
        )
      );
      setRestoreTick((prev) => prev + 1);
      setTimeout(() => {
        isApplyingRemoteSettingsRef.current = false;
      }, 50);
    };

    window.addEventListener('eduresult-settings-synced', handleRemoteSettings);
    window.addEventListener('eduresult-backup-restored', handleBackupRestored);
    return () => {
      window.removeEventListener('eduresult-settings-synced', handleRemoteSettings);
      window.removeEventListener('eduresult-backup-restored', handleBackupRestored);
    };
  }, []);

  // Persist local-only Class 10 section selection without triggering cloud sync
  useEffect(() => {
    localStorage.setItem('class10Section', class10Section);
  }, [class10Section]);

  // Save shared settings to localStorage and sync to paired workspace
  useEffect(() => {
    const safeSectionName = sanitizeSharedSectionName(sectionName);
    localStorage.setItem('minMarks', minMarks.toString());
    if (maxFailedSubjects === null) {
      localStorage.removeItem('maxFailedSubjects');
    } else {
      localStorage.setItem('maxFailedSubjects', String(maxFailedSubjects));
    }
    localStorage.setItem('specConsSortMode', specConsSortMode);
    localStorage.setItem('examType', examType);
    localStorage.setItem('examYear', examYear);
    localStorage.setItem('className', className);
    localStorage.setItem('sectionName', safeSectionName);
    localStorage.setItem('teacher1', teacher1);
    localStorage.setItem('teacher2', teacher2);

    if (isApplyingRemoteSettingsRef.current) return;

    const timer = setTimeout(() => {
      syncWorkspaceSettingsToCloud({
        minMarks,
        maxFailedSubjects,
        specConsSortMode,
        examType,
        examYear,
        className,
        sectionName: safeSectionName,
        teacher1,
        teacher2,
      });
    }, 500);

    return () => clearTimeout(timer);
  }, [
    minMarks,
    maxFailedSubjects,
    specConsSortMode,
    examType,
    examYear,
    className,
    sectionName,
    teacher1,
    teacher2,
  ]);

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

    const isClassChanged = nextClassName !== className;

    setClassName(nextClassName);
    setExamType(nextExamType);
    setExamYear(nextExamYear);
    setDraftExamType(nextExamType);
    setDraftExamYear(nextExamYear);

    if (isClassChanged) {
      setMinMarks(0);
      setMaxFailedSubjects(null);
      setSpecConsSortMode('marks');
      setSectionName(DEFAULT_COMBINED_SECTION_NAME);
      setTeacher1('');
      setTeacher2('');
    }

    window.dispatchEvent(
      new CustomEvent('eduresult-settings-synced', {
        detail: {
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
        },
      })
    );
  };

  const commitDraftExamType = () => {
    const clean = draftExamType.trim();
    if (clean === examType) return;
    requestContextChange(className, clean, examYear);
  };

  const commitDraftExamYear = () => {
    const clean = draftExamYear.trim();
    if (clean === examYear) return;
    requestContextChange(className, examType, clean);
  };

  const loadAndCompile = async () => {
    const requestId = ++compileRequestIdRef.current;
    setLoading(true);
    const targetSection = isClass10 ? class10Section : undefined;
    const compiled = await compileResults(
      minMarks,
      specConsSortMode,
      targetSection,
      isGpaClass,
      maxFailedSubjects
    );
    if (requestId !== compileRequestIdRef.current) return;
    const allStudents = await db.students.toArray();
    if (requestId !== compileRequestIdRef.current) return;
    const emptySecs = getEmptySections(allStudents, { targetSection });
    const incomplete = getPendingRolls(
      allStudents,
      { minMarks, maxFailedSubjects, isGpaClass },
      { targetSection, lastRollA, lastRollB }
    );
    if (requestId !== compileRequestIdRef.current) return;
    setResults(compiled);
    setPendingIncomplete(incomplete);
    setEmptySections(emptySecs);
    setLoading(false);
  };

  // Watch student marks, gpa, exempt, and excluded changes (e.g. live sync from partner section) to keep compiled results fresh
  const studentsSignature = useLiveQuery(async () => {
    const all = await db.students.toArray();
    return all
      .filter(
        (s) =>
          s.totalMarks !== undefined ||
          s.failedSubjects !== undefined ||
          s.gpa !== undefined ||
          s.exempt === true ||
          s.excluded === true
      )
      .map(
        (s) =>
          `${s.section}${s.roll}:${s.totalMarks ?? ''}:${s.failedSubjects ?? ''}:${s.gpa ?? ''}:${s.exempt ? 1 : 0}:${s.excluded ? 1 : 0}`
      )
      .join('|');
  }, []);

  useEffect(() => {
    loadAndCompile();
  }, [
    minMarks,
    maxFailedSubjects,
    specConsSortMode,
    studentsSignature,
    className,
    class10Section,
    isGpaClass,
    lastRollA,
    lastRollB,
    restoreTick,
  ]);

  const getTopStudentName = (student: Student): string => {
    const key = `${student.section}_${student.roll}`;
    return topStudentNames[key] ?? '';
  };

  const handleTopStudentNameChange = (student: Student, newName: string) => {
    const key = `${student.section}_${student.roll}`;

    setTopStudentNames((prev) => {
      const next = { ...prev, [key]: newName };
      writeTopNamesForContext(currentContextLabel, next);
      return next;
    });
  };

  /**
   * Opens the Bengali confirmation dialog and pre-generates the A4 PDF in the background
   * so that tapping "হ্যাঁ" executes download or native Web Share immediately.
   */
  const openActionPrompt = (action: ActionPromptType) => {
    setPendingAction(action);
    preparedPdfBlobRef.current = null;
    preparedPdfErrorRef.current = null;
    setPrebuildPdfError(null);
    pdfPromiseRef.current = null;

    if (action === 'download-pdf' || action === 'share-pdf') {
      const element = document.getElementById('printable-area');
      if (element) {
        setIsPrebuildingPdf(true);
        const promise = generateA4PdfBlob(element)
          .then((blob) => {
            preparedPdfBlobRef.current = blob;
            return blob;
          })
          .catch((err) => {
            const errorObj =
              err instanceof Error ? err : new Error('PDF তৈরি করতে সমস্যা হয়েছে।');
            preparedPdfErrorRef.current = errorObj;
            setPrebuildPdfError(errorObj.message);
            return null;
          })
          .finally(() => {
            setIsPrebuildingPdf(false);
          });
        pdfPromiseRef.current = promise;
      }
    }
  };

  const closeActionPrompt = () => {
    if (isProcessingExport) return;
    setPendingAction(null);
    preparedPdfBlobRef.current = null;
    preparedPdfErrorRef.current = null;
    setPrebuildPdfError(null);
    pdfPromiseRef.current = null;
  };

  const shareFileOrFallback = async (
    blob: Blob,
    fileName: string,
    mimeType: string,
    formatLabel: string
  ) => {
    const file = new File([blob], fileName, { type: mimeType });
    const yearSuffix = examYear ? ` - ${examYear} ইং` : '';
    const title = `${examType}${yearSuffix} - ${classDisplayName} ${effectiveSectionName} ফলাফল বিবরণী`;
    const text = `${examType}${examYear ? ` (${examYear} ইং)` : ''} - ${classDisplayName} ${effectiveSectionName}-এর ফলাফল বিবরণী (${formatLabel} ফাইল)।`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const canShareFiles =
          typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

        if (canShareFiles) {
          await navigator.share({
            files: [file],
            title,
            text,
          });
          showToast('success', `${formatLabel} ফাইলটি সফলভাবে শেয়ার করা হয়েছে।`);
          return;
        }

        // Fallback to sharing title + text if browser doesn't support file attachments
        await navigator.share({
          title,
          text,
          url: window.location.href,
        });
        triggerBlobDownload(blob, fileName);
        showToast(
          'info',
          `শেয়ার সম্পন্ন হয়েছে এবং সহজে পাঠানোর জন্য ${formatLabel} ফাইলটি ডাউনলোড করা হয়েছে।`
        );
        return;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          // User cancelled the native share sheet
          return;
        }
      }
    }

    // Fallback when Web Share API is unavailable (e.g., unsupported desktop browser)
    triggerBlobDownload(blob, fileName);
    showToast(
      'info',
      `আপনার ব্রাউজারে সরাসরি ফাইল শেয়ার সাপোর্ট না থাকায় ${formatLabel} ফাইলটি ডাউনলোড করা হয়েছে।`
    );
  };

  const handleConfirmAction = async () => {
    if (!pendingAction) return;
    const element = document.getElementById('printable-area');
    if (!element) {
      setPendingAction(null);
      return;
    }

    const baseName = getExportFileBaseName({
      examType,
      className,
      sectionName: effectiveSectionName,
      examYear,
    });

    setIsProcessingExport(true);
    try {
      const resolvePdfBlob = async (): Promise<Blob> => {
        if (preparedPdfErrorRef.current) {
          throw preparedPdfErrorRef.current;
        }
        if (preparedPdfBlobRef.current) {
          return preparedPdfBlobRef.current;
        }
        if (pdfPromiseRef.current) {
          const awaited = await pdfPromiseRef.current;
          if (awaited) return awaited;
          throw preparedPdfErrorRef.current || new Error('PDF তৈরি করতে সমস্যা হয়েছে।');
        }
        return await generateA4PdfBlob(element);
      };

      const buildDocExportPayload = (): DocExportData => {
        const formatRollListLine = (list: Student[]) =>
          `${list.map((s) => formatStudentRoll(s.roll, s.section, isClass10)).join(', ')} = ${toBengaliNum(list.length)} জন।`;

        const categoryBlocks: DocExportData['categoryBlocks'] = [];
        if (cons1st.length > 0) {
          categoryBlocks.push({ title: `${CAT_1ST_CONS}:`, text: formatRollListLine(cons1st) });
        }
        if (cons2nd.length > 0) {
          categoryBlocks.push({ title: `${CAT_2ND_CONS}:`, text: formatRollListLine(cons2nd) });
        }
        if (specCons.length > 0) {
          categoryBlocks.push({ title: `${CAT_SPEC_CONS}:`, text: formatRollListLine(specCons) });
        }
        if (notPassed.length > 0) {
          categoryBlocks.push({ title: `${CAT_NOT_PASSED}:`, text: formatRollListLine(notPassed) });
        }

        return {
          headerLines: [
            `${examType}${examYear ? ` - ${examYear} ইং` : ''}`,
            'ফলাফল বিবরণী',
            isClass10
              ? `১০ম শ্রেণি ${effectiveSectionName}`
              : `${className ? `${className} শ্রেণি ` : ''}${effectiveSectionName}`,
          ],
          isClass10,
          isGpaClass,
          hasMeritSection: meritList.length > 0,
          topMeritRows: topMerit.map((s) => ({
            newRollDisplay: toBengaliNum(s.newRoll),
            oldRollDisplay: formatStudentRoll(s.roll, s.section, isClass10),
            name: getTopStudentName(s).trim(),
            ...(isGpaClass ? { gpaDisplay: formatGpaDisplay(s.gpa, s.failedSubjects) } : {}),
            marksDisplay: toBengaliNum(s.totalMarks),
          })),
          restMeritText: restMerit.length > 0 ? formatRollListLine(restMerit) : null,
          categoryBlocks,
          teacher1: teacher1.trim(),
          teacher2: teacher2.trim(),
        };
      };

      if (pendingAction === 'download-pdf') {
        const pdfBlob = await resolvePdfBlob();
        triggerBlobDownload(pdfBlob, `${baseName}.pdf`);
        setPendingAction(null);
        showToast('success', 'A4 সাইজের PDF ফাইল সফলভাবে ডাউনলোড হয়েছে!');
      } else if (pendingAction === 'share-pdf') {
        const pdfBlob = await resolvePdfBlob();
        setPendingAction(null);
        await shareFileOrFallback(pdfBlob, `${baseName}.pdf`, 'application/pdf', 'PDF');
      } else if (pendingAction === 'download-doc') {
        const docBlob = generateDocBlob(element, buildDocExportPayload());
        triggerBlobDownload(docBlob, `${baseName}.doc`);
        setPendingAction(null);
        showToast('success', 'Word (DOC) ফাইল সফলভাবে ডাউনলোড হয়েছে!');
      } else if (pendingAction === 'share-doc') {
        const docBlob = generateDocBlob(element, buildDocExportPayload());
        setPendingAction(null);
        await shareFileOrFallback(
          docBlob,
          `${baseName}.doc`,
          'application/msword',
          'Word (DOC)'
        );
      } else if (pendingAction === 'print-pdf') {
        setPendingAction(null);
        setTimeout(() => {
          window.print();
        }, 80);
      } else if (pendingAction === 'download-csv') {
        const topMeritKeys = new Set(topMerit.map((s) => `${s.section}_${s.roll}`));
        const csvRows: CsvExportRow[] = results.map((s) => ({
          newRoll: s.newRoll,
          sectionLabel: getBengaliSection(s.section),
          roll: s.roll,
          category: s.category,
          totalMarks: s.totalMarks,
          failedSubjects: s.failedSubjects,
          gpa:
            isGpaClass &&
            s.failedSubjects === 0 &&
            s.exempt !== true &&
            s.gpa !== undefined &&
            s.gpa !== null
              ? s.gpa.toFixed(2)
              : '',
          exempt: s.exempt === true,
          name: topMeritKeys.has(`${s.section}_${s.roll}`)
            ? getTopStudentName(s).trim()
            : '',
        }));
        const csvBlob = generateCsvBlob(csvRows);
        triggerBlobDownload(csvBlob, `${baseName}.csv`);
        setPendingAction(null);
        showToast('success', 'CSV ফাইল সফলভাবে ডাউনলোড হয়েছে!');
      }
    } catch (error) {
      console.error('Export/Share failed:', error);
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'ফাইল তৈরি করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।';
      showToast('error', message);
    } finally {
      setIsProcessingExport(false);
    }
  };

  if (loading && results.length === 0) {
    return <div className="text-center py-20 text-sm font-semibold text-gray-600 dark:text-gray-300">ফলাফল প্রস্তুত হচ্ছে...</div>;
  }

  // Categorize for rendering
  const meritList = results.filter((s) => s.category === CAT_MERIT);
  const topMerit = meritList.slice(0, topN);
  const restMerit = meritList.slice(topN);

  const missingTopNamesCount = topMerit.filter(
    (s) => getTopStudentName(s).trim() === ''
  ).length;
  const hasMissingTopNames = missingTopNamesCount > 0;

  const cons1st = results.filter((s) => s.category === CAT_1ST_CONS);
  const cons2nd = results.filter((s) => s.category === CAT_2ND_CONS);
  const specCons = results.filter((s) => s.category === CAT_SPEC_CONS);
  const notPassed = results.filter((s) => s.category === CAT_NOT_PASSED);

  const exemptStudents = results
    .filter((s) => s.exempt === true)
    .sort((a, b) => {
      if (a.section !== b.section) return a.section.localeCompare(b.section);
      return a.roll - b.roll;
    });

  // Prompt metadata in Bengali
  const getPromptConfig = (action: ActionPromptType) => {
    const docTitle = `${examType}${examYear ? ` (${examYear} ইং)` : ''} - ${classDisplayName} ${effectiveSectionName}`;
    switch (action) {
      case 'download-pdf':
        return {
          title: 'পিডিএফ (PDF) ডাউনলোড নিশ্চিতকরণ',
          description: `আপনি কি "${docTitle}"-এর ফলাফল বিবরণী A4 সাইজের PDF ফাইল হিসেবে ডাউনলোড করতে চান?`,
          confirmLabel: 'হ্যাঁ, PDF ডাউনলোড করুন',
          badge: 'A4 PDF নথি',
          accent: 'blue' as const,
          isShare: false,
        };
      case 'share-pdf':
        return {
          title: 'পিডিএফ (PDF) শেয়ার নিশ্চিতকরণ',
          description: `আপনি কি "${docTitle}"-এর ফলাফল বিবরণী A4 সাইজের PDF ফাইল হিসেবে শেয়ার করতে চান?`,
          confirmLabel: 'হ্যাঁ, PDF শেয়ার করুন',
          badge: 'A4 PDF শেয়ার',
          accent: 'indigo' as const,
          isShare: true,
        };
      case 'download-doc':
        return {
          title: 'ওয়ার্ড (DOC) ডাউনলোড নিশ্চিতকরণ',
          description: `আপনি কি "${docTitle}"-এর ফলাফল বিবরণী Word (DOC) ফাইল হিসেবে ডাউনলোড করতে চান?`,
          confirmLabel: 'হ্যাঁ, DOC ডাউনলোড করুন',
          badge: 'Word (.doc) নথি',
          accent: 'emerald' as const,
          isShare: false,
        };
      case 'share-doc':
        return {
          title: 'ওয়ার্ড (DOC) শেয়ার নিশ্চিতকরণ',
          description: `আপনি কি "${docTitle}"-এর ফলাফল বিবরণী Word (DOC) ফাইল হিসেবে শেয়ার করতে চান?`,
          confirmLabel: 'হ্যাঁ, DOC শেয়ার করুন',
          badge: 'Word (.doc) শেয়ার',
          accent: 'emerald' as const,
          isShare: true,
        };
      case 'print-pdf':
        return {
          title: 'প্রিন্ট / PDF সংরক্ষণ নিশ্চিতকরণ',
          description: `আপনি কি "${docTitle}"-এর ফলাফল বিবরণী ব্রাউজার প্রিন্ট ডায়ালগের মাধ্যমে প্রিন্ট বা PDF হিসেবে সংরক্ষণ করতে চান?`,
          confirmLabel: 'হ্যাঁ, প্রিন্ট / PDF করুন',
          badge: 'প্রিন্ট / PDF সংরক্ষণ',
          accent: 'blue' as const,
          isShare: false,
        };
      case 'download-csv':
        return {
          title: 'CSV এক্সপোর্ট নিশ্চিতকরণ',
          description: `আপনি কি "${docTitle}"-এর ফলাফল তালিকা Excel-উপযোগী CSV ফাইল হিসেবে ডাউনলোড করতে চান?`,
          confirmLabel: 'হ্যাঁ, CSV ডাউনলোড করুন',
          badge: 'Excel CSV (UTF-8)',
          accent: 'emerald' as const,
          isShare: false,
        };
    }
  };

  const hasPendingRolls = pendingIncomplete.length > 0;
  const pendingWarningText = formatPendingRollsWarning(pendingIncomplete, { isGpaClass });
  const hasPartnerPending =
    partnerSection !== null &&
    pendingIncomplete.some((s) => (s.section || 'A').toUpperCase() === partnerSection);
  const hasExportWarning = hasPendingRolls || hasMissingTopNames;

  const activePrompt = pendingAction ? getPromptConfig(pendingAction) : null;

  return (
    <div className="max-w-6xl mx-auto">
      {/* Compact Settings & Export Panel */}
      <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-4 rounded-xl shadow-xs border-2 border-slate-300 dark:border-slate-700 mb-4 print:hidden">
        <div className="flex flex-wrap justify-between items-center pb-3 mb-3 border-b-2 border-slate-200 dark:border-slate-700 gap-2.5">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950 border border-blue-300 dark:border-blue-800 flex items-center justify-center text-blue-700 dark:text-blue-300">
              <Settings2 size={16} />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-black text-slate-950 dark:text-white leading-tight">
                ফলাফল ও এক্সপোর্ট সেটিংস
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end">
            <DataSafetyButtons onNotice={showToast} />

            <button
              type="button"
              onClick={loadAndCompile}
              className="flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-bold bg-slate-100 text-slate-800 hover:bg-slate-200 border-2 border-slate-300 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
            >
              <RefreshCw size={13} />
              <span>পুনরায় গণনা</span>
            </button>

            {/* Print / Save as PDF Button */}
            <button
              type="button"
              onClick={() => openActionPrompt('print-pdf')}
              className="flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-black bg-slate-800 text-white hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 border-2 border-slate-900 dark:border-slate-500 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
              title="প্রিন্ট করুন বা PDF হিসেবে সংরক্ষণ করুন"
            >
              <Printer size={13} />
              <span>প্রিন্ট / PDF সংরক্ষণ</span>
            </button>

            {/* CSV Export Button */}
            <button
              type="button"
              onClick={() => openActionPrompt('download-csv')}
              className="flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-black bg-teal-700 text-white hover:bg-teal-800 border-2 border-teal-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
              title="Excel-এর জন্য UTF-8 CSV এক্সপোর্ট করুন"
            >
              <FileSpreadsheet size={13} />
              <span>CSV এক্সপোর্ট</span>
            </button>

            {/* DOC Download & Share Group */}
            <div className="inline-flex items-center rounded-lg shadow-2xs border-2 border-emerald-700 overflow-hidden shrink-0">
              <button
                type="button"
                onClick={() => openActionPrompt('download-doc')}
                className="flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-black bg-emerald-700 text-white hover:bg-emerald-800 transition-colors cursor-pointer whitespace-nowrap"
                title="Word (.doc) ফাইল ডাউনলোড করুন"
              >
                <FileDown size={13} />
                <span>DOC ডাউনলোড</span>
              </button>
              <button
                type="button"
                onClick={() => openActionPrompt('share-doc')}
                className="flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-black bg-emerald-800 text-white hover:bg-emerald-900 border-l border-emerald-600 transition-colors cursor-pointer whitespace-nowrap"
                title="Word (.doc) ফাইল শেয়ার করুন"
              >
                <Share2 size={13} />
                <span>DOC শেয়ার</span>
              </button>
            </div>

            {/* Genuine A4 PDF Download & Share Group */}
            <div className="inline-flex items-center rounded-lg shadow-2xs border-2 border-blue-700 overflow-hidden shrink-0">
              <button
                type="button"
                onClick={() => openActionPrompt('download-pdf')}
                className="flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-black bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
                title="A4 সাইজের PDF তৈরি ও ডাউনলোড করুন"
              >
                <FileText size={13} />
                <span>PDF ডাউনলোড</span>
              </button>
              <button
                type="button"
                onClick={() => openActionPrompt('share-pdf')}
                className="flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-black bg-indigo-700 text-white hover:bg-indigo-800 border-l border-blue-500 transition-colors cursor-pointer whitespace-nowrap"
                title="A4 সাইজের PDF তৈরি ও শেয়ার করুন"
              >
                <Share2 size={13} />
                <span>PDF শেয়ার</span>
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-12 gap-3">
          {/* Min Marks Field */}
          <div className="flex flex-col gap-1.5 col-span-1 sm:col-span-1 lg:col-span-3">
            <label
              htmlFor="results-min-marks"
              className="text-xs font-black tracking-tight text-slate-800 dark:text-slate-200 flex items-center gap-1.5 select-none"
            >
              <Hash size={12} className="text-slate-600 dark:text-slate-400 shrink-0" />
              <span className="truncate">সর্বনিম্ন নম্বর</span>
            </label>
            <input
              id="results-min-marks"
              type="number"
              min={0}
              max={1150}
              step={1}
              value={minMarks}
              onChange={(e) => {
                if (e.target.validity?.badInput) return;
                const raw = e.target.value.trim();
                if (raw === '') {
                  setMinMarks(0);
                  return;
                }
                if (!/^\d+$/.test(raw)) return;
                const num = Number(raw);
                if (Number.isSafeInteger(num) && num >= 0 && num <= 1150) {
                  setMinMarks(num);
                }
              }}
              onFocus={() => handleFieldFocus('minMarks')}
              onBlur={() => handleFieldBlur('minMarks')}
              className="w-full min-h-[40px] h-10 px-3 rounded-lg bg-white dark:bg-slate-900 border-2 border-slate-300 hover:border-slate-400 dark:border-slate-600 text-xs sm:text-sm font-black text-slate-950 dark:text-slate-50 tabular-nums focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 transition-all shadow-2xs"
            />
          </div>

          {/* Max Failed Subjects Allowed ("সর্বোচ্চ ফেইল বিষয়") */}
          <PremiumSelect
            label="সর্বোচ্চ ফেইল বিষয়"
            icon={<ShieldAlert size={12} />}
            value={maxFailedSubjects === null ? 'na' : String(maxFailedSubjects)}
            options={MAX_FAILED_OPTIONS}
            onChange={(val) => setMaxFailedSubjects(parseMaxFailedSubjects(val))}
            className="col-span-1 sm:col-span-1 lg:col-span-3"
          />

          {/* Special Consideration Ranking Logic Dropdown */}
          <PremiumSelect
            label="বিশেষ বিবেচনা ক্রম"
            icon={<ArrowDownWideNarrow size={12} />}
            value={specConsSortMode}
            options={SPEC_CONS_OPTIONS}
            onChange={(val) =>
              setSpecConsSortMode(val === 'failed_then_marks' ? 'failed_then_marks' : 'marks')
            }
            className="col-span-2 sm:col-span-2 lg:col-span-6"
          />

          {/* Exam Type Field */}
          <div className="flex flex-col gap-1.5 col-span-1 sm:col-span-2 lg:col-span-4">
            <label
              htmlFor="results-exam-type"
              className="text-xs font-black tracking-tight text-slate-800 dark:text-slate-200 flex items-center gap-1.5 select-none"
            >
              <BookOpen size={12} className="text-slate-600 dark:text-slate-400 shrink-0" />
              <span className="truncate">পরীক্ষার ধরন</span>
            </label>
            <input
              id="results-exam-type"
              type="text"
              value={draftExamType}
              placeholder="বার্ষিক পরীক্ষা"
              onChange={(e) => setDraftExamType(e.target.value)}
              onFocus={() => handleFieldFocus('examType')}
              onBlur={() => {
                handleFieldBlur('examType');
                commitDraftExamType();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                }
              }}
              className="w-full min-h-[40px] h-10 px-3 rounded-lg bg-white dark:bg-slate-900 border-2 border-slate-300 hover:border-slate-400 dark:border-slate-600 text-xs sm:text-sm font-black text-slate-950 dark:text-slate-50 placeholder:text-slate-600 dark:placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 transition-all shadow-2xs"
            />
          </div>

          {/* Exam Year Field */}
          <div className="flex flex-col gap-1.5 col-span-1 sm:col-span-2 lg:col-span-2">
            <label
              htmlFor="results-exam-year"
              className="text-xs font-black tracking-tight text-slate-800 dark:text-slate-200 flex items-center gap-1 select-none"
            >
              <Calendar size={12} className="text-slate-600 dark:text-slate-400 shrink-0" />
              <span className="truncate">পরীক্ষার সাল</span>
            </label>
            <input
              id="results-exam-year"
              type="text"
              value={draftExamYear}
              placeholder={getDefaultExamYear()}
              onChange={(e) => setDraftExamYear(e.target.value)}
              onFocus={() => handleFieldFocus('examYear')}
              onBlur={() => {
                handleFieldBlur('examYear');
                commitDraftExamYear();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                }
              }}
              className="w-full min-h-[40px] h-10 px-2.5 rounded-lg bg-white dark:bg-slate-900 border-2 border-slate-300 hover:border-slate-400 dark:border-slate-600 text-xs sm:text-sm font-black text-slate-950 dark:text-slate-50 placeholder:text-slate-600 dark:placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 transition-all shadow-2xs"
            />
          </div>

          {/* Class Name Dropdown */}
          <PremiumSelect
            label="শ্রেণি"
            icon={<GraduationCap size={12} />}
            value={className}
            options={CLASS_NAME_OPTIONS}
            onChange={(nextClass) => requestContextChange(nextClass, examType, examYear)}
            className="col-span-1 sm:col-span-2 lg:col-span-3"
          />

          {/* Section Field */}
          {isClass10 ? (
            <PremiumSelect
              label="শাখা"
              icon={<Layers size={12} />}
              value={class10Section}
              options={CLASS_10_SECTION_OPTIONS}
              onChange={(val) => setClass10Section(val as 'A' | 'B')}
              className="col-span-1 sm:col-span-2 lg:col-span-3"
            />
          ) : (
            <div className="flex flex-col gap-1.5 col-span-1 sm:col-span-2 lg:col-span-3">
              <label
                htmlFor="results-section-name"
                className="text-xs font-black tracking-tight text-slate-800 dark:text-slate-200 flex items-center gap-1.5 select-none"
              >
                <Layers size={12} className="text-slate-600 dark:text-slate-400 shrink-0" />
                <span className="truncate">শাখা</span>
              </label>
              <input
                id="results-section-name"
                type="text"
                value={sectionName}
                placeholder="(ক+খ)"
                onChange={(e) => setSectionName(e.target.value)}
                onFocus={() => handleFieldFocus('sectionName')}
                onBlur={() => handleFieldBlur('sectionName')}
                className="w-full min-h-[40px] h-10 px-3 rounded-lg bg-white dark:bg-slate-900 border-2 border-slate-300 hover:border-slate-400 dark:border-slate-600 text-xs sm:text-sm font-black text-slate-950 dark:text-slate-50 placeholder:text-slate-600 dark:placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 transition-all shadow-2xs"
              />
            </div>
          )}
        </div>

        {/* Tie-Breaker Rule & Per-Section শেষ রোল Note (On-screen only) */}
        <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-700 space-y-1.5 text-xs font-bold text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-1.5">
            <Info size={13} className="text-blue-600 dark:text-blue-400 shrink-0" />
            <span>{TIE_BREAKER_RULE}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-slate-700 dark:text-slate-200">
            <Hash size={13} className="text-slate-600 dark:text-slate-300 shrink-0" />
            <span>
              শেষ রোল — ক শাখা:{' '}
              <strong className="font-black">
                {lastRollA !== undefined ? toBengaliNum(lastRollA) : 'স্বয়ংক্রিয়'}
              </strong>
              , খ শাখা:{' '}
              <strong className="font-black">
                {lastRollB !== undefined ? toBengaliNum(lastRollB) : 'স্বয়ংক্রিয়'}
              </strong>
              {isClass10 && (
                <span className="ml-1.5 text-slate-600 dark:text-slate-300">
                  (এখন শুধুমাত্র {getBengaliSection(class10Section)} শাখা যাচাই হচ্ছে)
                </span>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* On-Screen Exempt Rolls, Empty Section Notices & Incomplete Rolls Notes (NOT Printed / Outside #printable-area) */}
      {(exemptStudents.length > 0 || pendingIncomplete.length > 0 || emptySections.length > 0) && (
        <div className="space-y-2 mb-4 print:hidden">
          {exemptStudents.length > 0 && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-teal-50 dark:bg-teal-950/50 border-2 border-teal-400 dark:border-teal-700 text-xs sm:text-sm font-bold text-teal-950 dark:text-teal-100">
              <ShieldCheck size={16} className="text-teal-700 dark:text-teal-300 shrink-0 mt-0.5" />
              <span>
                বিশেষভাবে ছাড়প্রাপ্ত:{' '}
                <span className="font-black">
                  {exemptStudents
                    .map((s) => `${getBengaliSection(s.section)}-${toBengaliNum(s.roll)}`)
                    .join(', ')}
                </span>
              </span>
            </div>
          )}

          {emptySections.length > 0 && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border-2 border-slate-300 dark:border-slate-600 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
              <Info size={16} className="text-slate-600 dark:text-slate-300 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                {emptySections.map((sec) => (
                  <p key={sec}>{getBengaliSection(sec)} শাখায় এখনো কোনো এন্ট্রি নেই</p>
                ))}
              </div>
            </div>
          )}

          {pendingIncomplete.length > 0 && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border-2 border-amber-400 dark:border-amber-700 text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-100">
              <AlertCircle size={16} className="text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 max-h-32 overflow-y-auto pr-1 leading-relaxed">
                <p className="font-black">{pendingWarningText}</p>
                {hasPartnerPending && partnerSection && (
                  <p className="text-xs font-bold text-amber-800 dark:text-amber-200 mt-0.5">
                    ({getBengaliSection(partnerSection)} শাখা সহকর্মীর — শুধুমাত্র দেখুন)
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* --- A4 SHEET PREVIEW --- */}
      <div
        id="printable-area"
        style={{ fontFamily: PRINT_FONT_FAMILY }}
        className="bg-white text-black p-4 sm:p-8 rounded-xl shadow-md border border-gray-200 print:border-none print:shadow-none print:p-0 max-w-4xl mx-auto relative"
      >
        {/* Document Header */}
        <div className="mb-10">
          <div className="text-right" style={{ marginBottom: '-24px' }}>
            <span className="font-medium mr-1">তারিখ :</span>
            <div className="w-8 h-6 border border-black rounded-sm inline-block date-box"></div>
            <div className="w-8 h-6 border border-black rounded-sm inline-block date-box"></div>
            <div className="w-12 h-6 border border-black rounded-sm inline-block date-box-lg"></div>
          </div>
          <div className="text-center font-bold text-[1.1rem] leading-snug pt-1">
            <p>
              {examType}
              {examYear ? ` - ${examYear} ইং` : ''}
            </p>
            <p>ফলাফল বিবরণী</p>
            <p>
              {isClass10
                ? `১০ম শ্রেণি ${effectiveSectionName}`
                : `${className ? `${className} শ্রেণি ` : ''}${effectiveSectionName}`}
            </p>
          </div>
        </div>

        {/* Merit Section */}
        {meritList.length > 0 && (
          <div className="mb-6">
            <p className="font-bold text-[1.05rem] mb-3 underline underline-offset-4">
              মেধাতালিকা:
            </p>

            {topMerit.length > 0 && (
              <div className="overflow-x-auto print:overflow-visible mb-5">
                <table className="w-full text-center border-collapse border border-black">
                  <thead>
                    <tr className="bg-transparent">
                      <th className="border border-black py-2 px-1.5 sm:px-2 w-16 sm:w-24 whitespace-nowrap font-semibold text-[0.9rem] sm:text-[0.95rem]">
                        বর্তমান রোল
                      </th>
                      <th className="border border-black py-2 px-1.5 sm:px-2 w-24 sm:w-32 whitespace-nowrap font-semibold text-[0.9rem] sm:text-[0.95rem]">
                        {isClass10 ? 'পূর্ব রোল' : 'পূর্ব রোল ও শাখা'}
                      </th>
                      <th className="border border-black py-2 px-3 min-w-[12rem] sm:min-w-[18rem] font-semibold text-[0.9rem] sm:text-[0.95rem]">
                        নাম
                      </th>
                      {isGpaClass && (
                        <th className="border border-black py-2 px-1.5 sm:px-2 w-24 sm:w-28 whitespace-nowrap font-semibold text-[0.9rem] sm:text-[0.95rem]">
                          জিপিএ (গ্রেড)
                        </th>
                      )}
                      <th className="border border-black py-2 px-1.5 sm:px-2 w-18 sm:w-24 whitespace-nowrap font-semibold text-[0.9rem] sm:text-[0.95rem]">
                        প্রাপ্ত নম্বর
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {topMerit.map((s) => {
                      const studentName = getTopStudentName(s);
                      const isMissingName = studentName.trim() === '';
                      return (
                        <tr key={s.id ?? `${s.section}_${s.roll}`}>
                          <td className="border border-black py-1.5 px-1.5 font-medium whitespace-nowrap">
                            {toBengaliNum(s.newRoll)}
                          </td>
                          <td className="border border-black py-1.5 px-1.5 whitespace-nowrap">
                            {formatStudentRoll(s.roll, s.section, isClass10)}
                          </td>
                          <td className="border border-black py-1.5 px-2 min-w-[12rem] sm:min-w-[18rem]">
                            <div className="inline-grid items-center justify-items-center min-w-full">
                              <span
                                data-input-sizer="true"
                                aria-hidden="true"
                                className="invisible whitespace-pre col-start-1 row-start-1 px-3 pointer-events-none select-none"
                              >
                                {studentName || 'শিক্ষার্থীর পূর্ণ নাম'}
                              </span>
                              <input
                                type="text"
                                data-table-student-input="true"
                                aria-label={`রোল ${toBengaliNum(s.roll)} শিক্ষার্থীর নাম`}
                                value={studentName}
                                size={Math.max(16, studentName.length + 2)}
                                onChange={(e) => handleTopStudentNameChange(s, e.target.value)}
                                className={`w-full min-w-full col-start-1 row-start-1 text-center outline-none text-black px-1 print:outline-none print:ring-0 print:border-none print:bg-transparent ${
                                  isMissingName
                                    ? 'border border-red-500 outline-2 outline-red-500 ring-2 ring-red-500/35 bg-red-50/60 rounded-sm'
                                    : 'border-b border-dotted border-gray-400 focus:border-black bg-transparent'
                                }`}
                              />
                            </div>
                          </td>
                          {isGpaClass && (
                            <td className="border border-black py-1.5 px-1.5 whitespace-nowrap font-medium text-[0.9rem]">
                              {formatGpaDisplay(s.gpa, s.failedSubjects)}
                            </td>
                          )}
                          <td className="border border-black py-1.5 px-1.5 whitespace-nowrap">
                            {toBengaliNum(s.totalMarks)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {restMerit.length > 0 && (
              <p className="leading-[1.8] text-justify text-[0.95rem]">
                {restMerit.map((s) => formatStudentRoll(s.roll, s.section, isClass10)).join(', ')} ={' '}
                {toBengaliNum(restMerit.length)} জন।
              </p>
            )}
          </div>
        )}

        {/* Other Categories */}
        <CommaList title={`${CAT_1ST_CONS}:`} students={cons1st} isClass10={isClass10} />
        <CommaList title={`${CAT_2ND_CONS}:`} students={cons2nd} isClass10={isClass10} />
        <CommaList title={`${CAT_SPEC_CONS}:`} students={specCons} isClass10={isClass10} />
        {notPassed.length > 0 && (
          <CommaList title={`${CAT_NOT_PASSED}:`} students={notPassed} isClass10={isClass10} />
        )}

        {/* Signatures */}
        <div className="mt-14">
          <p className="font-bold underline underline-offset-4 mb-5">শ্রেণি শিক্ষক:</p>
          <div className="flex flex-col gap-6 pl-4">
            <div className="flex items-end gap-2">
              <label htmlFor="results-teacher-1" className="font-medium">
                ১। জনাব
              </label>
              <input
                id="results-teacher-1"
                type="text"
                value={teacher1}
                onChange={(e) => setTeacher1(e.target.value)}
                onFocus={() => handleFieldFocus('teacher1')}
                onBlur={() => handleFieldBlur('teacher1')}
                className="border-b border-dotted border-gray-400 focus:border-black print:border-black print:border-dotted outline-none w-64 bg-transparent text-black"
              />
            </div>
            <div className="flex items-end gap-2">
              <label htmlFor="results-teacher-2" className="font-medium">
                ২। জনাব
              </label>
              <input
                id="results-teacher-2"
                type="text"
                value={teacher2}
                onChange={(e) => setTeacher2(e.target.value)}
                onFocus={() => handleFieldFocus('teacher2')}
                onBlur={() => handleFieldBlur('teacher2')}
                className="border-b border-dotted border-gray-400 focus:border-black print:border-black print:border-dotted outline-none w-64 bg-transparent text-black"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bengali Confirmation Prompt Modal */}
      {pendingAction && activePrompt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="export-confirm-title"
        >
          <div className="bg-white dark:bg-slate-800 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200/90 dark:border-slate-700">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    activePrompt.accent === 'emerald'
                      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-800/60'
                      : activePrompt.accent === 'indigo'
                      ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400 border border-indigo-200/70 dark:border-indigo-800/60'
                      : 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400 border border-blue-200/70 dark:border-blue-800/60'
                  }`}
                >
                  {activePrompt.isShare ? <Share2 size={20} /> : <FileDown size={20} />}
                </div>
                <div>
                  <span className="inline-block text-xs font-bold tracking-wide px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 mb-0.5">
                    {activePrompt.badge}
                  </span>
                  <h4
                    id="export-confirm-title"
                    className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug"
                  >
                    {activePrompt.title}
                  </h4>
                </div>
              </div>
              <button
                type="button"
                disabled={isProcessingExport}
                onClick={closeActionPrompt}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-700/70 transition-colors cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-4">
              {activePrompt.description}
            </p>

            {emptySections.length > 0 && (
              <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-bold flex items-start gap-2">
                <Info size={16} className="text-slate-600 dark:text-slate-300 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  {emptySections.map((sec) => (
                    <p key={sec}>{getBengaliSection(sec)} শাখায় এখনো কোনো এন্ট্রি নেই</p>
                  ))}
                </div>
              </div>
            )}

            {pendingIncomplete.length > 0 && (
              <div
                role="alert"
                className="mb-3 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border-2 border-amber-500 dark:border-amber-600 text-amber-950 dark:text-amber-100 text-xs sm:text-sm font-bold flex items-start gap-2"
              >
                <AlertCircle size={16} className="text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 max-h-36 overflow-y-auto pr-1 leading-relaxed">
                  <p className="font-black">{pendingWarningText}</p>
                  {hasPartnerPending && partnerSection && (
                    <p className="text-xs font-bold text-amber-800 dark:text-amber-200 mt-1">
                      ({getBengaliSection(partnerSection)} শাখা সহকর্মীর — শুধুমাত্র দেখুন)
                    </p>
                  )}
                </div>
              </div>
            )}

            {hasMissingTopNames && (
              <div
                role="alert"
                className="mb-4 px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/60 border-2 border-red-500 dark:border-red-600 text-red-900 dark:text-red-100 text-xs sm:text-sm font-black flex items-center gap-2"
              >
                <AlertCircle size={16} className="text-red-600 dark:text-red-400 shrink-0" />
                <span>শীর্ষ ৩ জনের নাম বাকি ({toBengaliNum(missingTopNamesCount)} জন)</span>
              </div>
            )}

            {(pendingAction === 'download-pdf' || pendingAction === 'share-pdf') && (
              <div className="mb-5 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/80 flex flex-col gap-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">
                    কাগজের মাপ: <strong className="text-slate-800 dark:text-slate-100">A4 (২১০ × ২৯৭ মিমি)</strong>
                  </span>
                  {isPrebuildingPdf ? (
                    <span className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-semibold">
                      <Loader2 size={13} className="animate-spin" />
                      <span>প্রস্তুত হচ্ছে...</span>
                    </span>
                  ) : prebuildPdfError ? (
                    <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold">
                      <AlertCircle size={13} />
                      <span>বাতিল</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 size={13} />
                      <span>PDF প্রস্তুত</span>
                    </span>
                  )}
                </div>
                {prebuildPdfError && (
                  <p className="text-red-600 dark:text-red-400 font-semibold leading-snug">
                    {prebuildPdfError}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isProcessingExport}
                onClick={() => {
                  const shouldReturnToEntry = hasPendingRolls && Boolean(onGoToEntry);
                  closeActionPrompt();
                  if (shouldReturnToEntry && onGoToEntry) {
                    onGoToEntry();
                  }
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-700 dark:hover:bg-slate-600 transition-colors cursor-pointer disabled:opacity-50"
              >
                {hasPendingRolls
                  ? 'এন্ট্রিতে ফিরে যাই'
                  : hasMissingTopNames
                  ? 'নাম লিখতে ফিরে যাই'
                  : 'না, বাতিল করুন'}
              </button>
              <button
                type="button"
                disabled={isProcessingExport}
                onClick={handleConfirmAction}
                className={`inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white shadow-xs transition-all cursor-pointer disabled:opacity-60 ${
                  activePrompt.accent === 'emerald'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : activePrompt.accent === 'indigo'
                    ? 'bg-indigo-600 hover:bg-indigo-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {isProcessingExport ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>প্রক্রিয়াধীন...</span>
                  </>
                ) : (
                  <>
                    {activePrompt.isShare ? <Share2 size={15} /> : <FileDown size={15} />}
                    <span>
                      {hasExportWarning
                        ? 'এগুলো বাদ দিয়ে চালিয়ে যাই'
                        : activePrompt.confirmLabel}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Context Change Protection Modal */}
      <ContextChangeGuardModal
        pendingChange={pendingContextChange}
        onCancel={() => {
          setPendingContextChange(null);
          setDraftExamType(examType);
          setDraftExamYear(examYear);
        }}
        onCompleted={(res) => {
          isApplyingRemoteSettingsRef.current = true;
          setPendingContextChange(null);
          setClassName(res.nextClassName);
          setExamType(res.nextExamType);
          setExamYear(res.nextExamYear);
          setDraftExamType(res.nextExamType);
          setDraftExamYear(res.nextExamYear);
          setRestoreTick((prev) => prev + 1);
          setTimeout(() => {
            isApplyingRemoteSettingsRef.current = false;
          }, 50);

          if (res.cloudClearError) {
            showToast(
              'error',
              `নতুন শ্রেণি/পরীক্ষায় পরিবর্তন হয়েছে, তবে ক্লাউড ডাটা মুছতে ব্যর্থ হয়েছে: ${res.cloudClearError}`
            );
          } else if (res.mode === 'snapshot') {
            showToast(
              'success',
              `স্ন্যাপশট সেভ হয়েছে (${res.snapshotName}) এবং নতুন তালিকায় পরিবর্তন সম্পন্ন হয়েছে।`
            );
          } else {
            showToast(
              'success',
              `ব্যাকআপ ডাউনলোড (${res.backupFileName}) করে নতুন তালিকায় শুরু হয়েছে।`
            );
          }
        }}
      />

      {/* Bengali Status Toast Notification */}
      {toastNotice && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 max-w-sm print:hidden">
          <div
            className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-xs sm:text-sm font-medium ${
              toastNotice.type === 'success'
                ? 'bg-emerald-950/95 text-emerald-100 border-emerald-700/80'
                : toastNotice.type === 'error'
                ? 'bg-red-950/95 text-red-100 border-red-700/80'
                : 'bg-slate-900/95 text-slate-100 border-slate-700/80'
            }`}
          >
            {toastNotice.type === 'success' ? (
              <CheckCircle2 size={17} className="text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle size={17} className="text-amber-400 shrink-0" />
            )}
            <span className="flex-1 leading-snug">{toastNotice.message}</span>
            <button
              type="button"
              onClick={() => setToastNotice(null)}
              aria-label="বিজ্ঞপ্তি বন্ধ করুন"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-200 hover:text-white cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function CommaList({
  title,
  students,
  isClass10 = false,
}: {
  title: string;
  students: Student[];
  isClass10?: boolean;
}) {
  if (students.length === 0) return null;
  return (
    <div className="mb-5">
      <p className="font-bold text-[1.05rem] mb-2 underline underline-offset-4">
        {title}
      </p>
      <p className="leading-[1.8] text-justify text-[0.95rem]">
        {students.map((s) => formatStudentRoll(s.roll, s.section, isClass10)).join(', ')} ={' '}
        {toBengaliNum(students.length)} জন।
      </p>
    </div>
  );
}
