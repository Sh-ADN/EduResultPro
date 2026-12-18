import {
  db,
  isStudentRecordNonEmpty,
  resetDatabase,
  type Snapshot,
  type Student,
} from '../db';
import {
  BACKUP_APP_ID,
  BACKUP_SCHEMA_VERSION,
  downloadBackupJson,
  getBackupFileName,
  readLocalSettingsForBackup,
  triggerJsonDownload,
  type BackupStudentRecord,
  type EduResultBackup,
} from './backup';
import {
  DEFAULT_COMBINED_SECTION_NAME,
  getDefaultExamYear,
  sanitizeSharedSectionName,
} from './bengali';
import { parseMaxFailedSubjects } from './engine';
import {
  buildContextLabel,
  clearStoredTopNames,
  readTopNamesForContext,
  replaceStoredTopNames,
} from './topNames';
import {
  resetMySectionWithCloudSync,
  syncWorkspaceSettingsToCloud,
  triggerDirtySyncForMySection,
  type SectionType,
  type WorkspaceSettings,
} from '../services/syncService';

export function buildSnapshotName(
  className: string,
  examType: string,
  examYear: string
): string {
  const cls = `${className || '৬ষ্ঠ'} শ্রেণি`;
  const exam = (examType || '').trim() || 'বার্ষিক পরীক্ষা';
  const year = (examYear || '').trim() || getDefaultExamYear();
  return `${cls} · ${exam} · ${year}`;
}

function normalizeSnapshotStudent(s: Student): Student {
  return {
    roll: s.roll,
    section: s.section === 'B' ? 'B' : 'A',
    ...(s.totalMarks !== undefined ? { totalMarks: s.totalMarks } : {}),
    ...(s.failedSubjects !== undefined ? { failedSubjects: s.failedSubjects } : {}),
    ...(s.gpa !== undefined ? { gpa: s.gpa } : {}),
    ...(s.newRoll !== undefined ? { newRoll: s.newRoll } : {}),
    ...(s.category !== undefined ? { category: s.category } : {}),
    ...(s.excluded !== undefined ? { excluded: s.excluded } : {}),
    ...(s.exempt !== undefined ? { exempt: s.exempt } : {}),
    dirty: false,
  };
}

/**
 * Saves a local snapshot of the current working data into IndexedDB `snapshots`.
 * - When paired (`mySection` is 'A' or 'B'): captures ONLY `mySection` students and `${mySection}_*` top-3 names.
 * - When unpaired: captures both sections and all top-3 names.
 */
export async function saveCurrentSnapshot(options?: {
  mySection?: SectionType | null;
}): Promise<{ id: number; snapshot: Snapshot }> {
  const mySection = options?.mySection ?? null;
  const settings = readLocalSettingsForBackup();
  const contextLabel = buildContextLabel(
    settings.className,
    settings.examType,
    settings.examYear
  );
  const allTopNames = readTopNamesForContext(contextLabel);

  let students: Student[];
  let scope: 'BOTH' | 'A' | 'B' = 'BOTH';
  let scopedTopNames: Record<string, string> = {};

  if (mySection === 'A' || mySection === 'B') {
    scope = mySection;
    const rows = await db.students.where('section').equals(mySection).sortBy('roll');
    students = rows.map(normalizeSnapshotStudent);
    const prefix = `${mySection}_`;
    for (const [k, v] of Object.entries(allTopNames)) {
      if (k.startsWith(prefix)) {
        scopedTopNames[k] = v;
      }
    }
  } else {
    scope = 'BOTH';
    const rows = await db.students.toArray();
    students = rows
      .filter((s) => s.section === 'A' || s.section === 'B')
      .sort((a, b) => {
        if (a.section !== b.section) return a.section.localeCompare(b.section);
        return a.roll - b.roll;
      })
      .map(normalizeSnapshotStudent);
    scopedTopNames = { ...allTopNames };
  }

  const studentCount = students.filter(isStudentRecordNonEmpty).length;
  const snapshot: Snapshot = {
    name: buildSnapshotName(settings.className, settings.examType, settings.examYear),
    className: settings.className,
    examType: settings.examType,
    examYear: settings.examYear,
    scope,
    studentCount,
    createdAt: new Date().toISOString(),
    students,
    settings,
    topStudentNames: scopedTopNames,
  };

  const id = await db.snapshots.add(snapshot);
  return { id: Number(id), snapshot: { ...snapshot, id: Number(id) } };
}

/**
 * Loads a saved snapshot into working data AFTER automatically downloading a JSON backup.
 * - When paired (`mySection` is 'A' or 'B'): restores ONLY `mySection` rows (with `dirty: true` so
 *   existing sync uploads them) and `${mySection}_*` top-3 names. Partner's section is never touched.
 * - When unpaired: replaces both sections cleanly and restores all settings & top-3 names.
 */
export async function loadSnapshotById(
  snapshotId: number,
  options?: { mySection?: SectionType | null }
): Promise<{ snapshot: Snapshot; backupFileName: string }> {
  const snapshot = await db.snapshots.get(snapshotId);
  if (!snapshot) {
    throw new Error('নির্বাচিত স্ন্যাপশটটি খুঁজে পাওয়া যায়নি।');
  }

  const mySection = options?.mySection ?? null;

  if (mySection === 'A' || mySection === 'B') {
    if (snapshot.scope !== 'BOTH' && snapshot.scope !== mySection) {
      throw new Error(
        `এই স্ন্যাপশটটি কেবল Section ${snapshot.scope}-এর জন্য তৈরি, যা আপনার বর্তমান Section ${mySection}-এর সাথে মেলে না।`
      );
    }
  }

  // Always create an automatic backup download before replacing working data
  const { fileName: backupFileName } = await downloadBackupJson();

  if (mySection === 'A' || mySection === 'B') {
    const incomingByRoll = new Map<number, Student>();
    for (const s of snapshot.students) {
      if (s.section === mySection) {
        incomingByRoll.set(s.roll, s);
      }
    }

    await db.transaction('rw', [db.students, db.changeLog], async () => {
      const existingRows = await db.students.where('section').equals(mySection).toArray();
      const existingByRoll = new Map<number, Student>();
      for (const row of existingRows) {
        if (!existingByRoll.has(row.roll)) {
          existingByRoll.set(row.roll, row);
        }
      }

      const toAdd: Student[] = [];
      const loadTimestamp = new Date().toISOString();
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
        const isDirty = hasIncomingData || hadExistingData || existing?.dirty === true;
        nextRecord.dirty = isDirty;
        if (isDirty) {
          nextRecord.updatedAt = loadTimestamp;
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

    // Clear prior working top-3 names first, then apply ONLY the snapshot's saved names for mySection
    const snapshotContextLabel = buildContextLabel(
      snapshot.settings.className,
      snapshot.settings.examType,
      snapshot.settings.examYear
    );
    clearStoredTopNames({ mySection: null });
    replaceStoredTopNames(snapshotContextLabel, snapshot.topStudentNames || {}, { mySection });

    // Apply class/exam/year settings from snapshot and sync workspace metadata
    const prevClassName = localStorage.getItem('className') || '৬ষ্ঠ';
    const nextClassName = snapshot.settings.className;
    const safeSectionName = sanitizeSharedSectionName(snapshot.settings.sectionName);
    const isClassChanged = prevClassName !== nextClassName;
    const parsedMaxFail = parseMaxFailedSubjects(snapshot.settings.maxFailedSubjects);

    localStorage.setItem('className', nextClassName);
    localStorage.setItem('examType', snapshot.settings.examType);
    localStorage.setItem('examYear', snapshot.settings.examYear);

    const pairedSyncDetail: Partial<Omit<WorkspaceSettings, 'updatedAt' | 'updatedBy'>> = {
      className: nextClassName,
      examType: snapshot.settings.examType,
      examYear: snapshot.settings.examYear,
    };

    if (isClassChanged) {
      localStorage.setItem('minMarks', String(snapshot.settings.minMarks ?? 0));
      if (parsedMaxFail === null) {
        localStorage.removeItem('maxFailedSubjects');
      } else {
        localStorage.setItem('maxFailedSubjects', String(parsedMaxFail));
      }
      localStorage.setItem('specConsSortMode', snapshot.settings.specConsSortMode || 'marks');
      localStorage.setItem('sectionName', safeSectionName);
      localStorage.setItem('teacher1', snapshot.settings.teacher1 || '');
      localStorage.setItem('teacher2', snapshot.settings.teacher2 || '');

      pairedSyncDetail.minMarks = Number(snapshot.settings.minMarks ?? 0);
      pairedSyncDetail.maxFailedSubjects = parsedMaxFail;
      pairedSyncDetail.specConsSortMode = snapshot.settings.specConsSortMode || 'marks';
      pairedSyncDetail.sectionName = safeSectionName;
      pairedSyncDetail.teacher1 = snapshot.settings.teacher1 || '';
      pairedSyncDetail.teacher2 = snapshot.settings.teacher2 || '';
    }

    window.dispatchEvent(
      new CustomEvent('eduresult-settings-synced', {
        detail: pairedSyncDetail,
      })
    );
    window.dispatchEvent(new CustomEvent('eduresult-backup-restored'));

    await syncWorkspaceSettingsToCloud(pairedSyncDetail);
    triggerDirtySyncForMySection();

    return { snapshot, backupFileName };
  }

  // Unpaired mode: replace both sections & restore full settings + top-3 names
  const incomingByKey = new Map<string, Student>();
  for (const s of snapshot.students) {
    incomingByKey.set(`${s.section}_${s.roll}`, s);
  }

  const loadTimestamp = new Date().toISOString();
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
          ? loadTimestamp
          : legacyEpoch;
        freshRows.push(candidate);
      }
    }
    await db.students.bulkAdd(freshRows);
  });

  localStorage.setItem('minMarks', String(snapshot.settings.minMarks));
  const parsedMaxFail = parseMaxFailedSubjects(snapshot.settings.maxFailedSubjects);
  if (parsedMaxFail === null) {
    localStorage.removeItem('maxFailedSubjects');
  } else {
    localStorage.setItem('maxFailedSubjects', String(parsedMaxFail));
  }
  localStorage.setItem('specConsSortMode', snapshot.settings.specConsSortMode);
  localStorage.setItem('examType', snapshot.settings.examType);
  localStorage.setItem('examYear', snapshot.settings.examYear);
  localStorage.setItem('className', snapshot.settings.className);
  const safeSectionName = sanitizeSharedSectionName(snapshot.settings.sectionName);
  localStorage.setItem('sectionName', safeSectionName);
  localStorage.setItem('class10Section', snapshot.settings.class10Section);
  localStorage.setItem('teacher1', snapshot.settings.teacher1);
  localStorage.setItem('teacher2', snapshot.settings.teacher2);

  // Clear previous working top-3 names and load snapshot's top-3 names for its context
  const snapshotContextLabel = buildContextLabel(
    snapshot.settings.className,
    snapshot.settings.examType,
    snapshot.settings.examYear
  );
  clearStoredTopNames({ mySection: null });
  replaceStoredTopNames(snapshotContextLabel, snapshot.topStudentNames || {}, { mySection: null });

  window.dispatchEvent(
    new CustomEvent('eduresult-settings-synced', {
      detail: {
        ...snapshot.settings,
        sectionName: safeSectionName,
      },
    })
  );
  window.dispatchEvent(new CustomEvent('eduresult-backup-restored'));

  return { snapshot, backupFileName };
}

export async function deleteSnapshotById(snapshotId: number): Promise<void> {
  await db.snapshots.delete(snapshotId);
}

/**
 * Exports a saved snapshot as a standard EduResultBackup JSON file.
 */
export function exportSnapshotAsJson(snapshot: Snapshot): string {
  const students: BackupStudentRecord[] = snapshot.students.map((s) => ({
    roll: s.roll,
    section: (s.section === 'B' ? 'B' : 'A') as SectionType,
    ...(s.totalMarks !== undefined ? { totalMarks: s.totalMarks } : {}),
    ...(s.failedSubjects !== undefined ? { failedSubjects: s.failedSubjects } : {}),
    ...(s.gpa !== undefined ? { gpa: s.gpa } : {}),
    ...(s.newRoll !== undefined ? { newRoll: s.newRoll } : {}),
    ...(s.category !== undefined ? { category: s.category } : {}),
    ...(s.excluded !== undefined ? { excluded: s.excluded } : {}),
    ...(s.exempt !== undefined ? { exempt: s.exempt } : {}),
    dirty: false,
  }));

  const snapshotContextLabel = buildContextLabel(
    snapshot.settings.className,
    snapshot.settings.examType,
    snapshot.settings.examYear
  );

  const payload: EduResultBackup = {
    app: BACKUP_APP_ID,
    version: BACKUP_SCHEMA_VERSION,
    exportedAt: snapshot.createdAt || new Date().toISOString(),
    students,
    settings: {
      ...snapshot.settings,
      sectionName: sanitizeSharedSectionName(snapshot.settings.sectionName),
      maxFailedSubjects: parseMaxFailedSubjects(snapshot.settings.maxFailedSubjects),
    },
    topStudentNames: { ...(snapshot.topStudentNames || {}) },
    topNamesContextLabel: snapshotContextLabel,
  };

  const baseBackupName = getBackupFileName(
    snapshot.className,
    new Date(snapshot.createdAt || Date.now())
  );
  const fileName = baseBackupName.replace('eduresult-backup-', 'eduresult-snapshot-');
  triggerJsonDownload(payload, fileName);
  return fileName;
}

/**
 * Clears working marks and switches the active class / exam / year context.
 * Used after "Save snapshot first" or "Start fresh (backup downloads first)".
 */
export async function applyNewContextAfterClearing(params: {
  mySection?: SectionType | null;
  nextClassName: string;
  nextExamType: string;
  nextExamYear: string;
}): Promise<{ cloudClearError: string | null }> {
  const { mySection, nextClassName, nextExamType, nextExamYear } = params;
  let cloudClearError: string | null = null;

  const prevClassName = localStorage.getItem('className') || '৬ষ্ঠ';
  const isClassChanged = prevClassName !== nextClassName;

  // Apply new context settings first so synced state stays aligned
  localStorage.setItem('className', nextClassName);
  localStorage.setItem('examType', nextExamType);
  localStorage.setItem('examYear', nextExamYear);

  if (isClassChanged) {
    localStorage.setItem('minMarks', '0');
    localStorage.removeItem('maxFailedSubjects');
    localStorage.setItem('specConsSortMode', 'marks');
    localStorage.setItem('sectionName', DEFAULT_COMBINED_SECTION_NAME);
    localStorage.setItem('teacher1', '');
    localStorage.setItem('teacher2', '');
  }

  const syncDetail = {
    className: nextClassName,
    examType: nextExamType,
    examYear: nextExamYear,
    ...(isClassChanged
      ? {
          minMarks: 0,
          maxFailedSubjects: null,
          specConsSortMode: 'marks' as const,
          sectionName: DEFAULT_COMBINED_SECTION_NAME,
          teacher1: '',
          teacher2: '',
        }
      : {}),
  };

  // Always clear stored working top-3 names when starting fresh or switching context
  clearStoredTopNames({ mySection: null });

  if (mySection === 'A' || mySection === 'B') {
    try {
      await resetMySectionWithCloudSync(mySection);
    } catch (err) {
      cloudClearError = err instanceof Error ? err.message : 'ক্লাউড ডাটা মুছতে সমস্যা হয়েছে।';
    }
    await db.changeLog.clear();

    await syncWorkspaceSettingsToCloud(syncDetail);
  } else {
    await resetDatabase();
  }

  window.dispatchEvent(
    new CustomEvent('eduresult-settings-synced', {
      detail: syncDetail,
    })
  );
  window.dispatchEvent(new CustomEvent('eduresult-backup-restored'));

  return { cloudClearError };
}
