import { db, type Student } from '../db';

export const CAT_MERIT = 'মেধাতালিকা';
export const CAT_1ST_CONS = '১ম বিবেচনা';
export const CAT_2ND_CONS = '২য় বিবেচনা';
export const CAT_SPEC_CONS = 'বিশেষ বিবেচনা';
export const CAT_NOT_PASSED = 'অনুত্তীর্ণ';

export async function compileResults(
  minimumMarks: number = 0,
  specConsSortMode: 'marks' | 'failed_then_marks' = 'marks',
  targetSection?: string,
  isGpaClass: boolean = false
) {
  const allStudents = await db.students.toArray();

  // Filter out students who haven't been entered yet (no marks)
  // If targetSection is specified (e.g. for Class 10 'A' or 'B'), filter by section
  const validStudents = allStudents.filter(
    (s) =>
      s.totalMarks !== undefined &&
      s.failedSubjects !== undefined &&
      (!targetSection || s.section === targetSection)
  );

  // Separate into categories
  const merit: Student[] = [];
  const cons1st: Student[] = [];
  const cons2nd: Student[] = [];
  const specCons: Student[] = [];
  const notPassed: Student[] = [];

  for (const s of validStudents) {
    if ((s.totalMarks || 0) < minimumMarks) {
      notPassed.push(s);
    } else if (s.failedSubjects === 0) {
      merit.push(s);
    } else if (s.failedSubjects === 1) {
      cons1st.push(s);
    } else if (s.failedSubjects === 2) {
      cons2nd.push(s);
    } else if (s.failedSubjects !== undefined && s.failedSubjects >= 3) {
      specCons.push(s);
    }
  }

  // Sort MERIT:
  // For Class 9 & 10: students with 0 failed subjects are ranked against GPA first, then total numbers
  if (isGpaClass) {
    merit.sort((a, b) => {
      const gpaA = a.gpa ?? 0;
      const gpaB = b.gpa ?? 0;
      if (gpaB !== gpaA) {
        return gpaB - gpaA;
      }
      const marksDiff = (b.totalMarks || 0) - (a.totalMarks || 0);
      if (marksDiff !== 0) return marksDiff;
      return a.roll - b.roll;
    });
  } else {
    // For Class 6, 7 & 8: rank purely by Total Marks descending
    merit.sort((a, b) => (b.totalMarks || 0) - (a.totalMarks || 0));
  }

  // Sort others by Marks desc
  const sortByMarks = (a: Student, b: Student) => (b.totalMarks || 0) - (a.totalMarks || 0);
  
  cons1st.sort(sortByMarks);
  cons2nd.sort(sortByMarks);
  notPassed.sort(sortByMarks);

  // Apply Special Consideration Sort Mode
  if (specConsSortMode === 'failed_then_marks') {
    specCons.sort((a, b) => {
      const aFailed = a.failedSubjects || 0;
      const bFailed = b.failedSubjects || 0;
      if (aFailed !== bFailed) {
        return aFailed - bFailed; // Ascending: lower failed count is better
      }
      return (b.totalMarks || 0) - (a.totalMarks || 0); // Then descending marks
    });
  } else {
    specCons.sort(sortByMarks);
  }

  // Assign categories and combine
  const assignCat = (arr: Student[], cat: string) => {
    return arr.map(s => ({ ...s, category: cat }));
  };

  const compiledList = [
    ...assignCat(merit, CAT_MERIT),
    ...assignCat(cons1st, CAT_1ST_CONS),
    ...assignCat(cons2nd, CAT_2ND_CONS),
    ...assignCat(specCons, CAT_SPEC_CONS),
    ...assignCat(notPassed, CAT_NOT_PASSED),
  ];

  // Assign new rolls
  compiledList.forEach((s, index) => {
    s.newRoll = index + 1;
  });

  // Update DB in a transaction
  await db.transaction('rw', db.students, async () => {
    // Only update the compiled ones, leaving others alone or we update all.
    // We update all valid students with their new info.
    for (const s of compiledList) {
      if (s.id) {
        await db.students.update(s.id, {
          newRoll: s.newRoll,
          category: s.category
        });
      }
    }
  });

  return compiledList;
}
