import { db, isStudentRecordNonEmpty, type Student } from '../db';
import type { SectionType } from '../services/syncService';
import { getDefaultExamYear, sanitizeSharedSectionName } from './bengali';
import { parseMaxFailedSubjects } from './engine';
import {
  buildContextLabel,
  getCurrentContextLabel,
  readTopNamesForContext,
  replaceStoredTopNames,
} from './topNames';

export const BACKUP_APP_ID = 'eduresult-pro';
export const BACKUP_SCHEMA_VERSION = 1;

export interface BackupSettings {
  minMarks: number;
  maxFailedSubjects: number | null;
  specConsSortMode: 'marks' | 'failed_then_marks';
  examType: string;
  examYear: string;
  className: string;
  sectionName: string;
  class10Section: 'A' | 'B';
  teacher1: string;
  teacher2: string;
}

export interface BackupStudentRecord {
  id?: number;
  roll: number;
  section: SectionType;
  totalMarks?: number;
  failedSubjects?: number;
  gpa?: number;
  newRoll?: number;
  category?: string;
  dirty?: boolean;
  excluded?: boolean;
  exempt?: boolean;
}

export interface EduResultBackup {
  app: typeof BACKUP_APP_ID;
  version: typeof BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  students: BackupStudentRecord[];
  settings: BackupSettings;
  topStudentNames: Record<string, string>;
  topNamesContextLabel?: string;
}

export interface BackupSummary {
  exportedAt: string;
  className: string;
  examType: string;
  totalRecords: number;
  nonEmptyTotal: number;
  nonEmptySectionA: number;
  nonEmptySectionB: number;
}

const VALID_CLASSES = ['৬ষ্ঠ', '৭ম', '৮ম', '৯ম', '১০ম'];

const CLASS_FILE_SLUG: Record<string, string> = {
  '৬ষ্ঠ': 'class6',
  '৭ম': 'class7',
  '৮ম': 'class8',
  '৯ম': 'class9',
  '১০ম': 'class10',
};

/**
 * Reads all settings from existing localStorage keys without changing key names.
 */
export function readLocalSettingsForBackup(): BackupSettings {
  const rawMinMarks = Number(localStorage.getItem('minMarks') || 0);
  const rawSortMode = localStorage.getItem('specConsSortMode');
  const rawClassName = localStorage.getItem('className') || '৬ষ্ঠ';
  const rawClass10Section = localStorage.getItem('class10Section');

  return {
    minMarks: Number.isFinite(rawMinMarks) && rawMinMarks >= 0 ? rawMinMarks : 0,
    maxFailedSubjects: parseMaxFailedSubjects(localStorage.getItem('maxFailedSubjects')),
    specConsSortMode:
      rawSortMode === 'failed_then_marks' ? 'failed_then_marks' : 'marks',
    examType: localStorage.getItem('examType') ?? 'বার্ষিক পরীক্ষা',
    examYear: localStorage.getItem('examYear') ?? getDefaultExamYear(),
    className: rawClassName,
    sectionName: sanitizeSharedSectionName(localStorage.getItem('sectionName')),
    class10Section: rawClass10Section === 'B' ? 'B' : 'A',
    teacher1: localStorage.getItem('teacher1') || '',
    teacher2: localStorage.getItem('teacher2') || '',
  };
}

/**
 * Generates an Android Chrome & PWA friendly backup filename:
 * eduresult-backup-<class>-<date>.json
 */
export function getBackupFileName(className?: string, date = new Date()): string {
  const rawClass = (className || localStorage.getItem('className') || '৬ষ্ঠ').trim();
  const classSlug =
    CLASS_FILE_SLUG[rawClass] ||
    rawClass
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') ||
    'all';

  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const datePart = `${yyyy}-${mm}-${dd}`;

  return `eduresult-backup-${classSlug}-${datePart}.json`;
}

/**
 * Creates a full backup payload containing both sections' students, all localStorage settings,
 * and top-3 student name overrides.
 */
export async function createBackupPayload(): Promise<EduResultBackup> {
  const allStudents = await db.students.toArray();
  const normalizedStudents: BackupStudentRecord[] = allStudents
    .filter((s) => s.section === 'A' || s.section === 'B')
    .sort((a, b) => {
      if (a.section !== b.section) return a.section.localeCompare(b.section);
      return a.roll - b.roll;
    })
    .map((s) => ({
      ...(s.id !== undefined ? { id: s.id } : {}),
      roll: s.roll,
      section: (s.section === 'B' ? 'B' : 'A') as SectionType,
      ...(s.totalMarks !== undefined ? { totalMarks: s.totalMarks } : {}),
      ...(s.failedSubjects !== undefined ? { failedSubjects: s.failedSubjects } : {}),
      ...(s.gpa !== undefined ? { gpa: s.gpa } : {}),
      ...(s.newRoll !== undefined ? { newRoll: s.newRoll } : {}),
      ...(s.category !== undefined ? { category: s.category } : {}),
      ...(s.dirty !== undefined ? { dirty: s.dirty } : {}),
      ...(s.excluded !== undefined ? { excluded: s.excluded } : {}),
      ...(s.exempt !== undefined ? { exempt: s.exempt } : {}),
    }));

  const currentContextLabel = getCurrentContextLabel();

  return {
    app: BACKUP_APP_ID,
    version: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    students: normalizedStudents,
    settings: readLocalSettingsForBackup(),
    topStudentNames: readTopNamesForContext(currentContextLabel),
    topNamesContextLabel: currentContextLabel,
  };
}

/**
 * Triggers a JSON download compatible with Android Chrome and installed PWAs (no window.open).
 */
export function triggerJsonDownload(payload: EduResultBackup, fileName: string): void {
  const jsonString = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Android Chrome & PWA download manager need ample time before revoking the blob URL
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60000);
}

/**
 * Builds, serializes, and downloads a full backup JSON file.
 * Returns the generated filename and summary counts.
 */
export async function downloadBackupJson(): Promise<{
  fileName: string;
  summary: BackupSummary;
}> {
  const payload = await createBackupPayload();
  const fileName = getBackupFileName(payload.settings.className);
  triggerJsonDownload(payload, fileName);

  return {
    fileName,
    summary: summarizeBackup(payload),
  };
}

export function summarizeBackup(backup: EduResultBackup): BackupSummary {
  let nonEmptySectionA = 0;
  let nonEmptySectionB = 0;

  for (const s of backup.students) {
    if (isStudentRecordNonEmpty(s)) {
      if (s.section === 'A') nonEmptySectionA++;
      else if (s.section === 'B') nonEmptySectionB++;
    }
  }

  return {
    exportedAt: backup.exportedAt,
    className: backup.settings.className,
    examType: backup.settings.examType,
    totalRecords: backup.students.length,
    nonEmptyTotal: nonEmptySectionA + nonEmptySectionB,
    nonEmptySectionA,
    nonEmptySectionB,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseOptionalInt(
  value: unknown,
  fieldName: string,
  min: number,
  max: number
): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid "${fieldName}" value in student record.`);
  }
  const intVal = Math.trunc(value);
  if (intVal < min || intVal > max) {
    throw new Error(`"${fieldName}" (${intVal}) is outside allowed range ${min}–${max}.`);
  }
  return intVal;
}

function parseOptionalFloat(
  value: unknown,
  fieldName: string,
  min: number,
  max: number
): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid "${fieldName}" value in student record.`);
  }
  if (value < min || value > max) {
    throw new Error(`"${fieldName}" (${value}) is outside allowed range ${min}–${max}.`);
  }
  return Number(value.toFixed(2));
}

/**
 * Parses and strictly validates a backup JSON string.
 * Throws a user-readable error if the structure or field types are invalid.
 */
export function parseAndValidateBackup(rawText: string): {
  backup: EduResultBackup;
  summary: BackupSummary;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('ফাইলটি সঠিক JSON ফরম্যাটে নেই। একটি বৈধ EduResult ব্যাকআপ ফাইল নির্বাচন করুন।');
  }

  if (!isPlainObject(parsed)) {
    throw new Error('ব্যাকআপ ফাইলের মূল কাঠামো সঠিক নয়।');
  }

  if (parsed.app !== BACKUP_APP_ID) {
    throw new Error('এটি EduResult Pro-এর বৈধ ব্যাকআপ ফাইল নয়।');
  }

  if (typeof parsed.version !== 'number' || parsed.version !== BACKUP_SCHEMA_VERSION) {
    throw new Error('এই ব্যাকআপ ফাইলের ভার্সন সমর্থিত নয়।');
  }

  if (typeof parsed.exportedAt !== 'string' || !parsed.exportedAt.trim()) {
    throw new Error('ব্যাকআপ ফাইলে তারিখ/সময় (exportedAt) অনুপস্থিত।');
  }

  if (!Array.isArray(parsed.students) || parsed.students.length === 0) {
    throw new Error('ব্যাকআপ ফাইলে কোনো শিক্ষার্থীর তালিকা পাওয়া যায়নি।');
  }

  if (parsed.students.length > 400) {
    throw new Error('ব্যাকআপ ফাইলে শিক্ষার্থীর সংখ্যা সীমা (৪০০) অতিক্রম করেছে।');
  }

  const seenKeys = new Set<string>();
  const validatedStudents: BackupStudentRecord[] = [];

  for (let i = 0; i < parsed.students.length; i++) {
    const item = parsed.students[i];
    if (!isPlainObject(item)) {
      throw new Error(`শিক্ষার্থী রেকর্ড #${i + 1} সঠিক নয়।`);
    }

    const section = item.section;
    if (section !== 'A' && section !== 'B') {
      throw new Error(`রেকর্ড #${i + 1}-এ শাখা (section) সঠিক নয়।`);
    }

    if (
      typeof item.roll !== 'number' ||
      !Number.isInteger(item.roll) ||
      item.roll < 1 ||
      item.roll > 200
    ) {
      throw new Error(`রেকর্ড #${i + 1}-এ রোল নম্বর (১–২০০) সঠিক নয়।`);
    }

    const key = `${section}_${item.roll}`;
    if (seenKeys.has(key)) {
      throw new Error(`ডুপ্লিকেট রোল পাওয়া গেছে: Section ${section} Roll ${item.roll}।`);
    }
    seenKeys.add(key);

    // Explicitly ignore any legacy "name" field found in old backups
    const totalMarks = parseOptionalInt(item.totalMarks, 'totalMarks', 0, 1150);
    const failedSubjects = parseOptionalInt(item.failedSubjects, 'failedSubjects', 0, 20);
    const gpa = parseOptionalFloat(item.gpa, 'gpa', 0, 5.0);
    const newRoll = parseOptionalInt(item.newRoll, 'newRoll', 1, 400);

    if (
      item.category !== undefined &&
      item.category !== null &&
      typeof item.category !== 'string'
    ) {
      throw new Error(`Section ${section} Roll ${item.roll}-এ category সঠিক নয়।`);
    }

    if (
      item.dirty !== undefined &&
      item.dirty !== null &&
      typeof item.dirty !== 'boolean'
    ) {
      throw new Error(`Section ${section} Roll ${item.roll}-এ dirty ফ্ল্যাগ সঠিক নয়।`);
    }

    if (
      item.excluded !== undefined &&
      item.excluded !== null &&
      typeof item.excluded !== 'boolean'
    ) {
      throw new Error(`Section ${section} Roll ${item.roll}-এ excluded ফ্ল্যাগ সঠিক নয়।`);
    }

    if (
      item.exempt !== undefined &&
      item.exempt !== null &&
      typeof item.exempt !== 'boolean'
    ) {
      throw new Error(`Section ${section} Roll ${item.roll}-এ exempt ফ্ল্যাগ সঠিক নয়।`);
    }

    validatedStudents.push({
      roll: item.roll,
      section,
      ...(totalMarks !== undefined ? { totalMarks } : {}),
      ...(failedSubjects !== undefined ? { failedSubjects } : {}),
      ...(gpa !== undefined ? { gpa } : {}),
      ...(newRoll !== undefined ? { newRoll } : {}),
      ...(typeof item.category === 'string' ? { category: item.category } : {}),
      ...(typeof item.dirty === 'boolean' ? { dirty: item.dirty } : {}),
      ...(typeof item.excluded === 'boolean' ? { excluded: item.excluded } : {}),
      ...(typeof item.exempt === 'boolean' ? { exempt: item.exempt } : {}),
    });
  }

  if (!isPlainObject(parsed.settings)) {
    throw new Error('ব্যাকআপ ফাইলে সেটিংস (settings) অংশটি অনুপস্থিত বা ত্রুটিপূর্ণ।');
  }

  const rawSettings = parsed.settings;
  const minMarksNum =
    typeof rawSettings.minMarks === 'number' &&
    Number.isFinite(rawSettings.minMarks) &&
    rawSettings.minMarks >= 0
      ? Math.trunc(rawSettings.minMarks)
      : 0;

  const rawClassName =
    typeof rawSettings.className === 'string' && VALID_CLASSES.includes(rawSettings.className)
      ? rawSettings.className
      : '৬ষ্ঠ';

  const validatedSettings: BackupSettings = {
    minMarks: minMarksNum,
    maxFailedSubjects: parseMaxFailedSubjects(rawSettings.maxFailedSubjects),
    specConsSortMode:
      rawSettings.specConsSortMode === 'failed_then_marks'
        ? 'failed_then_marks'
        : 'marks',
    examType:
      typeof rawSettings.examType === 'string'
        ? rawSettings.examType
        : 'বার্ষিক পরীক্ষা',
    examYear:
      typeof rawSettings.examYear === 'string'
        ? rawSettings.examYear
        : getDefaultExamYear(),
    className: rawClassName,
    sectionName: sanitizeSharedSectionName(
      typeof rawSettings.sectionName === 'string' ? rawSettings.sectionName : undefined
    ),
    class10Section: rawSettings.class10Section === 'B' ? 'B' : 'A',
    teacher1: typeof rawSettings.teacher1 === 'string' ? rawSettings.teacher1 : '',
    teacher2: typeof rawSettings.teacher2 === 'string' ? rawSettings.teacher2 : '',
  };

  if (parsed.topStudentNames !== undefined && !isPlainObject(parsed.topStudentNames)) {
    throw new Error('ব্যাকআপ ফাইলে topStudentNames অংশটি ত্রুটিপূর্ণ।');
  }

  const validatedTopNames: Record<string, string> = {};
  if (isPlainObject(parsed.topStudentNames)) {
    for (const [k, v] of Object.entries(parsed.topStudentNames)) {
      if (typeof v !== 'string') {
        throw new Error(`topStudentNames["${k}"]-এর মান টেক্সট নয়।`);
      }
      validatedTopNames[k] = v;
    }
  }

  const topNamesContextLabel =
    typeof parsed.topNamesContextLabel === 'string' && parsed.topNamesContextLabel.trim()
      ? parsed.topNamesContextLabel.trim()
      : buildContextLabel(
          validatedSettings.className,
          validatedSettings.examType,
          validatedSettings.examYear
        );

  const backup: EduResultBackup = {
    app: BACKUP_APP_ID,
    version: BACKUP_SCHEMA_VERSION,
    exportedAt: parsed.exportedAt,
    students: validatedStudents,
    settings: validatedSettings,
    topStudentNames: validatedTopNames,
    topNamesContextLabel,
  };

  return {
    backup,
    summary: summarizeBackup(backup),
  };
}

/**
 * Restores backup data into local Dexie & localStorage.
 *
 * - If paired (`mySection` is 'A' or 'B'):
 *   ONLY writes rows belonging to `mySection`. Partner's section is NEVER written.
 *   Marks restored rows (and any previously non-empty rows cleared by restore) with `dirty: true`
 *   so the existing sync mechanism uploads them to Firestore.
 *   Also merges only `mySection` overrides in `topStudentNames` without touching partner overrides.
 *
 * - If unpaired (`mySection` is null/undefined):
 *   Replaces both sections cleanly in Dexie (dirty: false) and restores all 8 localStorage settings
 *   plus topStudentNames.
 */
export async function restoreBackupData(
  backup: EduResultBackup,
  options: { mySection?: SectionType | null }
): Promise<{ appliedSection: SectionType | 'BOTH'; dirtyRowCount: number }> {
  const mySection = options.mySection ?? null;

  if (mySection === 'A' || mySection === 'B') {
    const incomingByRoll = new Map<number, BackupStudentRecord>();
    for (const s of backup.students) {
      if (s.section === mySection) {
        incomingByRoll.set(s.roll, s);
      }
    }

    let dirtyRowCount = 0;

    await db.transaction('rw', [db.students, db.changeLog], async () => {
      const existingRows = await db.students.where('section').equals(mySection).toArray();
      const existingByRoll = new Map<number, Student>();
      for (const row of existingRows) {
        if (!existingByRoll.has(row.roll)) {
          existingByRoll.set(row.roll, row);
        }
      }

      // Remove duplicate rows if any existed in mySection
      const duplicateIds: number[] = [];
      const seenRolls = new Set<number>();
      for (const row of existingRows) {
        if (seenRolls.has(row.roll) && row.id !== undefined) {
          duplicateIds.push(row.id);
        } else {
          seenRolls.add(row.roll);
        }
      }
      if (duplicateIds.length > 0) {
        await db.students.bulkDelete(duplicateIds);
      }

      const toAdd: Student[] = [];
      const restoreTimestamp = new Date().toISOString();
      const legacyEpoch = new Date(0).toISOString();

      for (let roll = 1; roll <= 200; roll++) {
        const existing = existingByRoll.get(roll);
        const incoming = incomingByRoll.get(roll);

        const nextRecord: Omit<Student, 'id'> = {
          roll,
          section: mySection,
          totalMarks: incoming?.totalMarks,
          failedSubjects: incoming?.failedSubjects,
          gpa: incoming?.gpa,
          newRoll: incoming?.newRoll,
          category: incoming?.category,
          excluded: incoming?.excluded,
          exempt: incoming?.exempt,
          dirty: false,
          updatedAt: legacyEpoch,
        };

        const hadExistingData = existing ? isStudentRecordNonEmpty(existing) : false;
        const hasIncomingData = isStudentRecordNonEmpty(nextRecord);
        // Use existing dirty flag mechanism for all restored rows with data or rows cleared/dirty from prior edits
        const shouldMarkDirty = hasIncomingData || hadExistingData || existing?.dirty === true;
        nextRecord.dirty = shouldMarkDirty;
        if (shouldMarkDirty) {
          nextRecord.updatedAt = restoreTimestamp;
          dirtyRowCount++;
        }

        if (existing && existing.id !== undefined) {
          await db.students.update(existing.id, nextRecord);
        } else {
          toAdd.push(nextRecord);
        }
      }

      if (toAdd.length > 0) {
        await db.students.bulkAdd(toAdd);
      }

      await db.changeLog.clear();
    });

    // Preserve partner's top-3 names only if same contextLabel; only replace mySection's entries
    const currentLabel = getCurrentContextLabel();
    const backupLabel =
      backup.topNamesContextLabel ||
      buildContextLabel(
        backup.settings.className,
        backup.settings.examType,
        backup.settings.examYear
      );
    const incomingNamesForCurrentContext =
      backupLabel === currentLabel ? backup.topStudentNames : {};
    replaceStoredTopNames(currentLabel, incomingNamesForCurrentContext, { mySection });

    window.dispatchEvent(new CustomEvent('eduresult-backup-restored'));
    return { appliedSection: mySection, dirtyRowCount };
  }

  // Unpaired mode: replace both sections & restore all localStorage settings + top-3 names
  const incomingByKey = new Map<string, BackupStudentRecord>();
  for (const s of backup.students) {
    incomingByKey.set(`${s.section}_${s.roll}`, s);
  }

  const restoreTimestamp = new Date().toISOString();
  const legacyEpoch = new Date(0).toISOString();

  await db.transaction('rw', [db.students, db.changeLog], async () => {
    await db.students.clear();
    await db.changeLog.clear();
    const freshRows: Student[] = [];
    for (const section of ['A', 'B'] as const) {
      for (let roll = 1; roll <= 200; roll++) {
        const incoming = incomingByKey.get(`${section}_${roll}`);
        const candidate: Student = {
          roll,
          section,
          totalMarks: incoming?.totalMarks,
          failedSubjects: incoming?.failedSubjects,
          gpa: incoming?.gpa,
          newRoll: incoming?.newRoll,
          category: incoming?.category,
          excluded: incoming?.excluded,
          exempt: incoming?.exempt,
          dirty: false,
        };
        candidate.updatedAt = isStudentRecordNonEmpty(candidate)
          ? restoreTimestamp
          : legacyEpoch;
        freshRows.push(candidate);
      }
    }
    await db.students.bulkAdd(freshRows);
  });

  // Restore exact existing localStorage keys
  localStorage.setItem('minMarks', String(backup.settings.minMarks));
  const parsedMaxFail = parseMaxFailedSubjects(backup.settings.maxFailedSubjects);
  if (parsedMaxFail === null) {
    localStorage.removeItem('maxFailedSubjects');
  } else {
    localStorage.setItem('maxFailedSubjects', String(parsedMaxFail));
  }
  localStorage.setItem('specConsSortMode', backup.settings.specConsSortMode);
  localStorage.setItem('examType', backup.settings.examType);
  localStorage.setItem('examYear', backup.settings.examYear);
  localStorage.setItem('className', backup.settings.className);
  const safeSectionName = sanitizeSharedSectionName(backup.settings.sectionName);
  localStorage.setItem('sectionName', safeSectionName);
  localStorage.setItem('class10Section', backup.settings.class10Section);
  localStorage.setItem('teacher1', backup.settings.teacher1);
  localStorage.setItem('teacher2', backup.settings.teacher2);

  const targetLabel =
    backup.topNamesContextLabel ||
    buildContextLabel(
      backup.settings.className,
      backup.settings.examType,
      backup.settings.examYear
    );
  replaceStoredTopNames(targetLabel, backup.topStudentNames, { mySection: null });

  window.dispatchEvent(
    new CustomEvent('eduresult-settings-synced', {
      detail: {
        ...backup.settings,
        sectionName: safeSectionName,
      },
    })
  );
  window.dispatchEvent(new CustomEvent('eduresult-backup-restored'));

  return { appliedSection: 'BOTH', dirtyRowCount: 0 };
}
