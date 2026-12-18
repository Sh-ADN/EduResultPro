const englishToBengaliMap: Record<string, string> = {
  '0': '০',
  '1': '১',
  '2': '২',
  '3': '৩',
  '4': '৪',
  '5': '৫',
  '6': '৬',
  '7': '৭',
  '8': '৮',
  '9': '৯',
};

export function toBengaliNum(num: number | string | undefined | null): string {
  if (num === undefined || num === null) return '-';
  const strNum = String(num);
  return strNum.replace(/\d/g, (d) => englishToBengaliMap[d]);
}

const bengaliToEnglishMap: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function toAsciiDigits(str: string): string {
  return str.replace(/[০-৯]/g, (d) => bengaliToEnglishMap[d]);
}

export function getDefaultExamYear(): string {
  return toBengaliNum(new Date().getFullYear());
}

export const DEFAULT_COMBINED_SECTION_NAME = '(ক+খ)';

export function sanitizeSharedSectionName(raw?: string | null): string {
  if (typeof raw !== 'string') return DEFAULT_COMBINED_SECTION_NAME;
  const trimmed = raw.trim();
  if (
    trimmed === '' ||
    trimmed === "শাখা 'ক'" ||
    trimmed === "শাখা 'খ'" ||
    trimmed === 'শাখা ক' ||
    trimmed === 'শাখা খ'
  ) {
    return DEFAULT_COMBINED_SECTION_NAME;
  }
  return raw;
}

export function getPrintedSectionLabel(
  className: string,
  class10Section: 'A' | 'B',
  sharedSectionName?: string | null
): string {
  if (className === '১০ম') {
    return class10Section === 'B' ? "শাখা 'খ'" : "শাখা 'ক'";
  }
  return sanitizeSharedSectionName(sharedSectionName);
}

const sectionMap: Record<string, string> = {
  'A': 'ক',
  'B': 'খ',
  'C': 'গ',
  'D': 'ঘ',
  'a': 'ক',
  'b': 'খ',
  'c': 'গ',
  'd': 'ঘ',
};

export function getBengaliSection(section: string): string {
  return sectionMap[section] || section;
}

export function formatStudentRoll(roll: number, section: string, hideSection: boolean = false): string {
  const rollStr = roll < 10 ? `0${roll}` : `${roll}`;
  if (hideSection) {
    return toBengaliNum(rollStr);
  }
  return `${toBengaliNum(rollStr)}${getBengaliSection(section)}`;
}

export function formatOldRoll(roll: number, section: string): string {
  return formatStudentRoll(roll, section, false);
}

export function getGpaGrade(gpa?: number, failedSubjects?: number): string {
  if (failedSubjects !== undefined && failedSubjects > 0) {
    return 'F';
  }
  if (gpa === undefined || gpa === null || isNaN(gpa)) {
    return '-';
  }
  const roundedGpa = Math.round(Number(gpa) * 100) / 100;
  if (roundedGpa >= 5.0) return 'A+';
  if (roundedGpa >= 4.0) return 'A';
  if (roundedGpa >= 3.5) return 'A-';
  if (roundedGpa >= 3.0) return 'B';
  if (roundedGpa >= 2.0) return 'C';
  if (roundedGpa >= 1.0) return 'D';
  return 'F';
}

export function formatGpaDisplay(gpa?: number, failedSubjects?: number): string {
  if (failedSubjects !== undefined && failedSubjects > 0) {
    return '০.০০ (F)';
  }
  if (gpa === undefined || gpa === null || isNaN(gpa)) {
    return '-';
  }
  const formatted = Number(gpa).toFixed(2);
  const grade = getGpaGrade(gpa, failedSubjects);
  return `${toBengaliNum(formatted)} (${grade})`;
}
