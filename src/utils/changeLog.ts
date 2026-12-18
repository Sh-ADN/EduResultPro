import {
  db,
  type ChangeLogEntry,
  type ChangeLogField,
  type ChangeLogValue,
  type Student,
} from '../db';
import {
  GPA_DECIMAL_PLACES,
  MAX_GPA,
  MAX_TOTAL_MARKS,
  MIN_GPA,
  MIN_TOTAL_MARKS,
} from '../constants/limits';
import { syncSingleStudentToCloud } from '../services/syncService';
import { getBengaliSection, toBengaliNum } from './bengali';

export const MAX_CHANGE_LOG_ENTRIES = 200;

const TRACKED_FIELDS: ChangeLogField[] = [
  'totalMarks',
  'failedSubjects',
  'gpa',
  'excluded',
  'exempt',
];

export function normalizeFieldValue(
  field: ChangeLogField,
  value: unknown
): ChangeLogValue {
  if (field === 'excluded' || field === 'exempt') {
    return value === true;
  }
  if (value === undefined || value === null) {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  if (field === 'gpa') {
    return Number(num.toFixed(GPA_DECIMAL_PLACES));
  }
  return Math.trunc(num);
}

function validateUpdatedField(
  field: ChangeLogField,
  rawValue: unknown
): number | boolean | undefined {
  if (field === 'totalMarks') {
    if (rawValue === undefined || rawValue === null) return undefined;
    const num = Number(rawValue);
    if (
      !Number.isSafeInteger(num) ||
      num < MIN_TOTAL_MARKS ||
      num > MAX_TOTAL_MARKS
    ) {
      throw new Error(
        `${toBengaliNum(MIN_TOTAL_MARKS)}–${toBengaliNum(MAX_TOTAL_MARKS)} এর মধ্যে পূর্ণ সংখ্যা হতে হবে।`
      );
    }
    return num;
  }

  if (field === 'failedSubjects') {
    if (rawValue === undefined || rawValue === null) return undefined;
    const num = Number(rawValue);
    if (!Number.isSafeInteger(num) || num < 0 || num > 9) {
      throw new Error('ফেইল বিষয়ের সংখ্যা ০ থেকে ৯ এর মধ্যে হতে হবে।');
    }
    return num;
  }

  if (field === 'gpa') {
    if (rawValue === undefined || rawValue === null) return undefined;
    const num = Number(rawValue);
    if (!Number.isFinite(num) || num < MIN_GPA || num > MAX_GPA) {
      throw new Error(
        `${toBengaliNum(MIN_GPA)}–${toBengaliNum(MAX_GPA)} এর মধ্যে জিপিএ হতে হবে।`
      );
    }
    return Number(num.toFixed(GPA_DECIMAL_PLACES));
  }

  return rawValue === true ? true : undefined;
}

/**
 * Normal local save path used by StudentRow AND by "পূর্বাবস্থায়" (Undo):
 * validates updated fields, marks dirty=true + updatedAt, appends changeLog entries,
 * prunes changeLog to latest 200 entries, and triggers single-student cloud sync.
 */
export async function saveStudentEditsWithChangeLog(params: {
  section: 'A' | 'B';
  roll: number;
  updates: Partial<Student>;
}): Promise<{ changed: boolean }> {
  const { section, roll, updates } = params;

  const validatedUpdates: Partial<Student> = {};
  const touchedFields: ChangeLogField[] = [];

  for (const field of TRACKED_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(updates, field)) {
      const validated = validateUpdatedField(field, updates[field]);
      (validatedUpdates as Record<string, unknown>)[field] = validated;
      touchedFields.push(field);
    }
  }

  if (touchedFields.length === 0) {
    return { changed: false };
  }

  const now = new Date().toISOString();
  let didUpdate = false;

  await db.transaction('rw', [db.students, db.changeLog], async () => {
    const existing = await db.students
      .where('[section+roll]')
      .equals([section, roll])
      .first();

    if (!existing || existing.id === undefined) {
      return;
    }

    const logEntries: Omit<ChangeLogEntry, 'id'>[] = [];
    for (const field of touchedFields) {
      const oldVal = normalizeFieldValue(field, existing[field]);
      const newVal = normalizeFieldValue(field, validatedUpdates[field]);
      if (oldVal !== newVal) {
        logEntries.push({
          time: now,
          section,
          roll,
          field,
          oldValue: oldVal,
          newValue: newVal,
        });
      }
    }

    if (logEntries.length === 0) {
      return;
    }

    await db.students.update(existing.id, {
      ...validatedUpdates,
      dirty: true,
      updatedAt: now,
    });
    didUpdate = true;

    for (const entry of logEntries) {
      await db.changeLog.add(entry);
    }

    const totalCount = await db.changeLog.count();
    if (totalCount > MAX_CHANGE_LOG_ENTRIES) {
      const excess = totalCount - MAX_CHANGE_LOG_ENTRIES;
      const oldestKeys = await db.changeLog.orderBy('id').limit(excess).primaryKeys();
      if (oldestKeys.length > 0) {
        await db.changeLog.bulkDelete(oldestKeys);
      }
    }
  });

  if (didUpdate) {
    syncSingleStudentToCloud(section, roll);
  }

  return { changed: didUpdate };
}

export async function clearChangeLog(): Promise<void> {
  await db.changeLog.clear();
}

export function getChangeLogFieldLabel(field: ChangeLogField): string {
  switch (field) {
    case 'totalMarks':
      return 'মোট নম্বর';
    case 'failedSubjects':
      return 'ফেইল বিষয়';
    case 'gpa':
      return 'জিপিএ';
    case 'excluded':
      return 'বাদ';
    case 'exempt':
      return 'বিশেষ ছাড়';
  }
}

export function formatChangeLogValue(
  field: ChangeLogField,
  value: ChangeLogValue
): string {
  if (field === 'excluded' || field === 'exempt') {
    return value === true ? 'হ্যাঁ' : 'না';
  }
  if (value === null || value === undefined || typeof value === 'boolean') {
    return 'নেই';
  }
  if (field === 'gpa') {
    return toBengaliNum(Number(value).toFixed(GPA_DECIMAL_PLACES));
  }
  return toBengaliNum(value);
}

export function formatChangeLogEntryDescription(entry: ChangeLogEntry): string {
  const rollLabel = `${getBengaliSection(entry.section)}-${toBengaliNum(entry.roll)}`;
  const fieldLabel = getChangeLogFieldLabel(entry.field);
  const oldStr = formatChangeLogValue(entry.field, entry.oldValue);
  const newStr = formatChangeLogValue(entry.field, entry.newValue);
  return `${rollLabel}: ${fieldLabel} ${oldStr} → ${newStr}`;
}

export function formatChangeLogTime(isoTime: string): string {
  const date = new Date(isoTime);
  if (Number.isNaN(date.getTime())) return isoTime;
  try {
    return new Intl.DateTimeFormat('bn-BD', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}
