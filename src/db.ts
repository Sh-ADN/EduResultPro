import Dexie, { type EntityTable } from 'dexie';

export interface Student {
  id?: number;
  roll: number;
  section: string;
  totalMarks?: number;
  failedSubjects?: number;
  gpa?: number;
  newRoll?: number;
  category?: string;
  dirty?: boolean;
  excluded?: boolean;
  exempt?: boolean;
  updatedAt?: string;
}

export type ChangeLogField =
  | 'totalMarks'
  | 'failedSubjects'
  | 'gpa'
  | 'excluded'
  | 'exempt';

export type ChangeLogValue = number | boolean | null;

export interface ChangeLogEntry {
  id?: number;
  time: string;
  section: 'A' | 'B';
  roll: number;
  field: ChangeLogField;
  oldValue: ChangeLogValue;
  newValue: ChangeLogValue;
}

export interface SnapshotSettings {
  minMarks: number;
  maxFailedSubjects?: number | null;
  specConsSortMode: 'marks' | 'failed_then_marks';
  examType: string;
  examYear: string;
  className: string;
  sectionName: string;
  class10Section: 'A' | 'B';
  teacher1: string;
  teacher2: string;
}

export interface Snapshot {
  id?: number;
  name: string;
  className: string;
  examType: string;
  examYear: string;
  scope: 'BOTH' | 'A' | 'B';
  studentCount: number;
  createdAt: string;
  students: Student[];
  settings: SnapshotSettings;
  topStudentNames: Record<string, string>;
}

export const db = new Dexie('SchoolResultDB') as Dexie & {
  students: EntityTable<Student, 'id'>;
  snapshots: EntityTable<Snapshot, 'id'>;
  changeLog: EntityTable<ChangeLogEntry, 'id'>;
};

db.version(2).stores({
  students: '++id, roll, name, section, totalMarks, failedSubjects, newRoll, category'
});

db.version(3)
  .stores({
    students: '++id, roll, name, section, totalMarks, failedSubjects, newRoll, category',
    snapshots: '++id, name, className, examType, examYear, scope, createdAt',
  })
  .upgrade(() => {
    // Keep all existing student rows intact during schema upgrade from v2 to v3
  });

db.version(4)
  .stores({
    students: '++id, [section+roll], roll, name, section, totalMarks, failedSubjects, newRoll, category',
    snapshots: '++id, name, className, examType, examYear, scope, createdAt',
  })
  .upgrade(() => {
    // Keep all existing student rows and snapshots intact when adding [section+roll] index
  });

db.version(5)
  .stores({
    students: '++id, [section+roll], roll, name, section, totalMarks, failedSubjects, newRoll, category',
    snapshots: '++id, name, className, examType, examYear, scope, createdAt',
    changeLog: '++id, time, [section+roll], field',
  })
  .upgrade(() => {
    // Keep all existing student rows and snapshots intact when adding local-only changeLog
  });

let initPromise: Promise<void> | null = null;
const LEGACY_EPOCH_ISO = new Date(0).toISOString();

export async function initializeDatabase(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = db
    .transaction('rw', db.students, async () => {
      const count = await db.students.count();

      if (count === 0) {
        const initialStudents: Student[] = [];
        for (const section of ['A', 'B']) {
          for (let roll = 1; roll <= 200; roll++) {
            initialStudents.push({
              roll,
              section,
              dirty: false,
              updatedAt: LEGACY_EPOCH_ISO,
            });
          }
        }
        await db.students.bulkAdd(initialStudents);
      } else if (count > 400) {
        // Automatic cleanup safety net if duplicates ever existed
        const allStudents = await db.students.toArray();
        const seen = new Set<string>();
        const toDelete: number[] = [];

        for (const s of allStudents) {
          const key = `${s.section}-${s.roll}`;
          if (seen.has(key)) {
            if (s.id) toDelete.push(s.id);
          } else {
            seen.add(key);
          }
        }

        if (toDelete.length > 0) {
          await db.students.bulkDelete(toDelete);
        }
      }

      // Ensure every student record has a local-only updatedAt timestamp if none exists
      const missingTimestampRows = await db.students.filter((s) => !s.updatedAt).toArray();
      for (const row of missingTimestampRows) {
        if (row.id !== undefined) {
          await db.students.update(row.id, { updatedAt: LEGACY_EPOCH_ISO });
        }
      }
    })
    .finally(() => {
      initPromise = null;
    });

  return initPromise;
}

export async function resetDatabase() {
  await db.students.clear();
  await db.changeLog.clear();
  await initializeDatabase();
}

/**
 * Resets all 200 student rows of a single section ('A' or 'B') back to blank pending state
 * without touching the other section.
 * When `markClearedAsDirty` is true, rows that previously contained teacher-entered data
 * keep `dirty: true` until cloud reset confirmation succeeds.
 */
export async function resetSectionDatabase(
  section: 'A' | 'B',
  options?: { markClearedAsDirty?: boolean }
) {
  const markClearedAsDirty = options?.markClearedAsDirty === true;
  const resetTs = markClearedAsDirty ? new Date().toISOString() : LEGACY_EPOCH_ISO;

  await db.transaction('rw', db.students, async () => {
    const sectionRows = await db.students.where('section').equals(section).toArray();
    if (sectionRows.length === 200) {
      await Promise.all(
        sectionRows.map((row) => {
          if (!row.id) return Promise.resolve();
          const shouldStayDirty =
            markClearedAsDirty && (isStudentRecordNonEmpty(row) || row.dirty === true);
          return db.students.update(row.id, {
            totalMarks: undefined,
            failedSubjects: undefined,
            gpa: undefined,
            newRoll: undefined,
            category: undefined,
            excluded: undefined,
            exempt: undefined,
            dirty: shouldStayDirty,
            updatedAt: shouldStayDirty ? resetTs : LEGACY_EPOCH_ISO,
          });
        })
      );
    } else {
      const hadDataRolls = new Set<number>();
      if (markClearedAsDirty) {
        for (const row of sectionRows) {
          if (isStudentRecordNonEmpty(row) || row.dirty === true) {
            hadDataRolls.add(row.roll);
          }
        }
      }
      const ids = sectionRows.map((r) => r.id).filter((id): id is number => id !== undefined);
      if (ids.length > 0) {
        await db.students.bulkDelete(ids);
      }
      const freshRows: Student[] = [];
      for (let roll = 1; roll <= 200; roll++) {
        const shouldStayDirty = markClearedAsDirty && hadDataRolls.has(roll);
        freshRows.push({
          roll,
          section,
          dirty: shouldStayDirty,
          updatedAt: shouldStayDirty ? resetTs : LEGACY_EPOCH_ISO,
        });
      }
      await db.students.bulkAdd(freshRows);
    }
  });
}

/**
 * Checks whether a student record has any teacher-entered data (marks, failedSubjects, gpa, or flags).
 */
export function isStudentRecordNonEmpty(s: Student): boolean {
  const hasMarks = s.totalMarks !== undefined && s.totalMarks !== null && !isNaN(s.totalMarks);
  const hasFailed = s.failedSubjects !== undefined && s.failedSubjects !== null && !isNaN(s.failedSubjects);
  const hasGpa = s.gpa !== undefined && s.gpa !== null && !isNaN(s.gpa);
  const hasFlags = s.excluded === true || s.exempt === true;
  return hasMarks || hasFailed || hasGpa || hasFlags;
}

/**
 * Returns true if any student in the active scope has entered marks/data.
 */
export async function hasAnyStudentMarks(mySection?: 'A' | 'B' | null): Promise<boolean> {
  const rows =
    mySection === 'A' || mySection === 'B'
      ? await db.students.where('section').equals(mySection).toArray()
      : await db.students.toArray();
  return rows.some(isStudentRecordNonEmpty);
}

/**
 * Counts how many non-empty student records exist locally in a given section.
 */
export async function countNonEmptyStudentsInSection(section: 'A' | 'B'): Promise<number> {
  const rows = await db.students.where('section').equals(section).toArray();
  return rows.filter(isStudentRecordNonEmpty).length;
}
