import React, { useState, useEffect, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Student } from '../db';
import {
  compileResults,
  CAT_MERIT,
  CAT_1ST_CONS,
  CAT_2ND_CONS,
  CAT_SPEC_CONS,
  CAT_NOT_PASSED,
} from '../utils/engine';
import { formatOldRoll, formatStudentRoll, toBengaliNum, formatGpaDisplay } from '../utils/bengali';
import {
  RefreshCw,
  Settings2,
  FileDown,
  FileText,
  Share2,
  ChevronDown,
  Check,
  ArrowDownWideNarrow,
  GraduationCap,
  BookOpen,
  Layers,
  Hash,
  Loader2,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  syncWorkspaceSettingsToCloud,
  syncSingleStudentToCloud,
  useSyncState,
  type WorkspaceSettings,
} from '../services/syncService';
import {
  generateA4PdfBlob,
  generateDocBlob,
  getExportFileBaseName,
  triggerBlobDownload,
} from '../utils/pdfGenerator';

type ActionPromptType = 'download-pdf' | 'share-pdf' | 'download-doc' | 'share-doc';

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
      <label className="text-[11px] font-black tracking-tight text-slate-800 dark:text-slate-200 flex items-center gap-1.5 select-none">
        {icon && <span className="text-slate-600 dark:text-slate-400 shrink-0">{icon}</span>}
        <span className="truncate">{label}</span>
      </label>

      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`group relative w-full h-9 sm:h-10 px-3 rounded-lg text-left flex items-center justify-between gap-2 transition-all duration-150 cursor-pointer border-2 ${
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
            <span className="hidden sm:inline-block text-[11px] font-medium text-slate-400 dark:text-slate-500 shrink-0">
              · {selectedOption.badge}
            </span>
          )}
        </div>
        <span
          className={`w-5 h-5 rounded-md flex items-center justify-center text-slate-400 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300 transition-transform duration-150 shrink-0 ${
            open ? 'rotate-180 text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60' : ''
          }`}
        >
          <ChevronDown size={14} strokeWidth={2.25} />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 min-w-[220px] bg-white/98 dark:bg-slate-900/98 backdrop-blur-xl rounded-xl border border-slate-200/90 dark:border-slate-700/90 shadow-xl shadow-slate-900/12 dark:shadow-black/50 p-1.5 animate-in fade-in zoom-in-95 duration-120"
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
                  className={`w-full text-left px-2.5 py-2 rounded-lg flex items-start justify-between gap-2.5 transition-colors duration-100 cursor-pointer ${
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
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 font-normal">
                          · {option.badge}
                        </span>
                      )}
                    </div>
                    {option.sublabel && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-tight">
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
    label: 'Total Marks Priority',
    badge: 'Default',
    sublabel: 'Rank purely by highest marks (ignore failed subject count)',
  },
  {
    value: 'failed_then_marks',
    label: 'Failed Count First, Then Marks',
    badge: 'Strict',
    sublabel: 'Prioritize fewer failed subjects first, then break ties by marks',
  },
];

const CLASS_NAME_OPTIONS: SelectOption<string>[] = [
  { value: '৬ষ্ঠ', label: '৬ষ্ঠ শ্রেণী', badge: 'Class 6' },
  { value: '৭ম', label: '৭ম শ্রেণী', badge: 'Class 7' },
  { value: '৮ম', label: '৮ম শ্রেণী', badge: 'Class 8' },
  { value: '৯ম', label: '৯ম শ্রেণী', badge: 'Class 9' },
  { value: '১০ম', label: '১০ম শ্রেণি', badge: 'Class 10' },
];

const CLASS_10_SECTION_OPTIONS: SelectOption<'A' | 'B'>[] = [
  { value: 'A', label: "শাখা 'ক'", badge: 'শাখা ক' },
  { value: 'B', label: "শাখা 'খ'", badge: 'শাখা খ' },
];

export default function ResultsView() {
  const sync = useSyncState();
  const [results, setResults] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [topStudentNames, setTopStudentNames] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('topStudentNames');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // Configuration States
  const [minMarks, setMinMarks] = useState<number>(() =>
    Number(localStorage.getItem('minMarks') || 0)
  );
  const [specConsSortMode, setSpecConsSortMode] = useState<'marks' | 'failed_then_marks'>(
    () =>
      (localStorage.getItem('specConsSortMode') as 'marks' | 'failed_then_marks') ||
      'marks'
  );
  const [examType, setExamType] = useState(
    () => localStorage.getItem('examType') ?? 'বার্ষিক পরীক্ষা'
  );
  const [className, setClassName] = useState(() => {
    const saved = localStorage.getItem('className');
    return saved || '৬ষ্ঠ';
  });
  const [sectionName, setSectionName] = useState(
    () => localStorage.getItem('sectionName') ?? '(ক+খ)'
  );
  const [class10Section, setClass10Section] = useState<'A' | 'B'>(() => {
    const saved = localStorage.getItem('class10Section');
    return saved === 'B' ? 'B' : 'A';
  });

  const [teacher1, setTeacher1] = useState(() => localStorage.getItem('teacher1') || '');
  const [teacher2, setTeacher2] = useState(() => localStorage.getItem('teacher2') || '');

  // Confirmation Modal & Export States
  const [pendingAction, setPendingAction] = useState<ActionPromptType | null>(null);
  const [isProcessingExport, setIsProcessingExport] = useState(false);
  const [isPrebuildingPdf, setIsPrebuildingPdf] = useState(false);
  const [toastNotice, setToastNotice] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  const preparedPdfBlobRef = useRef<Blob | null>(null);
  const pdfPromiseRef = useRef<Promise<Blob> | null>(null);

  const isApplyingRemoteSettingsRef = useRef(false);
  const nameSyncTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const topN = 3;
  const examYear = '২০২৬';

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
  const effectiveSectionName = isClass10
    ? class10Section === 'A'
      ? "শাখা 'ক'"
      : "শাখা 'খ'"
    : sectionName;
  const classDisplayName = isClass10 ? '১০ম শ্রেণি' : (className ? `${className} শ্রেণী` : '');

  // Listen for incoming workspace settings synced from partner phone
  useEffect(() => {
    const handleRemoteSettings = (e: Event) => {
      const customEvent = e as CustomEvent<WorkspaceSettings>;
      const remote = customEvent.detail;
      if (!remote) return;
      isApplyingRemoteSettingsRef.current = true;
      setMinMarks(Number(remote.minMarks ?? 0));
      setSpecConsSortMode(remote.specConsSortMode || 'marks');
      setExamType(remote.examType ?? 'বার্ষিক পরীক্ষা');
      setClassName(remote.className || '৬ষ্ঠ');
      if (remote.className === '১০ম') {
        if (remote.sectionName?.includes('খ') || remote.sectionName?.includes('B')) {
          setClass10Section('B');
        } else {
          setClass10Section('A');
        }
      } else {
        setSectionName(remote.sectionName ?? '(ক+খ)');
      }
      setTeacher1(remote.teacher1 ?? '');
      setTeacher2(remote.teacher2 ?? '');
      setTimeout(() => {
        isApplyingRemoteSettingsRef.current = false;
      }, 50);
    };

    window.addEventListener('eduresult-settings-synced', handleRemoteSettings);
    return () => {
      window.removeEventListener('eduresult-settings-synced', handleRemoteSettings);
    };
  }, []);

  // Save settings to localStorage and sync to paired workspace
  useEffect(() => {
    localStorage.setItem('minMarks', minMarks.toString());
    localStorage.setItem('specConsSortMode', specConsSortMode);
    localStorage.setItem('examType', examType);
    localStorage.setItem('className', className);
    localStorage.setItem('sectionName', sectionName);
    localStorage.setItem('class10Section', class10Section);
    localStorage.setItem('teacher1', teacher1);
    localStorage.setItem('teacher2', teacher2);

    if (isApplyingRemoteSettingsRef.current) return;

    const timer = setTimeout(() => {
      syncWorkspaceSettingsToCloud({
        minMarks,
        specConsSortMode,
        examType,
        className,
        sectionName: effectiveSectionName,
        teacher1,
        teacher2,
      });
    }, 500);

    return () => clearTimeout(timer);
  }, [minMarks, specConsSortMode, examType, className, sectionName, class10Section, effectiveSectionName, teacher1, teacher2]);

  const loadAndCompile = async () => {
    setLoading(true);
    const targetSection = isClass10 ? class10Section : undefined;
    const compiled = await compileResults(minMarks, specConsSortMode, targetSection, isGpaClass);
    setResults(compiled);
    setLoading(false);
  };

  // Watch student marks and gpa changes (e.g. live sync from partner section) to keep compiled results fresh
  const studentsSignature = useLiveQuery(async () => {
    const all = await db.students.toArray();
    return all
      .filter((s) => s.totalMarks !== undefined || s.failedSubjects !== undefined || s.gpa !== undefined)
      .map((s) => `${s.section}${s.roll}:${s.totalMarks ?? ''}:${s.failedSubjects ?? ''}:${s.gpa ?? ''}`)
      .join('|');
  }, []);

  useEffect(() => {
    loadAndCompile();
  }, [minMarks, specConsSortMode, studentsSignature, className, class10Section, isGpaClass]);

  const getTopStudentName = (student: Student): string => {
    const key = `${student.section}_${student.roll}`;
    if (topStudentNames[key] !== undefined) {
      return topStudentNames[key];
    }
    return student.name || '';
  };

  const handleTopStudentNameChange = (student: Student, newName: string) => {
    const key = `${student.section}_${student.roll}`;

    setTopStudentNames((prev) => {
      const next = { ...prev, [key]: newName };
      localStorage.setItem('topStudentNames', JSON.stringify(next));
      return next;
    });

    setResults((prev) =>
      prev.map((item) =>
        item.section === student.section && item.roll === student.roll
          ? { ...item, name: newName }
          : item
      )
    );

    if (nameSyncTimersRef.current[key]) {
      clearTimeout(nameSyncTimersRef.current[key]);
    }

    nameSyncTimersRef.current[key] = setTimeout(async () => {
      if (!student.id) return;
      const canSyncStudentToCloud =
        !sync.workspace || !sync.mySection || student.section === sync.mySection;

      if (canSyncStudentToCloud) {
        await db.students.update(student.id, { name: newName, dirty: true });
        syncSingleStudentToCloud(student.section, student.roll);
      } else {
        await db.students.update(student.id, { name: newName });
      }
    }, 500);
  };

  /**
   * Opens the Bengali confirmation dialog and pre-generates the A4 PDF in the background
   * so that tapping "হ্যাঁ" executes download or native Web Share immediately.
   */
  const openActionPrompt = (action: ActionPromptType) => {
    setPendingAction(action);
    preparedPdfBlobRef.current = null;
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
    pdfPromiseRef.current = null;
  };

  const shareFileOrFallback = async (
    blob: Blob,
    fileName: string,
    mimeType: string,
    formatLabel: string
  ) => {
    const file = new File([blob], fileName, { type: mimeType });
    const title = `${examType} - ${classDisplayName} ${effectiveSectionName} ফলাফল বিবরণী`;
    const text = `${examType} (${examYear} ইং) - ${classDisplayName} ${effectiveSectionName}-এর ফলাফল বিবরণী (${formatLabel} ফাইল)।`;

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
      if (pendingAction === 'download-pdf') {
        const pdfBlob =
          preparedPdfBlobRef.current ||
          (pdfPromiseRef.current ? await pdfPromiseRef.current : await generateA4PdfBlob(element));
        triggerBlobDownload(pdfBlob, `${baseName}.pdf`);
        setPendingAction(null);
        showToast('success', 'A4 সাইজের PDF ফাইল সফলভাবে ডাউনলোড হয়েছে!');
      } else if (pendingAction === 'share-pdf') {
        const pdfBlob =
          preparedPdfBlobRef.current ||
          (pdfPromiseRef.current ? await pdfPromiseRef.current : await generateA4PdfBlob(element));
        setPendingAction(null);
        await shareFileOrFallback(pdfBlob, `${baseName}.pdf`, 'application/pdf', 'PDF');
      } else if (pendingAction === 'download-doc') {
        const docBlob = generateDocBlob(element);
        triggerBlobDownload(docBlob, `${baseName}.doc`);
        setPendingAction(null);
        showToast('success', 'Word (DOC) ফাইল সফলভাবে ডাউনলোড হয়েছে!');
      } else if (pendingAction === 'share-doc') {
        const docBlob = generateDocBlob(element);
        setPendingAction(null);
        await shareFileOrFallback(
          docBlob,
          `${baseName}.doc`,
          'application/msword',
          'Word (DOC)'
        );
      }
    } catch (error) {
      console.error('Export/Share failed:', error);
      showToast('error', 'ফাইল তৈরি করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
    } finally {
      setIsProcessingExport(false);
    }
  };

  if (loading && results.length === 0) {
    return <div className="text-center py-20 text-gray-500">Compiling Results...</div>;
  }

  // Categorize for rendering
  const meritList = results.filter((s) => s.category === CAT_MERIT);
  const topMerit = meritList.slice(0, topN);
  const restMerit = meritList.slice(topN);

  const cons1st = results.filter((s) => s.category === CAT_1ST_CONS);
  const cons2nd = results.filter((s) => s.category === CAT_2ND_CONS);
  const specCons = results.filter((s) => s.category === CAT_SPEC_CONS);
  const notPassed = results.filter((s) => s.category === CAT_NOT_PASSED);

  // Prompt metadata in Bengali
  const getPromptConfig = (action: ActionPromptType) => {
    const docTitle = `${examType} - ${classDisplayName} ${effectiveSectionName}`;
    switch (action) {
      case 'download-pdf':
        return {
          title: 'পিডিএফ (PDF) ডাউনলোড নিশ্চিতকরণ',
          description: `আপনি কি "${docTitle}"-এর ফলাফল বিবরণী A4 সাইজের PDF ফাইল হিসেবে ডাউনলোড করতে চান?`,
          confirmLabel: 'হ্যাঁ, PDF ডাউনলোড করুন',
          badge: 'A4 PDF Document',
          accent: 'blue' as const,
          isShare: false,
        };
      case 'share-pdf':
        return {
          title: 'পিডিএফ (PDF) শেয়ার নিশ্চিতকরণ',
          description: `আপনি কি "${docTitle}"-এর ফলাফল বিবরণী A4 সাইজের PDF ফাইল হিসেবে শেয়ার করতে চান?`,
          confirmLabel: 'হ্যাঁ, PDF শেয়ার করুন',
          badge: 'A4 PDF Direct Share',
          accent: 'indigo' as const,
          isShare: true,
        };
      case 'download-doc':
        return {
          title: 'ওয়ার্ড (DOC) ডাউনলোড নিশ্চিতকরণ',
          description: `আপনি কি "${docTitle}"-এর ফলাফল বিবরণী Word (DOC) ফাইল হিসেবে ডাউনলোড করতে চান?`,
          confirmLabel: 'হ্যাঁ, DOC ডাউনলোড করুন',
          badge: 'MS Word (.doc)',
          accent: 'emerald' as const,
          isShare: false,
        };
      case 'share-doc':
        return {
          title: 'ওয়ার্ড (DOC) শেয়ার নিশ্চিতকরণ',
          description: `আপনি কি "${docTitle}"-এর ফলাফল বিবরণী Word (DOC) ফাইল হিসেবে শেয়ার করতে চান?`,
          confirmLabel: 'হ্যাঁ, DOC শেয়ার করুন',
          badge: 'MS Word (.doc) Share',
          accent: 'emerald' as const,
          isShare: true,
        };
    }
  };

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
                Result &amp; Export Configuration
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end">
            <button
              type="button"
              onClick={loadAndCompile}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-bold bg-slate-100 text-slate-800 hover:bg-slate-200 border-2 border-slate-300 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
            >
              <RefreshCw size={13} />
              <span>Recompile</span>
            </button>

            {/* DOC Download & Share Group */}
            <div className="inline-flex items-center rounded-lg shadow-2xs border-2 border-emerald-700 overflow-hidden shrink-0">
              <button
                type="button"
                onClick={() => openActionPrompt('download-doc')}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-black bg-emerald-700 text-white hover:bg-emerald-800 transition-colors cursor-pointer whitespace-nowrap"
                title="Download Word (.doc) File"
              >
                <FileDown size={13} />
                <span>Download DOC</span>
              </button>
              <button
                type="button"
                onClick={() => openActionPrompt('share-doc')}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-black bg-emerald-800 text-white hover:bg-emerald-900 border-l border-emerald-600 transition-colors cursor-pointer whitespace-nowrap"
                title="Share Word (.doc) File"
              >
                <Share2 size={13} />
                <span>Share DOC</span>
              </button>
            </div>

            {/* Genuine A4 PDF Download & Share Group */}
            <div className="inline-flex items-center rounded-lg shadow-2xs border-2 border-blue-700 overflow-hidden shrink-0">
              <button
                type="button"
                onClick={() => openActionPrompt('download-pdf')}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-black bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
                title="Generate & Download A4 PDF"
              >
                <FileText size={13} />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={() => openActionPrompt('share-pdf')}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-black bg-indigo-700 text-white hover:bg-indigo-800 border-l border-blue-500 transition-colors cursor-pointer whitespace-nowrap"
                title="Generate & Share A4 PDF"
              >
                <Share2 size={13} />
                <span>Share PDF</span>
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-12 gap-3">
          {/* Min Marks Field */}
          <div className="flex flex-col gap-1.5 col-span-1 lg:col-span-2">
            <label className="text-[11px] font-black tracking-tight text-slate-800 dark:text-slate-200 flex items-center gap-1.5 select-none">
              <Hash size={12} className="text-slate-600 dark:text-slate-400 shrink-0" />
              <span className="truncate">Min. Marks</span>
            </label>
            <input
              type="number"
              min="0"
              value={minMarks}
              onChange={(e) => setMinMarks(Number(e.target.value))}
              className="w-full h-9 sm:h-10 px-3 rounded-lg bg-white dark:bg-slate-900 border-2 border-slate-300 hover:border-slate-400 dark:border-slate-600 text-xs sm:text-sm font-black text-slate-950 dark:text-slate-50 tabular-nums focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 focus:outline-none transition-all shadow-2xs"
            />
          </div>

          {/* Special Consideration Ranking Logic Dropdown */}
          <PremiumSelect
            label="বিশেষ বিবেচনা Ranking Logic"
            icon={<ArrowDownWideNarrow size={12} />}
            value={specConsSortMode}
            options={SPEC_CONS_OPTIONS}
            onChange={setSpecConsSortMode}
            className="col-span-2 sm:col-span-2 lg:col-span-4"
          />

          {/* Exam Type Field */}
          <div className="flex flex-col gap-1.5 col-span-2 sm:col-span-1 lg:col-span-2">
            <label className="text-[11px] font-black tracking-tight text-slate-800 dark:text-slate-200 flex items-center gap-1.5 select-none">
              <BookOpen size={12} className="text-slate-600 dark:text-slate-400 shrink-0" />
              <span className="truncate">Exam Type</span>
            </label>
            <input
              type="text"
              value={examType}
              placeholder="বার্ষিক পরীক্ষা"
              onChange={(e) => setExamType(e.target.value)}
              className="w-full h-9 sm:h-10 px-3 rounded-lg bg-white dark:bg-slate-900 border-2 border-slate-300 hover:border-slate-400 dark:border-slate-600 text-xs sm:text-sm font-black text-slate-950 dark:text-slate-50 placeholder:text-slate-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 focus:outline-none transition-all shadow-2xs"
            />
          </div>

          {/* Class Name Dropdown */}
          <PremiumSelect
            label="Class Name"
            icon={<GraduationCap size={12} />}
            value={className}
            options={CLASS_NAME_OPTIONS}
            onChange={setClassName}
            className="col-span-1 lg:col-span-2"
          />

          {/* Section Field */}
          {isClass10 ? (
            <PremiumSelect
              label="শাখা (Section)"
              icon={<Layers size={12} />}
              value={class10Section}
              options={CLASS_10_SECTION_OPTIONS}
              onChange={(val) => setClass10Section(val as 'A' | 'B')}
              className="col-span-1 lg:col-span-2"
            />
          ) : (
            <div className="flex flex-col gap-1.5 col-span-1 lg:col-span-2">
              <label className="text-[11px] font-black tracking-tight text-slate-800 dark:text-slate-200 flex items-center gap-1.5 select-none">
                <Layers size={12} className="text-slate-600 dark:text-slate-400 shrink-0" />
                <span className="truncate">Section</span>
              </label>
              <input
                type="text"
                value={sectionName}
                placeholder="(ক+খ)"
                onChange={(e) => setSectionName(e.target.value)}
                className="w-full h-9 sm:h-10 px-3 rounded-lg bg-white dark:bg-slate-900 border-2 border-slate-300 hover:border-slate-400 dark:border-slate-600 text-xs sm:text-sm font-black text-slate-950 dark:text-slate-50 placeholder:text-slate-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 focus:outline-none transition-all shadow-2xs"
              />
            </div>
          )}
        </div>
      </div>

      {/* --- A4 SHEET PREVIEW --- */}
      <div
        id="printable-area"
        className="bg-white text-black p-4 sm:p-8 rounded-xl shadow-md border border-gray-200 print:border-none print:shadow-none print:p-0 max-w-4xl mx-auto font-sans relative"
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
                : `${className ? `${className} শ্রেণী ` : ''}${sectionName}`}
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
                                value={studentName}
                                size={Math.max(16, studentName.length + 2)}
                                onChange={(e) => handleTopStudentNameChange(s, e.target.value)}
                                className="w-full min-w-full col-start-1 row-start-1 text-center border-b border-dotted border-gray-400 focus:border-black print:border-none outline-none bg-transparent text-black px-1"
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
          <p className="font-bold underline underline-offset-4 mb-5">শ্রেণী শিক্ষক:</p>
          <div className="flex flex-col gap-6 pl-4">
            <div className="flex items-end gap-2">
              <span className="font-medium">১। জনাব</span>
              <input
                type="text"
                value={teacher1}
                onChange={(e) => setTeacher1(e.target.value)}
                className="border-b border-dotted border-gray-400 focus:border-black print:border-black print:border-dotted outline-none w-64 bg-transparent text-black"
              />
            </div>
            <div className="flex items-end gap-2">
              <span className="font-medium">২। জনাব</span>
              <input
                type="text"
                value={teacher2}
                onChange={(e) => setTeacher2(e.target.value)}
                className="border-b border-dotted border-gray-400 focus:border-black print:border-black print:border-dotted outline-none w-64 bg-transparent text-black"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bengali Confirmation Prompt Modal */}
      {pendingAction && activePrompt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
          aria-labelledby="export-confirm-title"
        >
          <div className="bg-white dark:bg-slate-800 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200/90 dark:border-slate-700 animate-in zoom-in-95 duration-150">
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
                  <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 mb-0.5">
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
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-4">
              {activePrompt.description}
            </p>

            {(pendingAction === 'download-pdf' || pendingAction === 'share-pdf') && (
              <div className="mb-5 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">
                  কাগজের মাপ: <strong className="text-slate-700 dark:text-slate-200">A4 (210 × 297 mm)</strong>
                </span>
                {isPrebuildingPdf ? (
                  <span className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-semibold">
                    <Loader2 size={13} className="animate-spin" />
                    <span>প্রস্তুত হচ্ছে...</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                    <CheckCircle2 size={13} />
                    <span>PDF প্রস্তুত</span>
                  </span>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isProcessingExport}
                onClick={closeActionPrompt}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-700 dark:hover:bg-slate-600 transition-colors cursor-pointer disabled:opacity-50"
              >
                না, বাতিল করুন
              </button>
              <button
                type="button"
                disabled={isProcessingExport}
                onClick={handleConfirmAction}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white shadow-xs transition-all cursor-pointer disabled:opacity-60 ${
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
                    <span>{activePrompt.confirmLabel}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bengali Status Toast Notification */}
      {toastNotice && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 max-w-sm animate-in slide-in-from-bottom-4 fade-in duration-200">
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
              className="text-slate-400 hover:text-white p-0.5 cursor-pointer"
            >
              <X size={14} />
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
