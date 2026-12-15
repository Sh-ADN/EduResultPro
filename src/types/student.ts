import type { Student } from '../db';

export type ConsiderationCategory =
  | 'all'
  | 'merit'
  | 'first_consideration'
  | 'second_consideration'
  | 'special_consideration'
  | 'pending';

export interface CategoryInfo {
  id: ConsiderationCategory;
  title: string;
  banglaTitle: string;
  subtitle: string;
  shortLabel: string;
}

export function getStudentCategory(student: Pick<Student, 'totalMarks' | 'failedSubjects'>): ConsiderationCategory {
  if (student.totalMarks === undefined || student.failedSubjects === undefined) {
    return 'pending';
  }
  if (student.failedSubjects === 0) {
    return 'merit';
  }
  if (student.failedSubjects === 1) {
    return 'first_consideration';
  }
  if (student.failedSubjects === 2) {
    return 'second_consideration';
  }
  return 'special_consideration';
}

export const CATEGORY_DEFINITIONS: Record<ConsiderationCategory, CategoryInfo> = {
  all: {
    id: 'all',
    title: 'Show All',
    banglaTitle: 'সকল শিক্ষার্থী',
    subtitle: 'All in section',
    shortLabel: 'All',
  },
  merit: {
    id: 'merit',
    title: 'মেধাতালিকা',
    banglaTitle: 'মেধাতালিকা',
    subtitle: '0 Failed Subjects',
    shortLabel: 'মেধাতালিকা',
  },
  first_consideration: {
    id: 'first_consideration',
    title: '১ম বিবেচনা',
    banglaTitle: '১ম বিবেচনা',
    subtitle: '1 Failed Subject',
    shortLabel: '১ম বিবেচনা',
  },
  second_consideration: {
    id: 'second_consideration',
    title: '২য় বিবেচনা',
    banglaTitle: '২য় বিবেচনা',
    subtitle: '2 Failed Subjects',
    shortLabel: '২য় বিবেচনা',
  },
  special_consideration: {
    id: 'special_consideration',
    title: 'বিশেষ বিবেচনা',
    banglaTitle: 'বিশেষ বিবেচনা',
    subtitle: '≥ 3 Failed Subjects',
    shortLabel: 'বিশেষ বিবেচনা',
  },
  pending: {
    id: 'pending',
    title: 'Pending',
    banglaTitle: 'অপেক্ষমাণ',
    subtitle: 'Scores not entered',
    shortLabel: 'Pending',
  },
};
