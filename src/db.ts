import Dexie, { type EntityTable } from 'dexie';

export interface Student {
  id?: number;
  roll: number;
  name: string;
  section: string;
  totalMarks?: number;
  failedSubjects?: number;
  gpa?: number;
  newRoll?: number;
  category?: string;
  dirty?: boolean;
}

export const db = new Dexie('SchoolResultDB') as Dexie & {
  students: EntityTable<Student, 'id'>;
};

db.version(2).stores({
  students: '++id, roll, name, section, totalMarks, failedSubjects, newRoll, category'
});

let isInitializing = false;

export async function initializeDatabase() {
  if (isInitializing) return;
  isInitializing = true;
  
  try {
    const count = await db.students.count();
    
    if (count === 0) {
      const initialStudents: Student[] = [];
      for (const section of ['A', 'B']) {
        for (let roll = 1; roll <= 200; roll++) {
          initialStudents.push({ roll, name: '', section, dirty: false });
        }
      }
      await db.students.bulkAdd(initialStudents);
    } else if (count > 400) {
      // Automatic cleanup if duplicates were already created due to strict-mode double mount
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
  } finally {
    isInitializing = false;
  }
}

export async function resetDatabase() {
  await db.students.clear();
  await initializeDatabase();
}

/**
 * Resets all 200 student rows of a single section ('A' or 'B') back to blank pending state
 * without touching the other section.
 */
export async function resetSectionDatabase(section: 'A' | 'B') {
  await db.transaction('rw', db.students, async () => {
    const sectionRows = await db.students.where('section').equals(section).toArray();
    if (sectionRows.length === 200) {
      await Promise.all(
        sectionRows.map((row) =>
          row.id
            ? db.students.update(row.id, {
                name: '',
                totalMarks: undefined,
                failedSubjects: undefined,
                gpa: undefined,
                newRoll: undefined,
                category: undefined,
                dirty: false,
              })
            : Promise.resolve()
        )
      );
    } else {
      const ids = sectionRows.map((r) => r.id).filter((id): id is number => id !== undefined);
      if (ids.length > 0) {
        await db.students.bulkDelete(ids);
      }
      const freshRows: Student[] = [];
      for (let roll = 1; roll <= 200; roll++) {
        freshRows.push({ roll, name: '', section, dirty: false });
      }
      await db.students.bulkAdd(freshRows);
    }
  });
}

/**
 * Checks whether a student record has any teacher-entered data (marks, failedSubjects, gpa, or name).
 */
export function isStudentRecordNonEmpty(s: Student): boolean {
  const hasMarks = s.totalMarks !== undefined && s.totalMarks !== null && !isNaN(s.totalMarks);
  const hasFailed = s.failedSubjects !== undefined && s.failedSubjects !== null && !isNaN(s.failedSubjects);
  const hasGpa = s.gpa !== undefined && s.gpa !== null && !isNaN(s.gpa);
  const hasName = typeof s.name === 'string' && s.name.trim() !== '';
  return hasMarks || hasFailed || hasGpa || hasName;
}

/**
 * Counts how many non-empty student records exist locally in a given section.
 */
export async function countNonEmptyStudentsInSection(section: 'A' | 'B'): Promise<number> {
  const rows = await db.students.where('section').equals(section).toArray();
  return rows.filter(isStudentRecordNonEmpty).length;
}
