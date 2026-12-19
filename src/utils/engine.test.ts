import { describe, it, expect } from 'vitest';
import type { Student } from '../db';
import {
  CAT_1ST_CONS,
  CAT_MERIT,
  CAT_NOT_PASSED,
  CAT_SPEC_CONS,
  classifyStudent,
  formatEmptySectionsNotice,
  formatPendingRollMessage,
  getEmptySections,
  getPendingRolls,
  rankAndClassifyStudents,
} from './engine';
import { formatGpaDisplay, getGpaGrade } from './bengali';

function makeStudent(overrides: Partial<Student> & { roll: number; section: 'A' | 'B' }): Student {
  return {
    ...overrides,
  };
}

describe('EduResult Pro ranking, classification, and GPA rules', () => {
  it('orders equal-marks ties A5, B2, A1 as A1, B2, A5', () => {
    const students: Student[] = [
      makeStudent({ roll: 5, section: 'A', totalMarks: 800, failedSubjects: 0 }),
      makeStudent({ roll: 2, section: 'B', totalMarks: 800, failedSubjects: 0 }),
      makeStudent({ roll: 1, section: 'A', totalMarks: 800, failedSubjects: 0 }),
    ];

    const ranked = rankAndClassifyStudents(students, { isGpaClass: false });
    expect(ranked.map((s) => `${s.section}${s.roll}`)).toEqual(['A1', 'B2', 'A5']);
    expect(ranked.map((s) => s.newRoll)).toEqual([1, 2, 3]);
  });

  it('breaks equal-marks and equal-roll ties with section A before section B', () => {
    const students: Student[] = [
      makeStudent({ roll: 4, section: 'B', totalMarks: 750, failedSubjects: 0 }),
      makeStudent({ roll: 4, section: 'A', totalMarks: 750, failedSubjects: 0 }),
    ];

    const ranked = rankAndClassifyStudents(students, { isGpaClass: false });
    expect(ranked.map((s) => `${s.section}${s.roll}`)).toEqual(['A4', 'B4']);
  });

  it('treats blank GPA as incomplete when failedSubjects is 0 in Class 9-10', () => {
    const cls = classifyStudent(
      { totalMarks: 850, failedSubjects: 0, gpa: undefined, exempt: false },
      { isGpaClass: true }
    );
    expect(cls.category).toBe('pending');
    expect(cls.isIncomplete).toBe(true);

    const students = [
      makeStudent({ roll: 3, section: 'A', totalMarks: 850, failedSubjects: 0 }),
    ];
    expect(rankAndClassifyStudents(students, { isGpaClass: true })).toEqual([]);
    expect(
      getPendingRolls(students, { isGpaClass: true }, { onlyPartiallyEntered: true }).map(
        (s) => `${s.section}${s.roll}`
      )
    ).toEqual(['A3']);
  });

  it('does not require GPA in Class 6-8 when failedSubjects is 0', () => {
    const cls = classifyStudent(
      { totalMarks: 850, failedSubjects: 0, gpa: undefined },
      { isGpaClass: false }
    );
    expect(cls.category).toBe('merit');
    expect(cls.isIncomplete).toBe(false);
  });

  it('applies Min. Marks boundary accurately (399 vs 400 when minMarks is 400)', () => {
    const below = classifyStudent(
      { totalMarks: 399, failedSubjects: 0 },
      { minMarks: 400, isGpaClass: false }
    );
    const atMin = classifyStudent(
      { totalMarks: 400, failedSubjects: 0 },
      { minMarks: 400, isGpaClass: false }
    );

    expect(below.category).toBe('not_passed');
    expect(below.banglaCategory).toBe(CAT_NOT_PASSED);
    expect(atMin.category).toBe('merit');
    expect(atMin.banglaCategory).toBe(CAT_MERIT);
  });

  it('applies max failed subjects N/A vs 3 independently', () => {
    const fourFailsWithNA = classifyStudent(
      { totalMarks: 500, failedSubjects: 4 },
      { minMarks: 400, maxFailedSubjects: null, isGpaClass: false }
    );
    expect(fourFailsWithNA.category).toBe('special_consideration');
    expect(fourFailsWithNA.banglaCategory).toBe(CAT_SPEC_CONS);

    const threeFailsWithLimit3 = classifyStudent(
      { totalMarks: 500, failedSubjects: 3 },
      { minMarks: 400, maxFailedSubjects: 3, isGpaClass: false }
    );
    const fourFailsWithLimit3 = classifyStudent(
      { totalMarks: 500, failedSubjects: 4 },
      { minMarks: 400, maxFailedSubjects: 3, isGpaClass: false }
    );

    expect(threeFailsWithLimit3.category).toBe('special_consideration');
    expect(fourFailsWithLimit3.category).toBe('not_passed');
  });

  it('allows exempt students to pass regardless of Min. Marks or max failed limit', () => {
    const cls = classifyStudent(
      { totalMarks: 210, failedSubjects: 7, exempt: true },
      { minMarks: 400, maxFailedSubjects: 2, isGpaClass: true }
    );

    expect(cls.isPassed).toBe(true);
    expect(cls.isExempt).toBe(true);
    expect(cls.category).toBe('special_consideration');
    expect(cls.banglaCategory).toBe(CAT_SPEC_CONS);
  });

  it('places exempt students after all normal students in বিশেষ বিবেচনা regardless of higher marks', () => {
    const students: Student[] = [
      makeStudent({ roll: 1, section: 'A', totalMarks: 950, failedSubjects: 4, exempt: true }),
      makeStudent({ roll: 2, section: 'A', totalMarks: 520, failedSubjects: 4 }),
      makeStudent({ roll: 3, section: 'B', totalMarks: 610, failedSubjects: 3 }),
      makeStudent({ roll: 4, section: 'B', totalMarks: 300, failedSubjects: 6, exempt: true }),
      makeStudent({ roll: 5, section: 'A', totalMarks: 700, failedSubjects: 1 }),
    ];

    const ranked = rankAndClassifyStudents(students, { minMarks: 400, isGpaClass: false });
    expect(ranked.map((s) => `${s.section}${s.roll}`)).toEqual(['A5', 'B3', 'A2', 'A1', 'B4']);
    expect(ranked[0].category).toBe(CAT_1ST_CONS);
    expect(ranked.slice(1).every((s) => s.category === CAT_SPEC_CONS)).toBe(true);
  });

  it('ignores excluded students during ranking and pending checks', () => {
    const students: Student[] = [
      makeStudent({ roll: 1, section: 'A', totalMarks: 990, failedSubjects: 0, excluded: true }),
      makeStudent({ roll: 2, section: 'A', totalMarks: 820, failedSubjects: 0 }),
      makeStudent({ roll: 3, section: 'B', totalMarks: 500, excluded: true }),
    ];

    const ranked = rankAndClassifyStudents(students, { isGpaClass: false });
    expect(ranked.map((s) => `${s.section}${s.roll}`)).toEqual(['A2']);

    const pending = getPendingRolls(students, { isGpaClass: false }, { onlyPartiallyEntered: true });
    expect(pending.map((s) => `${s.section}${s.roll}`)).toEqual([]);
  });

  it('names missing GPA in pending-roll message for Class 9-10 with 0 fails', () => {
    const msg = formatPendingRollMessage(
      { roll: 5, section: 'A', totalMarks: 810, failedSubjects: 0, gpa: undefined },
      { isGpaClass: true }
    );
    expect(msg).toContain('ক-৫');
    expect(msg).toContain('GPA');
  });

  it('names missing totalMarks or missing failedSubjects in pending-roll message', () => {
    const missingMarksMsg = formatPendingRollMessage(
      { roll: 7, section: 'A', totalMarks: undefined, failedSubjects: 1 },
      { isGpaClass: false }
    );
    const missingFailsMsg = formatPendingRollMessage(
      { roll: 8, section: 'B', totalMarks: 720, failedSubjects: undefined },
      { isGpaClass: false }
    );

    expect(missingMarksMsg).toMatch(/নম্বর|marks/i);
    expect(missingFailsMsg).toMatch(/ফেইল|fail/i);
  });

  it('maps exact GPA-to-letter grade boundaries (5, 4, 3.5, 3, 2, 1)', () => {
    expect(getGpaGrade(5.0, 0)).toBe('A+');
    expect(getGpaGrade(4.0, 0)).toBe('A');
    expect(getGpaGrade(3.5, 0)).toBe('A-');
    expect(getGpaGrade(3.0, 0)).toBe('B');
    expect(getGpaGrade(2.0, 0)).toBe('C');
    expect(getGpaGrade(1.0, 0)).toBe('D');
  });

  it('maps values just below GPA boundaries to the lower letter grade', () => {
    expect(getGpaGrade(4.99, 0)).toBe('A');
    expect(getGpaGrade(3.99, 0)).toBe('A-');
    expect(getGpaGrade(3.49, 0)).toBe('B');
    expect(getGpaGrade(2.99, 0)).toBe('C');
    expect(getGpaGrade(1.99, 0)).toBe('D');
    expect(getGpaGrade(0.99, 0)).toBe('F');
    expect(getGpaGrade(0.0, 0)).toBe('F');
  });

  it('returns F when failedSubjects > 0 even if stored GPA is high', () => {
    expect(getGpaGrade(5.0, 1)).toBe('F');
  });

  it('rounds GPA to 2 decimals before picking the letter grade (4.999 -> 5.00 A+)', () => {
    expect(getGpaGrade(4.999, 0)).toBe('A+');
    expect(formatGpaDisplay(4.999, 0)).toBe('৫.০০ (A+)');
  });

  it('orders Class 6-8 merit list purely by totalMarks descending', () => {
    const students: Student[] = [
      makeStudent({ roll: 1, section: 'A', totalMarks: 820, failedSubjects: 0, gpa: 5.0 }),
      makeStudent({ roll: 2, section: 'A', totalMarks: 910, failedSubjects: 0, gpa: 4.5 }),
    ];

    const ranked = rankAndClassifyStudents(students, { isGpaClass: false });
    expect(ranked.map((s) => `${s.section}${s.roll}`)).toEqual(['A2', 'A1']);
  });

  it('orders Class 9-10 merit list by 2-decimal rounded GPA descending first, then totalMarks', () => {
    const students: Student[] = [
      makeStudent({ roll: 1, section: 'A', totalMarks: 950, failedSubjects: 0, gpa: 4.85 }),
      makeStudent({ roll: 2, section: 'A', totalMarks: 810, failedSubjects: 0, gpa: 5.0 }),
      makeStudent({ roll: 3, section: 'B', totalMarks: 830, failedSubjects: 0, gpa: 4.996 }),
    ];

    const ranked = rankAndClassifyStudents(students, { isGpaClass: true });
    // 4.996 rounds to 5.00, beating 5.00 with 810 marks; both beat 4.85 with 950 marks
    expect(ranked.map((s) => `${s.section}${s.roll}`)).toEqual(['B3', 'A2', 'A1']);
  });

  it('gives one-line notice for an unused section and does not list its rolls as pending', () => {
    const students: Student[] = [
      makeStudent({ roll: 1, section: 'A', totalMarks: 700, failedSubjects: 0 }),
      makeStudent({ roll: 1, section: 'B' }),
      makeStudent({ roll: 2, section: 'B' }),
    ];

    expect(getEmptySections(students)).toEqual(['B']);
    expect(formatEmptySectionsNotice(getEmptySections(students))).toBe(
      'খ শাখায় এখনো কোনো এন্ট্রি নেই'
    );
    expect(getPendingRolls(students, { isGpaClass: false }, { lastRollA: 1, lastRollB: 60 })).toEqual([]);
  });

  it('uses automatic mode (highest roll with data) when শেষ রোল is never set', () => {
    const students: Student[] = [
      makeStudent({ roll: 1, section: 'A', totalMarks: 800, failedSubjects: 0 }),
      makeStudent({ roll: 2, section: 'A' }),
      makeStudent({ roll: 3, section: 'A', totalMarks: 750, failedSubjects: 0 }),
      makeStudent({ roll: 4, section: 'A' }),
      makeStudent({ roll: 5, section: 'A' }),
    ];

    const pending = getPendingRolls(students, { isGpaClass: false });
    expect(pending.map((s) => `${s.section}${s.roll}`)).toEqual(['A2']);
  });

  it('catches a blank last roll when শেষ রোল is saved', () => {
    const students: Student[] = [
      makeStudent({ roll: 1, section: 'A', totalMarks: 800, failedSubjects: 0 }),
      makeStudent({ roll: 2, section: 'A', totalMarks: 750, failedSubjects: 0 }),
    ];

    const pending = getPendingRolls(students, { isGpaClass: false }, { lastRollA: 4 });
    expect(pending.map((s) => `${s.section}${s.roll}`)).toEqual(['A3', 'A4']);
  });

  it('skips বাদ rolls inside a saved শেষ রোল range while still catching blank rolls', () => {
    const students: Student[] = [
      makeStudent({ roll: 1, section: 'A', totalMarks: 800, failedSubjects: 0 }),
      makeStudent({ roll: 2, section: 'A', excluded: true }),
      makeStudent({ roll: 3, section: 'A' }),
    ];

    const pending = getPendingRolls(students, { isGpaClass: false }, { lastRollA: 3 });
    expect(pending.map((s) => `${s.section}${s.roll}`)).toEqual(['A3']);
  });
});
