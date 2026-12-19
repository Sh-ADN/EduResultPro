import { db, type Student } from '../db';
import { getBengaliSection, toBengaliNum } from './bengali';

export const CAT_MERIT = 'মেধাতালিকা';
export const CAT_1ST_CONS = '১ম বিবেচনা';
export const CAT_2ND_CONS = '২য় বিবেচনা';
export const CAT_SPEC_CONS = 'বিশেষ বিবেচনা';
export const CAT_NOT_PASSED = 'অনুত্তীর্ণ';

export const TIE_BREAKER_RULE =
  'সমান নম্বর (ও ৯ম–১০ম শ্রেণিতে সমান GPA) হলে কম রোল আগে, এবং রোল সমান হলে শাখা ক আগে গণ্য হবে।';

export type StudentCategoryKey =
  | 'merit'
  | 'first_consideration'
  | 'second_consideration'
  | 'special_consideration'
  | 'not_passed'
  | 'pending';

export interface ClassificationSettings {
  minMarks?: number;
  maxFailedSubjects?: number | null;
  isGpaClass?: boolean;
}

export interface RankingSettings extends ClassificationSettings {
  specConsSortMode?: 'marks' | 'failed_then_marks';
  targetSection?: string;
}

export interface StudentClassification {
  category: StudentCategoryKey;
  banglaCategory: string | null;
  isPassed: boolean;
  isExempt: boolean;
  isIncomplete: boolean;
}

export const DEFAULT_LAST_ROLL = 60;

export function parseLastRoll(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const intVal = Math.trunc(num);
  if (intVal < 1 || intVal > 200) return null;
  return intVal;
}

export function parseMaxFailedSubjects(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '' || raw === 'N/A' || raw === 'na') {
    return null;
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const intVal = Math.trunc(num);
  if (intVal < 0 || intVal > 8) return null;
  return intVal;
}

export function roundGpa2(gpa?: number | null): number {
  if (gpa === undefined || gpa === null || Number.isNaN(Number(gpa))) {
    return 0;
  }
  return Math.round(Number(gpa) * 100) / 100;
}

function getRoundedGpaHundredths(gpa?: number | null): number {
  return Math.round(roundGpa2(gpa) * 100);
}

/**
 * Shared tie-breaker rule used everywhere:
 * lower roll number first; equal rolls -> section 'A' (ক) first.
 */
export function compareByRollAndSection(
  a: Pick<Student, 'roll' | 'section'>,
  b: Pick<Student, 'roll' | 'section'>
): number {
  if (a.roll !== b.roll) {
    return a.roll - b.roll;
  }
  const secA = (a.section || 'A').toUpperCase();
  const secB = (b.section || 'A').toUpperCase();
  if (secA === secB) return 0;
  if (secA === 'A') return -1;
  if (secB === 'A') return 1;
  return secA.localeCompare(secB);
}

function hasValidNumber(val: number | undefined | null): val is number {
  return val !== undefined && val !== null && !Number.isNaN(Number(val));
}

/**
 * Single pure classification function used across Data Entry, Results, and compileResults.
 */
export function classifyStudent(
  student: Pick<Student, 'totalMarks' | 'failedSubjects' | 'gpa' | 'exempt' | 'excluded'>,
  settings: ClassificationSettings = {}
): StudentClassification {
  if (student.excluded === true) {
    return {
      category: 'pending',
      banglaCategory: null,
      isPassed: false,
      isExempt: false,
      isIncomplete: false,
    };
  }

  const isExempt = student.exempt === true;
  const hasMarks = hasValidNumber(student.totalMarks);
  const hasFails = hasValidNumber(student.failedSubjects);
  const hasGpa = hasValidNumber(student.gpa);
  const isGpaClass = settings.isGpaClass === true;

  // Exempt student: needs only total marks entered; ignores Min. Marks & max failed filter;
  // counts as passed and is placed in বিশেষ বিবেচনা (after all normal students of that group).
  if (isExempt) {
    if (!hasMarks) {
      return {
        category: 'pending',
        banglaCategory: null,
        isPassed: false,
        isExempt: true,
        isIncomplete: true,
      };
    }
    return {
      category: 'special_consideration',
      banglaCategory: CAT_SPEC_CONS,
      isPassed: true,
      isExempt: true,
      isIncomplete: false,
    };
  }

  // Normal student completeness check
  if (!hasMarks || !hasFails) {
    return {
      category: 'pending',
      banglaCategory: null,
      isPassed: false,
      isExempt: false,
      isIncomplete: true,
    };
  }

  const failedSubjects = Number(student.failedSubjects);

  // Classes 9 and 10: 0 failed subjects without GPA (and not exempt) is incomplete
  if (isGpaClass && failedSubjects === 0 && !hasGpa) {
    return {
      category: 'pending',
      banglaCategory: null,
      isPassed: false,
      isExempt: false,
      isIncomplete: true,
    };
  }

  const totalMarks = Number(student.totalMarks);
  const minMarks = settings.minMarks ?? 0;
  const maxFailed = parseMaxFailedSubjects(settings.maxFailedSubjects);

  // Min. Marks and max failed subjects each apply independently
  if (totalMarks < minMarks) {
    return {
      category: 'not_passed',
      banglaCategory: CAT_NOT_PASSED,
      isPassed: false,
      isExempt: false,
      isIncomplete: false,
    };
  }

  if (maxFailed !== null && failedSubjects > maxFailed) {
    return {
      category: 'not_passed',
      banglaCategory: CAT_NOT_PASSED,
      isPassed: false,
      isExempt: false,
      isIncomplete: false,
    };
  }

  if (failedSubjects === 0) {
    return {
      category: 'merit',
      banglaCategory: CAT_MERIT,
      isPassed: true,
      isExempt: false,
      isIncomplete: false,
    };
  }

  if (failedSubjects === 1) {
    return {
      category: 'first_consideration',
      banglaCategory: CAT_1ST_CONS,
      isPassed: true,
      isExempt: false,
      isIncomplete: false,
    };
  }

  if (failedSubjects === 2) {
    return {
      category: 'second_consideration',
      banglaCategory: CAT_2ND_CONS,
      isPassed: true,
      isExempt: false,
      isIncomplete: false,
    };
  }

  return {
    category: 'special_consideration',
    banglaCategory: CAT_SPEC_CONS,
    isPassed: true,
    isExempt: false,
    isIncomplete: false,
  };
}

function hasAnyStudentData(
  s: Pick<Student, 'totalMarks' | 'failedSubjects' | 'gpa' | 'exempt' | 'excluded'>
): boolean {
  return (
    hasValidNumber(s.totalMarks) ||
    hasValidNumber(s.failedSubjects) ||
    hasValidNumber(s.gpa) ||
    s.exempt === true ||
    s.excluded === true
  );
}

/**
 * Returns sections that have NO student data at all (no marks, failed count, GPA, exempt, or বাদ).
 */
export function getEmptySections(
  students: Student[],
  options?: { targetSection?: string }
): ('A' | 'B')[] {
  const targetSection = options?.targetSection;
  const sectionsToCheck: ('A' | 'B')[] =
    targetSection === 'A'
      ? ['A']
      : targetSection === 'B'
      ? ['B']
      : ['A', 'B'];

  const empty: ('A' | 'B')[] = [];
  for (const sec of sectionsToCheck) {
    const hasData = students.some((s) => s.section === sec && hasAnyStudentData(s));
    if (!hasData) {
      empty.push(sec);
    }
  }
  return empty;
}

/**
 * Formats one-line notices for unused sections (e.g. "খ শাখায় এখনো কোনো এন্ট্রি নেই").
 */
export function formatEmptySectionsNotice(emptySections: ('A' | 'B')[]): string {
  return emptySections
    .map((sec) => `${getBengaliSection(sec)} শাখায় এখনো কোনো এন্ট্রি নেই`)
    .join('। ');
}

/**
 * Returns incomplete/pending students (sorted by roll, then section ক first).
 * - Sections with NO student data at all are skipped (use getEmptySections for their one-line notice).
 * - If শেষ রোল is configured for a section, checks every roll 1..max(lastRoll, highestRollWithData)
 *   including completely blank rolls.
 * - If শেষ রোল is never set (undefined), uses automatic mode (highestRollWithData) for existing rows.
 * - Excluded (বাদ) students are always skipped.
 */
export function getPendingRolls(
  students: Student[],
  settings: ClassificationSettings = {},
  options?: {
    targetSection?: string;
    lastRoll?: number;
    lastRollA?: number;
    lastRollB?: number;
    /** @deprecated Ignored; blank rolls up to শেষ রোল are always checked. */
    onlyPartiallyEntered?: boolean;
  }
): Student[] {
  const targetSection = options?.targetSection;
  const sectionsToCheck: ('A' | 'B')[] =
    targetSection === 'A'
      ? ['A']
      : targetSection === 'B'
      ? ['B']
      : ['A', 'B'];

  const getConfiguredLastRoll = (sec: 'A' | 'B'): number | undefined => {
    const specific = sec === 'A' ? options?.lastRollA : options?.lastRollB;
    const raw = specific ?? options?.lastRoll;
    return raw !== undefined ? (parseLastRoll(raw) ?? undefined) : undefined;
  };

  const pending: Student[] = [];

  for (const sec of sectionsToCheck) {
    const sectionRows = students.filter((s) => s.section === sec);
    const byRoll = new Map<number, Student>();
    let highestRollWithData = 0;

    for (const s of sectionRows) {
      if (!byRoll.has(s.roll)) {
        byRoll.set(s.roll, s);
      }
      if (hasAnyStudentData(s) && s.roll > highestRollWithData) {
        highestRollWithData = s.roll;
      }
    }

    // A section with no student data at all is never listed roll-by-roll.
    if (highestRollWithData === 0) continue;

    const configuredLastRoll = getConfiguredLastRoll(sec);
    const limit = Math.min(200, Math.max(configuredLastRoll ?? 0, highestRollWithData));
    if (limit <= 0) continue;

    if (configuredLastRoll !== undefined) {
      for (let roll = 1; roll <= limit; roll++) {
        const student = byRoll.get(roll) ?? { roll, section: sec };
        if (student.excluded === true) continue;
        if (classifyStudent(student, settings).isIncomplete) {
          pending.push(student);
        }
      }
    } else {
      for (const student of byRoll.values()) {
        if (student.roll < 1 || student.roll > limit) continue;
        if (student.excluded === true) continue;
        if (classifyStudent(student, settings).isIncomplete) {
          pending.push(student);
        }
      }
    }
  }

  return pending.sort(compareByRollAndSection);
}

/**
 * Returns what data is missing for a pending student in Bengali (used in export warnings).
 */
export function getMissingFieldsDescription(
  student: Pick<Student, 'totalMarks' | 'failedSubjects' | 'gpa' | 'exempt'>,
  settings: Pick<ClassificationSettings, 'isGpaClass'> = {}
): string {
  const missing: string[] = [];

  if (!hasValidNumber(student.totalMarks)) {
    missing.push('মোট নম্বর');
  }
  if (student.exempt !== true && !hasValidNumber(student.failedSubjects)) {
    missing.push('ফেইল সংখ্যা');
  }
  if (
    settings.isGpaClass &&
    student.failedSubjects === 0 &&
    student.exempt !== true &&
    !hasValidNumber(student.gpa)
  ) {
    missing.push('জিপিএ');
  }

  return missing.length > 0 ? `${missing.join(' ও ')} বাকি` : 'তথ্য বাকি';
}

/**
 * Formats pending rolls grouped by section for the pre-export warning dialog, e.g.:
 * "ক শাখার রোল ৫৬ (মোট নম্বর ও ফেইল সংখ্যা বাকি), ৭২ (জিপিএ বাকি) এবং খ শাখার রোল ৭৩ (মোট নম্বর ও ফেইল সংখ্যা বাকি) এখনো এন্ট্রি হয়নি।"
 */
export function formatPendingRollsWarning(
  pendingRolls: Pick<Student, 'roll' | 'section' | 'totalMarks' | 'failedSubjects' | 'gpa' | 'exempt'>[],
  settings: Pick<ClassificationSettings, 'isGpaClass'> = {}
): string {
  if (pendingRolls.length === 0) return '';

  const bySection = new Map<string, typeof pendingRolls>();
  for (const s of pendingRolls) {
    const sec = (s.section || 'A').toUpperCase();
    const list = bySection.get(sec);
    if (list) {
      list.push(s);
    } else {
      bySection.set(sec, [s]);
    }
  }

  const sectionOrder = ['A', 'B', ...Array.from(bySection.keys()).filter((k) => k !== 'A' && k !== 'B')];
  const sectionPhrases: string[] = [];

  for (const sec of sectionOrder) {
    const list = bySection.get(sec);
    if (!list || list.length === 0) continue;
    const sorted = [...list].sort((a, b) => a.roll - b.roll);
    const rollDescriptions = sorted.map(
      (s) => `${toBengaliNum(s.roll)} (${getMissingFieldsDescription(s, settings)})`
    );
    sectionPhrases.push(
      `${getBengaliSection(sec)} শাখার রোল ${rollDescriptions.join(', ')}`
    );
  }

  if (sectionPhrases.length === 0) return '';
  return `${sectionPhrases.join(' এবং ')} এখনো এন্ট্রি হয়নি।`;
}

/**
 * Formats an incomplete student's pending-roll display message.
 */
export function formatPendingRollMessage(
  student: Pick<Student, 'roll' | 'section' | 'totalMarks' | 'failedSubjects' | 'gpa' | 'exempt'>,
  settings: Pick<ClassificationSettings, 'isGpaClass'> = {}
): string {
  const label = `${getBengaliSection(student.section)}-${toBengaliNum(student.roll)}`;
  const missing: string[] = [];

  if (!hasValidNumber(student.totalMarks)) {
    missing.push('নম্বর');
  }
  if (student.exempt !== true && !hasValidNumber(student.failedSubjects)) {
    missing.push('ফেইল');
  }
  if (
    settings.isGpaClass &&
    student.failedSubjects === 0 &&
    student.exempt !== true &&
    !hasValidNumber(student.gpa)
  ) {
    missing.push('GPA');
  }

  if (missing.length > 0) {
    return `${label} (${missing.join(' ও ')} বাকি)`;
  }
  return label;
}

/**
 * Pure shared ranking & categorization function used by both compileResults and DataEntryView.
 * Final order: মেধাতালিকা, ১ম, ২য়, বিশেষ (normal), বিশেষ (exempt), অনুত্তীর্ণ.
 */
export function rankAndClassifyStudents(
  students: Student[],
  settings: RankingSettings = {}
): Student[] {
  const isGpaClass = settings.isGpaClass === true;
  const specConsSortMode = settings.specConsSortMode || 'marks';
  const targetSection = settings.targetSection;

  const merit: Student[] = [];
  const cons1st: Student[] = [];
  const cons2nd: Student[] = [];
  const specConsNormal: Student[] = [];
  const specConsExempt: Student[] = [];
  const notPassed: Student[] = [];

  for (const s of students) {
    if (targetSection && s.section !== targetSection) continue;
    if (s.excluded === true) continue;
    const cls = classifyStudent(s, settings);
    if (cls.isIncomplete || !cls.banglaCategory) continue;

    switch (cls.category) {
      case 'merit':
        merit.push(s);
        break;
      case 'first_consideration':
        cons1st.push(s);
        break;
      case 'second_consideration':
        cons2nd.push(s);
        break;
      case 'special_consideration':
        if (cls.isExempt) {
          specConsExempt.push(s);
        } else {
          specConsNormal.push(s);
        }
        break;
      case 'not_passed':
        notPassed.push(s);
        break;
    }
  }

  const sortByMarksDesc = (a: Student, b: Student): number => {
    const marksDiff = (b.totalMarks ?? 0) - (a.totalMarks ?? 0);
    if (marksDiff !== 0) return marksDiff;
    return compareByRollAndSection(a, b);
  };

  if (isGpaClass) {
    merit.sort((a, b) => {
      const gpaA = getRoundedGpaHundredths(a.gpa);
      const gpaB = getRoundedGpaHundredths(b.gpa);
      if (gpaB !== gpaA) {
        return gpaB - gpaA;
      }
      return sortByMarksDesc(a, b);
    });
  } else {
    merit.sort(sortByMarksDesc);
  }

  cons1st.sort(sortByMarksDesc);
  cons2nd.sort(sortByMarksDesc);
  notPassed.sort(sortByMarksDesc);

  if (specConsSortMode === 'failed_then_marks') {
    specConsNormal.sort((a, b) => {
      const aFailed = a.failedSubjects ?? 0;
      const bFailed = b.failedSubjects ?? 0;
      if (aFailed !== bFailed) {
        return aFailed - bFailed;
      }
      return sortByMarksDesc(a, b);
    });
  } else {
    specConsNormal.sort(sortByMarksDesc);
  }

  // Exempt students: sorted by total marks (highest first), then tie-break (roll asc, section ক first)
  specConsExempt.sort(sortByMarksDesc);

  const assignCat = (arr: Student[], cat: string) =>
    arr.map((s) => ({ ...s, category: cat }));

  const compiledList = [
    ...assignCat(merit, CAT_MERIT),
    ...assignCat(cons1st, CAT_1ST_CONS),
    ...assignCat(cons2nd, CAT_2ND_CONS),
    ...assignCat(specConsNormal, CAT_SPEC_CONS),
    ...assignCat(specConsExempt, CAT_SPEC_CONS),
    ...assignCat(notPassed, CAT_NOT_PASSED),
  ];

  compiledList.forEach((s, index) => {
    s.newRoll = index + 1;
  });

  return compiledList;
}

export async function compileResults(
  minimumMarks: number = 0,
  specConsSortMode: 'marks' | 'failed_then_marks' = 'marks',
  targetSection?: string,
  isGpaClass: boolean = false,
  maxFailedSubjects: number | null = null
) {
  const allStudents = await db.students.toArray();
  const settings: RankingSettings = {
    minMarks: minimumMarks,
    maxFailedSubjects,
    specConsSortMode,
    targetSection,
    isGpaClass,
  };

  const compiledList = rankAndClassifyStudents(allStudents, settings);
  const compiledIds = new Set(
    compiledList.map((s) => s.id).filter((id): id is number => id !== undefined)
  );

  // Update DB in a transaction
  await db.transaction('rw', db.students, async () => {
    for (const s of compiledList) {
      if (s.id) {
        await db.students.update(s.id, {
          newRoll: s.newRoll,
          category: s.category,
        });
      }
    }

    // Clear stale newRoll/category on incomplete or out-of-scope students in active scope
    for (const row of allStudents) {
      if (targetSection && row.section !== targetSection) continue;
      if (
        row.id &&
        !compiledIds.has(row.id) &&
        (row.newRoll !== undefined || row.category !== undefined)
      ) {
        await db.students.update(row.id, {
          newRoll: undefined,
          category: undefined,
        });
      }
    }
  });

  return compiledList;
}
