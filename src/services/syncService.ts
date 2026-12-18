import Dexie from 'dexie';
import { useSyncExternalStore } from 'react';
import {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  onSnapshot,
  writeBatch,
  getDocsFromServer,
  query,
  where,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, googleProvider, firestore } from '../firebase';
import {
  db,
  resetDatabase,
  resetSectionDatabase,
  isStudentRecordNonEmpty,
  type Student,
} from '../db';
import { clearStoredTopNames } from '../utils/topNames';
import {
  DEFAULT_COMBINED_SECTION_NAME,
  getDefaultExamYear,
  sanitizeSharedSectionName,
  toBengaliNum,
} from '../utils/bengali';
import { DEFAULT_LAST_ROLL, parseLastRoll, parseMaxFailedSubjects } from '../utils/engine';
import {
  GPA_DECIMAL_PLACES,
  MAX_GPA,
  MAX_TOTAL_MARKS,
  MIN_GPA,
  MIN_TOTAL_MARKS,
} from '../constants/limits';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export type SectionType = 'A' | 'B';

export interface SectionMember {
  uid: string;
  displayName: string;
  email: string;
  joinedAt: string;
}

export interface WorkspaceSettings {
  minMarks: number;
  maxFailedSubjects?: number | null;
  specConsSortMode: 'marks' | 'failed_then_marks';
  examType: string;
  examYear?: string;
  className: string;
  sectionName: string;
  teacher1: string;
  teacher2: string;
  lastRollA?: number;
  lastRollB?: number;
  updatedBy?: string;
  updatedAt: string;
}

export interface WorkspaceData {
  workspaceId: string;
  pairCode: string;
  creatorUid: string;
  memberUids: string[];
  sectionA: SectionMember | null;
  sectionB: SectionMember | null;
  settings?: WorkspaceSettings;
  createdAt: string;
  updatedAt: string;
}

export interface PairCodeDoc {
  code: string;
  workspaceId: string;
  creatorUid: string;
  openSection: SectionType;
  isFull: boolean;
  createdAt?: string;
  expiresAt?: unknown;
}

export type SyncConnectionStatus = 'unpaired' | 'connecting' | 'synced' | 'pending' | 'offline' | 'error';

export interface SyncState {
  authInitialized: boolean;
  user: {
    uid: string;
    displayName: string;
    email: string;
    photoURL: string | null;
  } | null;
  workspace: WorkspaceData | null;
  mySection: SectionType | null;
  partnerMember: SectionMember | null;
  partnerLeft: boolean;
  status: SyncConnectionStatus;
  pendingCount: number;
  pendingCloudReset: boolean;
  uploadProgress: { uploaded: number; total: number } | null;
  isRetryingSync: boolean;
  errorMessage: string | null;
  syncNotice: string | null;
  isModalOpen: boolean;
}

export interface CloudStudentDoc {
  roll: number;
  section: SectionType;
  totalMarks: number | null;
  failedSubjects: number | null;
  gpa: number | null;
  excluded: boolean;
  exempt: boolean;
  updatedBy?: string;
  updatedAt?: string;
}

export interface PendingJoinSession {
  code: string;
  workspaceId: string;
  assignedSection: SectionType;
  alreadyMember: boolean;
  uploadExistingMarks: boolean;
  cloudDocs: CloudStudentDoc[];
  cloudNonEmptyCount: number;
  localNonEmptyCount: number;
  differingRolls: number[];
}

const LOCAL_WORKSPACE_KEY = 'eduresult_sync_workspace_id';
const PENDING_CLOUD_RESET_PREFIX = 'eduresult_pending_cloud_reset_';
const PAIR_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LEGACY_EPOCH_ISO = new Date(0).toISOString();

let state: SyncState = {
  authInitialized: false,
  user: null,
  workspace: null,
  mySection: null,
  partnerMember: null,
  partnerLeft: false,
  status: 'unpaired',
  pendingCount: 0,
  pendingCloudReset: false,
  uploadProgress: null,
  isRetryingSync: false,
  errorMessage: null,
  syncNotice: null,
  isModalOpen: false,
};

const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

function setState(partial: Partial<SyncState>) {
  state = { ...state, ...partial };
  emitChange();
}

export function getSyncState(): SyncState {
  return state;
}

export function subscribeSyncState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(subscribeSyncState, getSyncState);
}

export function setSyncModalOpen(isOpen: boolean) {
  setState({ isModalOpen: isOpen, errorMessage: null });
}

export function clearSyncError() {
  setState({ errorMessage: null });
}

export function clearSyncNotice() {
  setState({ syncNotice: null });
}

// Track active Firestore snapshot unsubscribers
let workspaceUnsubscribe: Unsubscribe | null = null;
let studentsUnsubscribe: Unsubscribe | null = null;
let isSyncEngineStarted = false;
let isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
let hasSnapshotPendingWrites = false;

export type SettingsFocusField =
  | 'minMarks'
  | 'maxFailedSubjects'
  | 'specConsSortMode'
  | 'examType'
  | 'examYear'
  | 'className'
  | 'sectionName'
  | 'teacher1'
  | 'teacher2'
  | 'lastRollA'
  | 'lastRollB';

const focusedSettingsFields = new Set<SettingsFocusField>();

export function setSettingsFieldFocus(field: SettingsFocusField, isFocused: boolean): void {
  if (isFocused) {
    focusedSettingsFields.add(field);
  } else {
    focusedSettingsFields.delete(field);
  }
}

export function isSettingsFieldFocused(field: SettingsFocusField): boolean {
  return focusedSettingsFields.has(field);
}

function getPendingCloudResetKey(workspaceId: string, section: SectionType): string {
  return `${PENDING_CLOUD_RESET_PREFIX}${workspaceId}_${section}`;
}

export function hasPendingCloudSectionReset(
  workspaceId?: string | null,
  section?: SectionType | null
): boolean {
  if (!workspaceId || !section) return false;
  try {
    return Boolean(localStorage.getItem(getPendingCloudResetKey(workspaceId, section)));
  } catch {
    return false;
  }
}

function markPendingCloudSectionReset(workspaceId: string, section: SectionType): void {
  try {
    localStorage.setItem(getPendingCloudResetKey(workspaceId, section), new Date().toISOString());
  } catch {
    // Ignore storage error
  }
  state = { ...state, pendingCloudReset: true };
  setState({ status: computeConnectionStatus() });
}

function clearPendingCloudSectionReset(workspaceId: string, section: SectionType): void {
  try {
    localStorage.removeItem(getPendingCloudResetKey(workspaceId, section));
  } catch {
    // Ignore storage error
  }
  state = { ...state, pendingCloudReset: false };
  setState({ status: computeConnectionStatus() });
}

function computeConnectionStatus(): SyncConnectionStatus {
  if (!state.workspace || !state.mySection) return 'unpaired';
  if (!isOnline) return 'offline';
  if (state.uploadProgress !== null || state.isRetryingSync) return 'pending';
  if (state.errorMessage) return 'error';
  if (
    state.pendingCount > 0 ||
    state.pendingCloudReset ||
    hasSnapshotPendingWrites
  ) {
    return 'pending';
  }
  return 'synced';
}

async function refreshPendingCount(mySection: SectionType | null) {
  if (!mySection || !state.workspace) {
    setState({ pendingCount: 0, pendingCloudReset: false, status: computeConnectionStatus() });
    return;
  }
  try {
    const sectionRows = await db.students.where('section').equals(mySection).toArray();
    const dirtyCount = sectionRows.filter((r) => r.dirty === true).length;
    const pendingReset = hasPendingCloudSectionReset(state.workspace.workspaceId, mySection);
    state = { ...state, pendingCount: dirtyCount, pendingCloudReset: pendingReset };
    setState({ status: computeConnectionStatus() });
  } catch {
    // Ignore transient Dexie errors
  }
}

function detachListeners() {
  if (workspaceUnsubscribe) {
    workspaceUnsubscribe();
    workspaceUnsubscribe = null;
  }
  if (studentsUnsubscribe) {
    studentsUnsubscribe();
    studentsUnsubscribe = null;
  }
  hasSnapshotPendingWrites = false;
}

/**
 * Generates an unambiguous 6-character code (excludes O/0, I/1).
 */
export function generatePairCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += PAIR_CODE_ALPHABET[bytes[i] % PAIR_CODE_ALPHABET.length];
  }
  return code;
}

function getDefaultSettingsFromLocal(uid?: string): WorkspaceSettings {
  const savedClass = localStorage.getItem('className');
  const localLastRoll = parseLastRoll(localStorage.getItem('entryLastRoll')) ?? DEFAULT_LAST_ROLL;
  return {
    minMarks: Number(localStorage.getItem('minMarks') || 0),
    maxFailedSubjects: parseMaxFailedSubjects(localStorage.getItem('maxFailedSubjects')),
    specConsSortMode:
      localStorage.getItem('specConsSortMode') === 'failed_then_marks'
        ? 'failed_then_marks'
        : 'marks',
    examType: localStorage.getItem('examType') ?? 'বার্ষিক পরীক্ষা',
    examYear: localStorage.getItem('examYear') ?? getDefaultExamYear(),
    className: savedClass || '৬ষ্ঠ',
    sectionName: sanitizeSharedSectionName(localStorage.getItem('sectionName')),
    teacher1: localStorage.getItem('teacher1') || '',
    teacher2: localStorage.getItem('teacher2') || '',
    lastRollA: localLastRoll,
    lastRollB: localLastRoll,
    updatedBy: uid || auth.currentUser?.uid || '',
    updatedAt: new Date().toISOString(),
  };
}

function applyWorkspaceSettingsToLocalStorage(
  settings?: WorkspaceSettings,
  options?: { isInitialSnapshot?: boolean }
) {
  if (!settings) return;

  const prevClass = localStorage.getItem('className') || '৬ষ্ঠ';
  const nextClass = settings.className || '৬ষ্ঠ';
  const isClassChanged = prevClass !== nextClass;
  const resetClassDependents = isClassChanged && !options?.isInitialSnapshot;

  const safeSectionName = sanitizeSharedSectionName(settings.sectionName);
  const parsedMaxFail = parseMaxFailedSubjects(settings.maxFailedSubjects);
  const detail: Partial<WorkspaceSettings> = {};

  if (!isSettingsFieldFocused('minMarks')) {
    const val = resetClassDependents ? 0 : Number(settings.minMarks ?? 0);
    localStorage.setItem('minMarks', String(val));
    detail.minMarks = val;
  }

  if (!isSettingsFieldFocused('maxFailedSubjects')) {
    const val = resetClassDependents ? null : parsedMaxFail;
    if (val === null) {
      localStorage.removeItem('maxFailedSubjects');
    } else {
      localStorage.setItem('maxFailedSubjects', String(val));
    }
    detail.maxFailedSubjects = val;
  }

  if (!isSettingsFieldFocused('specConsSortMode')) {
    const val = resetClassDependents ? 'marks' : settings.specConsSortMode || 'marks';
    localStorage.setItem('specConsSortMode', val);
    detail.specConsSortMode = val;
  }

  if (!isSettingsFieldFocused('examType')) {
    const val = settings.examType ?? 'বার্ষিক পরীক্ষা';
    localStorage.setItem('examType', val);
    detail.examType = val;
  }

  if (!isSettingsFieldFocused('examYear') && typeof settings.examYear === 'string') {
    localStorage.setItem('examYear', settings.examYear);
    detail.examYear = settings.examYear;
  }

  if (!isSettingsFieldFocused('className')) {
    localStorage.setItem('className', nextClass);
    detail.className = nextClass;
  }

  if (!isSettingsFieldFocused('sectionName')) {
    const val = resetClassDependents ? DEFAULT_COMBINED_SECTION_NAME : safeSectionName;
    localStorage.setItem('sectionName', val);
    detail.sectionName = val;
  }

  if (!isSettingsFieldFocused('teacher1')) {
    const val = resetClassDependents ? '' : settings.teacher1 ?? '';
    localStorage.setItem('teacher1', val);
    detail.teacher1 = val;
  }

  if (!isSettingsFieldFocused('teacher2')) {
    const val = resetClassDependents ? '' : settings.teacher2 ?? '';
    localStorage.setItem('teacher2', val);
    detail.teacher2 = val;
  }

  const parsedLastRollA = parseLastRoll(settings.lastRollA);
  if (!isSettingsFieldFocused('lastRollA') && parsedLastRollA !== null) {
    detail.lastRollA = parsedLastRollA;
  }

  const parsedLastRollB = parseLastRoll(settings.lastRollB);
  if (!isSettingsFieldFocused('lastRollB') && parsedLastRollB !== null) {
    detail.lastRollB = parsedLastRollB;
  }

  if (Object.keys(detail).length > 0) {
    window.dispatchEvent(new CustomEvent('eduresult-settings-synced', { detail }));
  }
}

async function setUserWorkspacePointer(
  uid: string,
  workspaceId: string | null,
  options?: { throwOnFailure?: boolean }
) {
  const now = new Date().toISOString();
  if (workspaceId) {
    localStorage.setItem(LOCAL_WORKSPACE_KEY, workspaceId);
  } else {
    localStorage.removeItem(LOCAL_WORKSPACE_KEY);
  }
  try {
    await setDoc(doc(firestore, 'users', uid), {
      workspaceId: workspaceId ?? null,
      updatedAt: now,
    });
  } catch (err) {
    const msg = extractSyncErrorMessage(err, 'ব্যবহারকারীর ওয়ার্কস্পেস তথ্য সেভ করা যায়নি।');
    setState({ errorMessage: msg });
    if (options?.throwOnFailure) {
      throw new Error(msg);
    }
  }
}

/**
 * Handles stale workspace pointers: if workspace is server-confirmed missing or user is no longer a member
 * (or permission-denied), clears users/{uid}.workspaceId and resets state cleanly without crashing.
 */
async function handleStaleWorkspacePointer(uid: string) {
  detachListeners();
  await setUserWorkspacePointer(uid, null);
  setState({
    workspace: null,
    mySection: null,
    partnerMember: null,
    partnerLeft: false,
    status: 'unpaired',
    pendingCount: 0,
    uploadProgress: null,
  });
}

/**
 * Checks whether a single-member workspace's current pairCode was already consumed (isFull == true),
 * which indicates a partner had previously joined and then unpaired without a new code being generated yet.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasToMillis(value: unknown): value is { toMillis: () => number } {
  return (
    isRecord(value) &&
    typeof value.toMillis === 'function'
  );
}

function getErrorCode(err: unknown): string {
  if (isRecord(err) && typeof err.code === 'string') {
    return err.code;
  }
  return '';
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (isRecord(err) && typeof err.message === 'string' && err.message) {
    return err.message;
  }
  return fallback;
}

function parseSectionMember(raw: unknown): SectionMember | null {
  if (!isRecord(raw) || typeof raw.uid !== 'string' || !raw.uid) {
    return null;
  }
  return {
    uid: raw.uid,
    displayName: typeof raw.displayName === 'string' ? raw.displayName : '',
    email: typeof raw.email === 'string' ? raw.email : '',
    joinedAt: typeof raw.joinedAt === 'string' ? raw.joinedAt : '',
  };
}

function parseWorkspaceSettings(raw: unknown): WorkspaceSettings | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  return {
    minMarks:
      typeof raw.minMarks === 'number' && Number.isFinite(raw.minMarks)
        ? raw.minMarks
        : 0,
    maxFailedSubjects: parseMaxFailedSubjects(raw.maxFailedSubjects),
    specConsSortMode:
      raw.specConsSortMode === 'failed_then_marks' ? 'failed_then_marks' : 'marks',
    examType: typeof raw.examType === 'string' ? raw.examType : 'বার্ষিক পরীক্ষা',
    examYear: typeof raw.examYear === 'string' ? raw.examYear : undefined,
    className: typeof raw.className === 'string' && raw.className ? raw.className : '৬ষ্ঠ',
    sectionName:
      typeof raw.sectionName === 'string'
        ? raw.sectionName
        : DEFAULT_COMBINED_SECTION_NAME,
    teacher1: typeof raw.teacher1 === 'string' ? raw.teacher1 : '',
    teacher2: typeof raw.teacher2 === 'string' ? raw.teacher2 : '',
    lastRollA: parseLastRoll(raw.lastRollA) ?? undefined,
    lastRollB: parseLastRoll(raw.lastRollB) ?? undefined,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

function parseWorkspaceData(raw: unknown): WorkspaceData | null {
  if (!isRecord(raw)) return null;
  const memberUids = Array.isArray(raw.memberUids)
    ? raw.memberUids.filter((id): id is string => typeof id === 'string')
    : [];
  return {
    workspaceId: typeof raw.workspaceId === 'string' ? raw.workspaceId : '',
    pairCode: typeof raw.pairCode === 'string' ? raw.pairCode : '',
    creatorUid: typeof raw.creatorUid === 'string' ? raw.creatorUid : '',
    memberUids,
    sectionA: parseSectionMember(raw.sectionA),
    sectionB: parseSectionMember(raw.sectionB),
    settings: parseWorkspaceSettings(raw.settings),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

function parsePairCodeDoc(raw: unknown): PairCodeDoc | null {
  if (!isRecord(raw) || typeof raw.workspaceId !== 'string' || !raw.workspaceId.trim()) {
    return null;
  }
  return {
    code: typeof raw.code === 'string' ? raw.code : '',
    workspaceId: raw.workspaceId,
    creatorUid: typeof raw.creatorUid === 'string' ? raw.creatorUid : '',
    openSection: raw.openSection === 'B' ? 'B' : 'A',
    isFull: raw.isFull === true,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
    expiresAt: raw.expiresAt,
  };
}

async function checkIfPartnerLeftByPairCode(pairCode: string): Promise<boolean> {
  if (!pairCode) return false;
  try {
    const codeSnap = await getDoc(doc(firestore, 'pairCodes', pairCode));
    if (!codeSnap.exists()) return true;
    const raw: unknown = codeSnap.data();
    return isRecord(raw) && raw.isFull === true;
  } catch {
    return false;
  }
}

function normalizeTimestampMs(ts?: string | null): number {
  if (typeof ts !== 'string' || !ts.trim()) return 0;
  const ms = Date.parse(ts);
  return Number.isFinite(ms) ? ms : 0;
}

function parseCloudStudentDoc(data: unknown): CloudStudentDoc | null {
  if (!isRecord(data)) return null;
  const docSection = data.section;
  const docRoll = Number(data.roll);
  if ((docSection !== 'A' && docSection !== 'B') || !Number.isInteger(docRoll) || docRoll < 1 || docRoll > 200) {
    return null;
  }

  return {
    roll: docRoll,
    section: docSection,
    totalMarks:
      data.totalMarks !== null && data.totalMarks !== undefined
        ? Math.trunc(Number(data.totalMarks))
        : null,
    failedSubjects:
      data.failedSubjects !== null && data.failedSubjects !== undefined
        ? Math.trunc(Number(data.failedSubjects))
        : null,
    gpa:
      data.gpa !== null && data.gpa !== undefined
        ? Number(Number(data.gpa).toFixed(GPA_DECIMAL_PLACES))
        : null,
    excluded: data.excluded === true,
    exempt: data.exempt === true,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

function isCloudStudentNonEmpty(docData: CloudStudentDoc): boolean {
  const hasMarks = docData.totalMarks !== null && !isNaN(docData.totalMarks);
  const hasFails = docData.failedSubjects !== null && !isNaN(docData.failedSubjects);
  const hasGpa = docData.gpa !== null && !isNaN(docData.gpa);
  const hasFlags = docData.excluded === true || docData.exempt === true;
  return hasMarks || hasFails || hasGpa || hasFlags;
}

function areLocalAndCloudStudentDifferent(localRow: Student, cloudDoc: CloudStudentDoc): boolean {
  const localMarks =
    localRow.totalMarks !== undefined && localRow.totalMarks !== null && !isNaN(localRow.totalMarks)
      ? Math.trunc(localRow.totalMarks)
      : null;
  const localFails =
    localRow.failedSubjects !== undefined &&
    localRow.failedSubjects !== null &&
    !isNaN(localRow.failedSubjects)
      ? Math.trunc(localRow.failedSubjects)
      : null;
  const localGpa =
    localFails === 0 &&
    localRow.gpa !== undefined &&
    localRow.gpa !== null &&
    !isNaN(localRow.gpa)
      ? Number(localRow.gpa.toFixed(GPA_DECIMAL_PLACES))
      : null;
  const localExcluded = localRow.excluded === true;
  const localExempt = localRow.exempt === true;

  return (
    localMarks !== cloudDoc.totalMarks ||
    localFails !== cloudDoc.failedSubjects ||
    localGpa !== cloudDoc.gpa ||
    localExcluded !== cloudDoc.excluded ||
    localExempt !== cloudDoc.exempt
  );
}

/**
 * Formats a Student record for Firestore with explicit null for missing optional numbers,
 * and explicit booleans for excluded/exempt. Never writes student "name" or adds new cloud fields.
 */
function buildStudentCloudPayload(student: Student, uid: string, explicitUpdatedAt?: string) {
  const rawMarks = student.totalMarks;
  const hasValidMarks =
    typeof rawMarks === 'number' &&
    Number.isInteger(rawMarks) &&
    rawMarks >= MIN_TOTAL_MARKS &&
    rawMarks <= MAX_TOTAL_MARKS;

  const rawFails = student.failedSubjects;
  const hasValidFails =
    rawFails !== undefined &&
    rawFails !== null &&
    !isNaN(Number(rawFails));
  const normalizedFails = hasValidFails ? Math.trunc(Number(rawFails)) : null;

  const rawGpa = student.gpa;
  const hasValidGpa =
    normalizedFails === 0 &&
    typeof rawGpa === 'number' &&
    Number.isFinite(rawGpa) &&
    rawGpa >= MIN_GPA &&
    rawGpa <= MAX_GPA;

  const studentTsMs = normalizeTimestampMs(student.updatedAt);
  const resolvedUpdatedAt =
    explicitUpdatedAt ||
    (studentTsMs > 0 && typeof student.updatedAt === 'string' && student.updatedAt.length <= 40
      ? student.updatedAt
      : new Date().toISOString());

  const payload: {
    roll: number;
    section: SectionType;
    totalMarks: number | null;
    failedSubjects: number | null;
    gpa: number | null;
    excluded: boolean;
    exempt: boolean;
    updatedBy: string;
    updatedAt: string;
  } = {
    roll: Math.trunc(Number(student.roll)),
    section: (student.section === 'B' ? 'B' : 'A') as SectionType,
    totalMarks: hasValidMarks ? rawMarks : null,
    failedSubjects: normalizedFails,
    gpa: hasValidGpa ? Number(rawGpa.toFixed(GPA_DECIMAL_PLACES)) : null,
    excluded: student.excluded === true,
    exempt: student.exempt === true,
    updatedBy: uid,
    updatedAt: resolvedUpdatedAt,
  };

  return payload;
}

async function fetchServerSectionDocs(
  workspaceId: string,
  section: SectionType
): Promise<Map<number, CloudStudentDoc>> {
  const studentsPath = `workspaces/${workspaceId}/students`;
  const q = query(
    collection(firestore, 'workspaces', workspaceId, 'students'),
    where('section', '==', section)
  );

  let snap;
  try {
    snap = await withTimeout(
      getDocsFromServer(q),
      12000,
      'ক্লাউড সার্ভারের সাথে সংযোগ করতে সময়সীমা অতিক্রম হয়েছে।'
    );
  } catch (err: unknown) {
    if (getErrorCode(err) === 'permission-denied') {
      handleFirestoreError(err, OperationType.LIST, studentsPath);
    }
    throw new Error(
      extractSyncErrorMessage(
        err,
        'ক্লাউড থেকে ডাটা যাচাই করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।'
      )
    );
  }

  const byRoll = new Map<number, CloudStudentDoc>();
  for (const d of snap.docs) {
    const parsed = parseCloudStudentDoc(d.data());
    if (parsed) {
      byRoll.set(parsed.roll, parsed);
    }
  }
  return byRoll;
}

async function clearDirtyFlagsInSection(section: SectionType): Promise<void> {
  await db.transaction('rw', db.students, async () => {
    const rows = await db.students.where('section').equals(section).toArray();
    for (const row of rows) {
      if (row.id !== undefined && (row.dirty === true || !row.updatedAt)) {
        await db.students.update(row.id, {
          dirty: false,
          updatedAt: row.updatedAt || LEGACY_EPOCH_ISO,
        });
      }
    }
  });
}

async function replaceLocalSectionWithCloudDocs(
  section: SectionType,
  cloudByRoll: Map<number, CloudStudentDoc>
): Promise<void> {
  await db.transaction('rw', db.students, async () => {
    const existingRows = await db.students.where('section').equals(section).toArray();
    const existingByRoll = new Map<number, Student>();
    const duplicateIds: number[] = [];

    for (const row of existingRows) {
      if (!existingByRoll.has(row.roll)) {
        existingByRoll.set(row.roll, row);
      } else if (row.id !== undefined) {
        duplicateIds.push(row.id);
      }
    }

    if (duplicateIds.length > 0) {
      await db.students.bulkDelete(duplicateIds);
    }

    const toAdd: Student[] = [];
    for (let roll = 1; roll <= 200; roll++) {
      const existing = existingByRoll.get(roll);
      const cloudDoc = cloudByRoll.get(roll);

      const nextRecord: Omit<Student, 'id'> = cloudDoc
        ? {
            roll,
            section,
            totalMarks: cloudDoc.totalMarks !== null ? cloudDoc.totalMarks : undefined,
            failedSubjects: cloudDoc.failedSubjects !== null ? cloudDoc.failedSubjects : undefined,
            gpa: cloudDoc.gpa !== null ? cloudDoc.gpa : undefined,
            newRoll: existing?.newRoll,
            category: existing?.category,
            excluded: cloudDoc.excluded === true ? true : undefined,
            exempt: cloudDoc.exempt === true ? true : undefined,
            dirty: false,
            updatedAt: cloudDoc.updatedAt || LEGACY_EPOCH_ISO,
          }
        : {
            roll,
            section,
            totalMarks: undefined,
            failedSubjects: undefined,
            gpa: undefined,
            newRoll: undefined,
            category: undefined,
            excluded: undefined,
            exempt: undefined,
            dirty: false,
            updatedAt: LEGACY_EPOCH_ISO,
          };

      if (existing && existing.id !== undefined) {
        await db.students.update(existing.id, nextRecord);
      } else {
        toAdd.push(nextRecord);
      }
    }

    if (toAdd.length > 0) {
      await db.students.bulkAdd(toAdd);
    }
  });
}

async function uploadStudentRowsChunked(
  workspaceId: string,
  section: SectionType,
  uid: string,
  rowsToUpload: Student[]
): Promise<void> {
  if (rowsToUpload.length === 0) {
    return;
  }

  const CHUNK_SIZE = 10;
  const total = rowsToUpload.length;
  let uploaded = 0;

  setState({
    uploadProgress: { uploaded: 0, total },
    status: 'pending',
  });

  for (let i = 0; i < rowsToUpload.length; i += CHUNK_SIZE) {
    const chunk = rowsToUpload.slice(i, i + CHUNK_SIZE);
    let attempt = 0;
    const maxAttempts = 3;

    while (attempt < maxAttempts) {
      try {
        const batch = writeBatch(firestore);
        const committedMeta: { id?: number; updatedAt: string }[] = [];

        for (const student of chunk) {
          const docId = `${section}_${student.roll}`;
          const ref = doc(firestore, 'workspaces', workspaceId, 'students', docId);
          const payload = buildStudentCloudPayload(student, uid);
          batch.set(ref, payload);
          committedMeta.push({ id: student.id, updatedAt: payload.updatedAt });
        }

        await withTimeout(
          batch.commit(),
          12000,
          'ক্লাউডে ডাটা আপলোড করতে গিয়ে সার্ভার সাড়া দেয়নি (Timeout)।'
        );

        await db.transaction('rw', db.students, async () => {
          for (const item of committedMeta) {
            if (item.id !== undefined) {
              await db.students.update(item.id, {
                dirty: false,
                updatedAt: item.updatedAt,
              });
            }
          }
        });

        uploaded += chunk.length;
        setState({
          uploadProgress: { uploaded, total },
          status: 'pending',
        });
        break;
      } catch (err) {
        attempt++;
        if (attempt >= maxAttempts) {
          setState({ uploadProgress: null, status: isOnline ? 'error' : 'offline' });
          throw new Error(
            extractSyncErrorMessage(
              err,
              'ক্লাউডে ডাটা আপলোড করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।'
            )
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt - 1)));
      }
    }
  }

  setState({ uploadProgress: null });
  await refreshPendingCount(section);
}

/**
 * Uploads only non-empty student records from local Dexie for the teacher's assigned section.
 * Uses small chunked batches of 10 records per writeBatch (<= 20 get() limit in security rules)
 * with exponential backoff retry on failure. Never uploads blank/untouched records.
 */
export async function uploadExistingSectionMarks(
  workspaceId: string,
  section: SectionType,
  uid: string
): Promise<void> {
  const allSectionRows = await db.students
    .where('[section+roll]')
    .between([section, Dexie.minKey], [section, Dexie.maxKey])
    .toArray();
  const nonEmptyRows = allSectionRows.filter(isStudentRecordNonEmpty);
  await uploadStudentRowsChunked(workspaceId, section, uid, nonEmptyRows);
}

/**
 * Syncs any locally dirty records in mySection after pairing (reconnects, reloads, online events).
 * Compares each dirty record's local `updatedAt` against the server's `updatedAt`:
 * - Overwrites cloud ONLY when local `updatedAt` is strictly newer than cloud's `updatedAt`.
 * - If cloud is newer (or equal), keeps cloud's copy locally and sets a small UI notice.
 */
async function flushDirtyLocalRecords(workspaceId: string, mySection: SectionType, uid: string) {
  if (!isOnline) {
    await refreshPendingCount(mySection);
    return;
  }

  let sectionRows = await db.students.where('section').equals(mySection).toArray();

  // Ensure every dirty record has a local-only updatedAt before comparison
  const missingDirtyTs = sectionRows.filter((r) => r.dirty === true && !r.updatedAt);
  if (missingDirtyTs.length > 0) {
    await db.transaction('rw', db.students, async () => {
      for (const row of missingDirtyTs) {
        if (row.id !== undefined) {
          await db.students.update(row.id, { updatedAt: LEGACY_EPOCH_ISO });
        }
      }
    });
    sectionRows = await db.students.where('section').equals(mySection).toArray();
  }

  const dirtyRows = sectionRows.filter((r) => r.dirty === true);
  if (dirtyRows.length === 0) {
    await refreshPendingCount(mySection);
    return;
  }

  let cloudByRoll: Map<number, CloudStudentDoc>;
  try {
    cloudByRoll = await fetchServerSectionDocs(workspaceId, mySection);
  } catch (err) {
    const msg = extractSyncErrorMessage(
      err,
      'অফলাইন পরিবর্তন সিঙ্ক করার আগে ক্লাউড ডাটা যাচাই করা যায়নি।'
    );
    setState({ errorMessage: msg, status: isOnline ? 'error' : 'offline' });
    await refreshPendingCount(mySection);
    return;
  }

  const toUpload: Student[] = [];
  const toApplyCloud: { studentId: number; cloudDoc: CloudStudentDoc; differed: boolean }[] = [];
  const toMarkCleanOnly: { studentId: number; updatedAt: string }[] = [];
  const cloudWonRolls: number[] = [];

  for (const row of dirtyRows) {
    if (row.id === undefined) continue;
    const cloudDoc = cloudByRoll.get(row.roll);
    const localMs = normalizeTimestampMs(row.updatedAt);

    if (!cloudDoc) {
      if (isStudentRecordNonEmpty(row)) {
        toUpload.push(row);
      } else {
        toMarkCleanOnly.push({
          studentId: row.id,
          updatedAt: row.updatedAt || LEGACY_EPOCH_ISO,
        });
      }
      continue;
    }

    const cloudMs = normalizeTimestampMs(cloudDoc.updatedAt);
    const differed = areLocalAndCloudStudentDifferent(row, cloudDoc);

    if (!differed) {
      toMarkCleanOnly.push({
        studentId: row.id,
        updatedAt: cloudDoc.updatedAt || row.updatedAt || LEGACY_EPOCH_ISO,
      });
    } else if (localMs > cloudMs) {
      toUpload.push(row);
    } else {
      toApplyCloud.push({ studentId: row.id, cloudDoc, differed: true });
      cloudWonRolls.push(row.roll);
    }
  }

  try {
    if (toUpload.length > 0) {
      const CHUNK_SIZE = 10;
      for (let i = 0; i < toUpload.length; i += CHUNK_SIZE) {
        const chunk = toUpload.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(firestore);
        const committedMeta: { id?: number; updatedAt: string }[] = [];

        for (const student of chunk) {
          const docId = `${mySection}_${student.roll}`;
          const ref = doc(firestore, 'workspaces', workspaceId, 'students', docId);
          const payload = buildStudentCloudPayload(student, uid);
          batch.set(ref, payload);
          committedMeta.push({ id: student.id, updatedAt: payload.updatedAt });
        }

        await withTimeout(
          batch.commit(),
          12000,
          'অফলাইন পরিবর্তন ক্লাউডে পাঠাতে গিয়ে সার্ভার সাড়া দেয়নি (Timeout)।'
        );

        await db.transaction('rw', db.students, async () => {
          for (const item of committedMeta) {
            if (item.id !== undefined) {
              await db.students.update(item.id, {
                dirty: false,
                updatedAt: item.updatedAt,
              });
            }
          }
        });
      }
    }

    if (toApplyCloud.length > 0 || toMarkCleanOnly.length > 0) {
      await db.transaction('rw', db.students, async () => {
        for (const item of toApplyCloud) {
          const { cloudDoc } = item;
          await db.students.update(item.studentId, {
            totalMarks: cloudDoc.totalMarks !== null ? cloudDoc.totalMarks : undefined,
            failedSubjects: cloudDoc.failedSubjects !== null ? cloudDoc.failedSubjects : undefined,
            gpa: cloudDoc.gpa !== null ? cloudDoc.gpa : undefined,
            excluded: cloudDoc.excluded === true ? true : undefined,
            exempt: cloudDoc.exempt === true ? true : undefined,
            dirty: false,
            updatedAt: cloudDoc.updatedAt || LEGACY_EPOCH_ISO,
          });
        }
        for (const item of toMarkCleanOnly) {
          await db.students.update(item.studentId, {
            dirty: false,
            updatedAt: item.updatedAt,
          });
        }
      });
    }

    if (cloudWonRolls.length > 0) {
      const sortedRolls = [...cloudWonRolls].sort((a, b) => a - b);
      const preview =
        sortedRolls
          .slice(0, 5)
          .map((r) => toBengaliNum(r))
          .join(', ') + (sortedRolls.length > 5 ? '...' : '');
      setState({
        syncNotice: `ক্লাউডে নতুন তথ্য থাকায় ${toBengaliNum(sortedRolls.length)}টি রোলে ক্লাউডের কপি রাখা হয়েছে (রোল: ${preview})।`,
      });
    }
    setState({ errorMessage: null });
  } catch (err) {
    const msg = extractSyncErrorMessage(
      err,
      'অফলাইন পরিবর্তন ক্লাউডে সিঙ্ক করতে ব্যর্থ হয়েছে।'
    );
    setState({ errorMessage: msg, status: isOnline ? 'error' : 'offline' });
  }

  await refreshPendingCount(mySection);
}

/**
 * Attaches real-time Firestore listeners for the workspace metadata and students subcollection.
 * Clears all local rows of the PARTNER's section before applying the cloud snapshot so both
 * phones always show identical data for the partner's section. Never clears MY section locally.
 */
async function attachWorkspaceListeners(
  workspaceId: string,
  mySection: SectionType,
  uid: string,
  options?: { skipInitialFlush?: boolean }
) {
  detachListeners();

  const partnerSection: SectionType = mySection === 'A' ? 'B' : 'A';

  // Consistent data requirement: Clear all local rows of the PARTNER's section back to blank
  // pending state before applying the cloud snapshot. Never clear MY section locally.
  await resetSectionDatabase(partnerSection);

  // 1. Workspace document listener
  let lastProcessedRemoteSettingsKey: string | null = null;
  let isFirstWorkspaceSnapshot = true;
  const wsRef = doc(firestore, 'workspaces', workspaceId);
  workspaceUnsubscribe = onSnapshot(
    wsRef,
    async (snap) => {
      // Do NOT treat "document missing" as a stale pointer when snapshot.metadata.fromCache is true.
      // Only act on a server-confirmed missing document or permission-denied.
      const fromCache = snap.metadata.fromCache;
      if (!snap.exists()) {
        if (!fromCache) {
          await handleStaleWorkspacePointer(uid);
        }
        return;
      }

      const wsData = parseWorkspaceData(snap.data());
      if (!wsData || !wsData.memberUids.includes(uid)) {
        if (!snap.metadata.fromCache) {
          await handleStaleWorkspacePointer(uid);
        }
        return;
      }

      const resolvedMySection: SectionType | null =
        wsData.sectionA?.uid === uid
          ? 'A'
          : wsData.sectionB?.uid === uid
          ? 'B'
          : null;

      if (!resolvedMySection) {
        if (!snap.metadata.fromCache) {
          await handleStaleWorkspacePointer(uid);
        }
        return;
      }

      const partnerMember =
        resolvedMySection === 'A' ? wsData.sectionB : wsData.sectionA;

      const hadPartnerBefore =
        state.workspace?.workspaceId === workspaceId && state.partnerMember !== null;

      let nextPartnerLeft = state.partnerLeft;
      if (partnerMember) {
        nextPartnerLeft = false;
      } else if (hadPartnerBefore) {
        nextPartnerLeft = true;
      } else if (wsData.memberUids.length === 1 && wsData.pairCode) {
        nextPartnerLeft = await checkIfPartnerLeftByPairCode(wsData.pairCode);
      }

      const wasInitialSnapshot = isFirstWorkspaceSnapshot;
      isFirstWorkspaceSnapshot = false;

      // Apply settings ONLY if this snapshot is not a pending local write echo
      // AND the partner wrote the settings.
      const hasPendingLocalWrites = snap.metadata.hasPendingWrites;
      const incomingSettings = wsData.settings;
      const settingsWriterUid = incomingSettings?.updatedBy;
      const isWrittenByPartner = settingsWriterUid
        ? settingsWriterUid !== uid
        : Boolean(wsData.creatorUid && wsData.creatorUid !== uid);
      const settingsKey = incomingSettings
        ? `${settingsWriterUid || 'legacy'}_${incomingSettings.updatedAt || ''}`
        : null;

      if (
        !hasPendingLocalWrites &&
        incomingSettings &&
        isWrittenByPartner &&
        settingsKey !== lastProcessedRemoteSettingsKey
      ) {
        lastProcessedRemoteSettingsKey = settingsKey;
        applyWorkspaceSettingsToLocalStorage(incomingSettings, {
          isInitialSnapshot: wasInitialSnapshot,
        });
      }

      state = {
        ...state,
        workspace: wsData,
        mySection: resolvedMySection,
        partnerMember: partnerMember ?? null,
        partnerLeft: nextPartnerLeft,
      };
      setState({ status: computeConnectionStatus() });
    },
    async (err: unknown) => {
      if (getErrorCode(err) === 'permission-denied') {
        await handleStaleWorkspacePointer(uid);
      } else {
        setState({
          errorMessage: extractSyncErrorMessage(err, 'ওয়ার্কস্পেস সংযোগ বিচ্ছিন্ন হয়েছে।'),
          status: isOnline ? 'error' : 'offline',
        });
      }
    }
  );

  // 2. Students subcollection listener
  const studentsColRef = collection(firestore, 'workspaces', workspaceId, 'students');
  studentsUnsubscribe = onSnapshot(
    studentsColRef,
    async (snapshot) => {
      hasSnapshotPendingWrites = snapshot.metadata.hasPendingWrites;

      const changes = snapshot.docChanges();
      if (changes.length > 0) {
        await db.transaction('rw', db.students, async () => {
          for (const change of changes) {
            const rawData: unknown = change.doc.data();
            if (!isRecord(rawData)) continue;
            const data = rawData;
            const docSection = data.section;
            const docRoll = Number(data.roll);

            if ((docSection !== 'A' && docSection !== 'B') || isNaN(docRoll) || docRoll < 1 || docRoll > 200) {
              continue;
            }

            const localRow = await db.students
              .where('[section+roll]')
              .equals([docSection, docRoll])
              .first();

            if (!localRow || localRow.id === undefined) continue;

            const cloudUpdatedAt =
              typeof data.updatedAt === 'string' && data.updatedAt.trim()
                ? data.updatedAt
                : LEGACY_EPOCH_ISO;

            if (docSection !== mySection) {
              // PARTNER'S SECTION: Always apply incoming snapshot changes
              if (change.type === 'removed') {
                await db.students.update(localRow.id, {
                  totalMarks: undefined,
                  failedSubjects: undefined,
                  gpa: undefined,
                  newRoll: undefined,
                  category: undefined,
                  excluded: undefined,
                  exempt: undefined,
                  dirty: false,
                  updatedAt: LEGACY_EPOCH_ISO,
                });
              } else {
                const nextMarks =
                  data.totalMarks !== null && data.totalMarks !== undefined
                    ? Number(data.totalMarks)
                    : undefined;
                const nextFails =
                  data.failedSubjects !== null && data.failedSubjects !== undefined
                    ? Number(data.failedSubjects)
                    : undefined;
                const nextGpa =
                  data.gpa !== null && data.gpa !== undefined
                    ? Number(data.gpa)
                    : undefined;
                const nextExcluded = data.excluded === true ? true : undefined;
                const nextExempt = data.exempt === true ? true : undefined;

                await db.students.update(localRow.id, {
                  totalMarks: nextMarks,
                  failedSubjects: nextFails,
                  gpa: nextGpa,
                  excluded: nextExcluded,
                  exempt: nextExempt,
                  dirty: false,
                  updatedAt: cloudUpdatedAt,
                });
              }
            } else {
              // MY SECTION:
              // Never allow cloud snapshots to restore pre-reset rows while a local section
              // reset is still pending cloud confirmation.
              if (hasPendingCloudSectionReset(workspaceId, mySection)) {
                continue;
              }

              // Apply incoming snapshot changes ONLY when the local record has
              // no unsent edit (dirty is false) AND the document has no pending local writes,
              // so a late server echo can never overwrite what the teacher is typing.
              const docHasPendingWrites = change.doc.metadata.hasPendingWrites;
              if (!localRow.dirty && !docHasPendingWrites) {
                if (change.type === 'removed') {
                  await db.students.update(localRow.id, {
                    totalMarks: undefined,
                    failedSubjects: undefined,
                    gpa: undefined,
                    newRoll: undefined,
                    category: undefined,
                    excluded: undefined,
                    exempt: undefined,
                    dirty: false,
                    updatedAt: LEGACY_EPOCH_ISO,
                  });
                } else {
                  const nextMarks =
                    data.totalMarks !== null && data.totalMarks !== undefined
                      ? Number(data.totalMarks)
                      : undefined;
                  const nextFails =
                    data.failedSubjects !== null && data.failedSubjects !== undefined
                      ? Number(data.failedSubjects)
                      : undefined;
                  const nextGpa =
                    data.gpa !== null && data.gpa !== undefined
                      ? Number(data.gpa)
                      : undefined;
                  const nextExcluded = data.excluded === true ? true : undefined;
                  const nextExempt = data.exempt === true ? true : undefined;

                  const resolvedGpa =
                    nextFails !== 0 && nextGpa === undefined ? localRow.gpa : nextGpa;

                  if (
                    localRow.totalMarks !== nextMarks ||
                    localRow.failedSubjects !== nextFails ||
                    localRow.gpa !== resolvedGpa ||
                    (localRow.excluded === true) !== (nextExcluded === true) ||
                    (localRow.exempt === true) !== (nextExempt === true) ||
                    localRow.updatedAt !== cloudUpdatedAt
                  ) {
                    await db.students.update(localRow.id, {
                      totalMarks: nextMarks,
                      failedSubjects: nextFails,
                      gpa: resolvedGpa,
                      excluded: nextExcluded,
                      exempt: nextExempt,
                      dirty: false,
                      updatedAt: cloudUpdatedAt,
                    });
                  }
                }
              }
            }
          }
        });
      }

      await refreshPendingCount(mySection);
    },
    async (err: unknown) => {
      if (getErrorCode(err) === 'permission-denied') {
        await handleStaleWorkspacePointer(uid);
      } else {
        setState({
          errorMessage: extractSyncErrorMessage(err, 'শিক্ষার্থীদের ক্লাউড সিঙ্ক ব্যাহত হয়েছে।'),
          status: isOnline ? 'error' : 'offline',
        });
      }
    }
  );

  // If a prior local reset failed to clear cloud, retry cloud clear first before flushing edits
  if (hasPendingCloudSectionReset(workspaceId, mySection)) {
    try {
      await clearMySectionInCloud(mySection);
    } catch {
      // Leave pendingCloudReset active; UI will show retry option and onSnapshot stays guarded
      await refreshPendingCount(mySection);
      return;
    }
  }

  // Flush dirty records ONLY after initial create/join choices are complete (never before decision)
  if (!options?.skipInitialFlush) {
    await flushDirtyLocalRecords(workspaceId, mySection, uid);
  } else {
    await refreshPendingCount(mySection);
  }
}

/**
 * Connects to an existing workspaceId (used on auto-reconnect after sign-in or page reload).
 * Safely cleans up stale pointers if the workspace is server-confirmed missing or user is no longer a member.
 */
async function connectToExistingWorkspace(
  workspaceId: string,
  currentUser: User,
  options?: { skipInitialFlush?: boolean }
) {
  setState({ status: 'connecting', errorMessage: null });
  try {
    const wsRef = doc(firestore, 'workspaces', workspaceId);
    const wsSnap = await getDoc(wsRef);

    const fromCache = wsSnap.metadata.fromCache;
    if (!wsSnap.exists()) {
      if (!fromCache) {
        await handleStaleWorkspacePointer(currentUser.uid);
      }
      return;
    }

    const wsData = parseWorkspaceData(wsSnap.data());
    if (!wsData || !wsData.memberUids.includes(currentUser.uid)) {
      if (!wsSnap.metadata.fromCache) {
        await handleStaleWorkspacePointer(currentUser.uid);
      }
      return;
    }

    const mySection: SectionType | null =
      wsData.sectionA?.uid === currentUser.uid
        ? 'A'
        : wsData.sectionB?.uid === currentUser.uid
        ? 'B'
        : null;

    if (!mySection) {
      if (!wsSnap.metadata.fromCache) {
        await handleStaleWorkspacePointer(currentUser.uid);
      }
      return;
    }

    const partnerMember = mySection === 'A' ? wsData.sectionB : wsData.sectionA;
    const partnerLeft =
      !partnerMember && wsData.memberUids.length === 1 && wsData.pairCode
        ? await checkIfPartnerLeftByPairCode(wsData.pairCode)
        : false;

    localStorage.setItem(LOCAL_WORKSPACE_KEY, workspaceId);

    setState({
      workspace: wsData,
      mySection,
      partnerMember: partnerMember ?? null,
      partnerLeft,
      status: isOnline ? 'synced' : 'offline',
    });

    await attachWorkspaceListeners(workspaceId, mySection, currentUser.uid, options);
  } catch (err: unknown) {
    if (getErrorCode(err) === 'permission-denied') {
      await handleStaleWorkspacePointer(currentUser.uid);
    } else {
      setState({
        errorMessage: extractSyncErrorMessage(err, 'ওয়ার্কস্পেসে সংযোগ করা যায়নি।'),
        status: isOnline ? 'error' : 'offline',
      });
    }
  }
}

/**
 * Initializes Firebase Auth listener, online/offline network listeners, and auto-reconnect.
 */
export function initializeSyncEngine() {
  if (isSyncEngineStarted) return;
  isSyncEngineStarted = true;

  if (typeof window !== 'undefined') {
    window.addEventListener('online', async () => {
      isOnline = true;
      setState({ status: computeConnectionStatus() });
      if (state.workspace && state.mySection && state.user) {
        try {
          if (hasPendingCloudSectionReset(state.workspace.workspaceId, state.mySection)) {
            await clearMySectionInCloud(state.mySection);
          }
          await flushDirtyLocalRecords(state.workspace.workspaceId, state.mySection, state.user.uid);
        } catch (err) {
          setState({
            errorMessage: extractSyncErrorMessage(err, 'অনলাইনে ফেরার পর সিঙ্ক করতে সমস্যা হয়েছে।'),
            status: 'error',
          });
          await refreshPendingCount(state.mySection);
        }
      }
    });
    window.addEventListener('offline', () => {
      isOnline = false;
      setState({ status: computeConnectionStatus() });
    });
  }

  // Handle redirect sign-in result if mobile browser used signInWithRedirect
  getRedirectResult(auth).catch((err) => {
    setState({
      errorMessage: extractGoogleAuthErrorMessage(err),
      isModalOpen: true,
    });
  });

  onAuthStateChanged(auth, async (firebaseUser) => {
    if (!firebaseUser) {
      detachListeners();
      setState({
        authInitialized: true,
        user: null,
        workspace: null,
        mySection: null,
        partnerMember: null,
        partnerLeft: false,
        status: 'unpaired',
        pendingCount: 0,
        uploadProgress: null,
      });
      return;
    }

    const userInfo = {
      uid: firebaseUser.uid,
      displayName:
        firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Teacher',
      email: firebaseUser.email || '',
      photoURL: firebaseUser.photoURL,
    };

    setState({
      authInitialized: true,
      user: userInfo,
    });

    // Auto-reconnect: Check users/{uid} in Firestore (or local fallback)
    let targetWorkspaceId: string | null = null;
    try {
      const userPointerSnap = await getDoc(doc(firestore, 'users', firebaseUser.uid));
      if (userPointerSnap.exists()) {
        const ptrData: unknown = userPointerSnap.data();
        if (isRecord(ptrData) && typeof ptrData.workspaceId === 'string' && ptrData.workspaceId.trim() !== '') {
          targetWorkspaceId = ptrData.workspaceId.trim();
        }
      }
    } catch (err) {
      setState({
        errorMessage: extractSyncErrorMessage(err, 'ব্যবহারকারীর সংযুক্ত ওয়ার্কস্পেস তথ্য পড়া যায়নি।'),
      });
      targetWorkspaceId = localStorage.getItem(LOCAL_WORKSPACE_KEY);
    }

    if (!targetWorkspaceId) {
      targetWorkspaceId = localStorage.getItem(LOCAL_WORKSPACE_KEY);
    }

    if (targetWorkspaceId) {
      await connectToExistingWorkspace(targetWorkspaceId, firebaseUser);
    } else {
      setState({ status: 'unpaired' });
    }
  });
}

export function extractGoogleAuthErrorMessage(err: unknown): string {
  const code = getErrorCode(err);

  if (
    code === 'auth/network-request-failed' ||
    (typeof navigator !== 'undefined' && !navigator.onLine)
  ) {
    return 'ইন্টারনেট সংযোগ না থাকায় Google সাইন-ইন করা যায়নি। সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/user-cancelled') {
    return 'Google সাইন-ইন সম্পূর্ণ হওয়ার আগেই বন্ধ হয়ে গেছে। আবার চেষ্টা করুন।';
  }
  if (code === 'auth/popup-blocked') {
    return 'ব্রাউজার পপ-আপ ব্লক করায় সাইন-ইন সম্পন্ন করা যায়নি। আবার চেষ্টা করুন অথবা Chrome ব্রাউজারে খুলুন।';
  }
  if (
    code === 'auth/operation-not-supported-in-this-environment' ||
    code === 'auth/web-storage-unsupported'
  ) {
    return 'এই ইনস্টল করা অ্যাপ বা ব্রাউজার পরিবেশে সরাসরি সাইন-ইন সমর্থিত নয়। অনুগ্রহ করে Chrome ব্রাউজারে খুলুন।';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'এই ঠিকানা থেকে Google সাইন-ইন অনুমোদিত নয়। অনুগ্রহ করে Chrome ব্রাউজারে খুলে চেষ্টা করুন।';
  }
  if (code === 'auth/too-many-requests') {
    return 'অতিরিক্ত চেষ্টার কারণে সাময়িকভাবে সাইন-ইন বন্ধ আছে। কিছুক্ষণ পর আবার চেষ্টা করুন।';
  }

  return extractSyncErrorMessage(
    err,
    'Google সাইন-ইন সম্পন্ন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
  );
}

/**
 * Signs in with Google using Popup first, falling back to Redirect if popup is blocked or fails.
 */
export async function signInWithGoogle(): Promise<void> {
  setState({ errorMessage: null });
  const startedAt = Date.now();
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (popupErr: unknown) {
    const code = getErrorCode(popupErr);

    if (
      code === 'auth/network-request-failed' ||
      (typeof navigator !== 'undefined' && !navigator.onLine)
    ) {
      const msg = extractGoogleAuthErrorMessage(popupErr);
      setState({ errorMessage: msg });
      throw new Error(msg);
    }

    const isStandalonePwa =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
        (window.navigator as { standalone?: boolean }).standalone === true);

    // If user manually closed a desktop popup after interacting, show clear Bengali error with retry button;
    // otherwise (blocked, unsupported, PWA immediate close, or popup failure) fall back to redirect flow.
    const likelyManualClose =
      code === 'auth/popup-closed-by-user' &&
      !isStandalonePwa &&
      Date.now() - startedAt > 800;

    if (likelyManualClose) {
      const msg = extractGoogleAuthErrorMessage(popupErr);
      setState({ errorMessage: msg });
      throw new Error(msg);
    }

    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (redirectErr: unknown) {
      const msg = extractGoogleAuthErrorMessage(redirectErr || popupErr);
      setState({ errorMessage: msg });
      throw new Error(msg);
    }
  }
}

/**
 * Signs out the current teacher without wiping local Dexie student data.
 */
export async function signOutTeacher(): Promise<void> {
  detachListeners();
  localStorage.removeItem(LOCAL_WORKSPACE_KEY);
  await firebaseSignOut(auth);
  setState({
    user: null,
    workspace: null,
    mySection: null,
    partnerMember: null,
    partnerLeft: false,
    status: 'unpaired',
    pendingCount: 0,
    uploadProgress: null,
    errorMessage: null,
  });
}

/**
 * Creates a new two-teacher workspace, assigns the creator to selectedSection ('A' or 'B'),
 * generates a 6-character pair code, stores users/{uid}.workspaceId, and optionally uploads
 * non-empty local marks for selectedSection in chunked batches.
 */
export async function createWorkspace(
  selectedSection: SectionType,
  uploadExistingMarks: boolean
): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with Google first.');
  }

  setState({ errorMessage: null, status: 'connecting' });

  try {
    // Generate unique 6-character code
    let pairCode = generatePairCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await getDoc(doc(firestore, 'pairCodes', pairCode));
      if (!existing.exists()) break;
      pairCode = generatePairCode();
    }

    const workspaceId = crypto.randomUUID();
    const now = new Date().toISOString();

    const myMemberInfo: SectionMember = {
      uid: currentUser.uid,
      displayName:
        currentUser.displayName || currentUser.email?.split('@')[0] || 'Teacher',
      email: currentUser.email || '',
      joinedAt: now,
    };

    const openSection: SectionType = selectedSection === 'A' ? 'B' : 'A';

    // Explicit null for open section slot (Missing-field safety)
    const workspaceDoc: WorkspaceData = {
      workspaceId,
      pairCode,
      creatorUid: currentUser.uid,
      memberUids: [currentUser.uid],
      sectionA: selectedSection === 'A' ? myMemberInfo : null,
      sectionB: selectedSection === 'B' ? myMemberInfo : null,
      settings: getDefaultSettingsFromLocal(currentUser.uid),
      createdAt: now,
      updatedAt: now,
    };

    const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);

    // 1. Create workspace document
    await setDoc(doc(firestore, 'workspaces', workspaceId), workspaceDoc);

    // 2. Create pairCode lookup document with 24-hour expiration
    await setDoc(doc(firestore, 'pairCodes', pairCode), {
      code: pairCode,
      workspaceId,
      creatorUid: currentUser.uid,
      openSection,
      isFull: false,
      createdAt: now,
      expiresAt,
    });

    // 3. Save users/{uid} pointer for auto-reconnect
    await setUserWorkspacePointer(currentUser.uid, workspaceId, { throwOnFailure: true });

    setState({
      workspace: workspaceDoc,
      mySection: selectedSection,
      partnerMember: null,
      partnerLeft: false,
      status: isOnline ? 'synced' : 'offline',
    });

    // 4. Obey "Upload my existing records" checkbox strictly before attaching listeners
    if (uploadExistingMarks) {
      await uploadExistingSectionMarks(workspaceId, selectedSection, currentUser.uid);
    }
    // Clear any remaining dirty flags on selectedSection so nothing unchosen flushes automatically
    await clearDirtyFlagsInSection(selectedSection);

    // 5. Attach real-time listeners WITHOUT running flushDirtyLocalRecords during create
    await attachWorkspaceListeners(workspaceId, selectedSection, currentUser.uid, {
      skipInitialFlush: true,
    });

    return pairCode;
  } catch (err: unknown) {
    const msg = extractSyncErrorMessage(err, 'Failed to create workspace.');
    setState({ errorMessage: msg, status: 'unpaired' });
    throw new Error(msg);
  }
}

/**
 * Inspects a 6-character pair code before joining so the UI can show the open section
 * and ask whether to upload existing local marks for that section.
 */
export async function inspectPairCode(rawCode: string): Promise<{
  code: string;
  workspaceId: string;
  assignedSection: SectionType;
  alreadyMember: boolean;
}> {
  setState({ errorMessage: null });

  try {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('Please sign in with Google first.');
    }

    const code = rawCode.trim().toUpperCase();
    if (code.length !== 6) {
      throw new Error('Please enter a valid 6-character pair code.');
    }

    const codeSnap = await getDoc(doc(firestore, 'pairCodes', code));
    if (!codeSnap.exists()) {
      throw new Error('Invalid pair code. Please check the 6-character code with your partner.');
    }

    const codeData = parsePairCodeDoc(codeSnap.data());
    if (!codeData) {
      throw new Error('Invalid pair code. Please check the 6-character code with your partner.');
    }

    // Client enforces 24-hour expiration
    const rawExpiresAt = codeData.expiresAt;
    const expiresAtMs =
      rawExpiresAt instanceof Timestamp
        ? rawExpiresAt.toMillis()
        : hasToMillis(rawExpiresAt)
        ? rawExpiresAt.toMillis()
        : typeof rawExpiresAt === 'string'
        ? Date.parse(rawExpiresAt)
        : 0;

    if (expiresAtMs > 0 && Date.now() >= expiresAtMs) {
      throw new Error('এই কোডের মেয়াদ (২৪ ঘণ্টা) শেষ হয়ে গেছে। আপনার পার্টনারকে নতুন কোড তৈরি করতে বলুন।');
    }

    const workspaceId = codeData.workspaceId;

    const wsSnap = await getDoc(doc(firestore, 'workspaces', workspaceId));
    if (!wsSnap.exists()) {
      throw new Error('The workspace for this code no longer exists.');
    }

    const wsData = parseWorkspaceData(wsSnap.data());
    if (!wsData) {
      throw new Error('The workspace for this code no longer exists.');
    }

    // Check if code was superseded by regeneration
    if (wsData.pairCode && wsData.pairCode !== code) {
      throw new Error('এই কোডটি আর কার্যকর নয়। আপনার পার্টনার নতুন কোড তৈরি করেছেন।');
    }

    // Check if current user is already a member (re-entering code on new phone)
    if (wsData.memberUids.includes(currentUser.uid)) {
      const existingSection: SectionType =
        wsData.sectionA?.uid === currentUser.uid ? 'A' : 'B';
      return {
        code,
        workspaceId,
        assignedSection: existingSection,
        alreadyMember: true,
      };
    }

    if (wsData.memberUids.length >= 2) {
      throw new Error('This workspace already has 2 teachers paired and cannot accept a third member.');
    }

    if (codeData.isFull) {
      throw new Error('This code was already used. Ask your partner to tap Regenerate Code.');
    }

    const assignedSection: SectionType =
      wsData.sectionA === null ? 'A' : wsData.sectionB === null ? 'B' : codeData.openSection;

    return {
      code,
      workspaceId,
      assignedSection,
      alreadyMember: false,
    };
  } catch (err: unknown) {
    const msg = getErrorMessage(err, 'Invalid pair code.');
    setState({ errorMessage: msg });
    throw err;
  }
}

async function rollbackPendingWorkspaceJoin(workspaceId: string, uid: string, section: SectionType) {
  const wsRef = doc(firestore, 'workspaces', workspaceId);
  const wsSnap = await getDoc(wsRef);
  if (!wsSnap.exists()) return;
  const latestWs = parseWorkspaceData(wsSnap.data());
  if (!latestWs || !latestWs.memberUids.includes(uid)) return;

  const remainingUids = latestWs.memberUids.filter((id) => id !== uid);
  const now = new Date().toISOString();

  if (section === 'A' && latestWs.sectionA?.uid === uid) {
    await updateDoc(wsRef, {
      memberUids: remainingUids,
      sectionA: null,
      updatedAt: now,
    });
  } else if (section === 'B' && latestWs.sectionB?.uid === uid) {
    await updateDoc(wsRef, {
      memberUids: remainingUids,
      sectionB: null,
      updatedAt: now,
    });
  }
}

async function commitJoinWorkspaceFinish(
  session: Pick<PendingJoinSession, 'code' | 'workspaceId' | 'alreadyMember'>,
  currentUser: User
) {
  if (!session.alreadyMember) {
    // Flip isFull ONLY after teacher confirms & data decision is applied
    await updateDoc(doc(firestore, 'pairCodes', session.code), {
      isFull: true,
    });
  }

  await setUserWorkspacePointer(currentUser.uid, session.workspaceId, { throwOnFailure: true });
  await connectToExistingWorkspace(session.workspaceId, currentUser, { skipInitialFlush: true });
}

/**
 * Phase 1 of joining a workspace:
 * Inspects cloud records for `assignedSection` BEFORE running any `flushDirtyLocalRecords`
 * or modifying local student rows or marking the pairCode full.
 * Returns whether confirmation / conflict resolution is required before completing the join.
 */
export async function prepareJoinWorkspace(
  rawCode: string,
  uploadExistingMarks: boolean
): Promise<
  | { status: 'completed' }
  | { status: 'needs_unticked_confirm'; session: PendingJoinSession }
  | { status: 'needs_conflict_resolution'; session: PendingJoinSession }
> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with Google first.');
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('অফলাইন অবস্থায় পেয়ার করা যাবে না। ইন্টারনেট সংযোগ চালু করে আবার চেষ্টা করুন।');
  }

  setState({ errorMessage: null, status: 'connecting' });

  let joinedWorkspaceTemporarily = false;
  let tempWorkspaceId = '';
  let tempAssignedSection: SectionType = 'A';

  try {
    const info = await inspectPairCode(rawCode);
    const { code, workspaceId, assignedSection, alreadyMember } = info;
    tempWorkspaceId = workspaceId;
    tempAssignedSection = assignedSection;

    if (!alreadyMember) {
      const now = new Date().toISOString();
      const wsSnap = await getDoc(doc(firestore, 'workspaces', workspaceId));
      if (!wsSnap.exists()) {
        throw new Error('এই কোডের ওয়ার্কস্পেস আর পাওয়া যাচ্ছে না।');
      }
      const wsData = parseWorkspaceData(wsSnap.data());
      if (!wsData) {
        throw new Error('এই কোডের ওয়ার্কস্পেস আর পাওয়া যাচ্ছে না।');
      }

      const myMemberInfo: SectionMember = {
        uid: currentUser.uid,
        displayName:
          currentUser.displayName || currentUser.email?.split('@')[0] || 'Teacher',
        email: currentUser.email || '',
        joinedAt: now,
      };

      const updatedMemberUids = [...wsData.memberUids, currentUser.uid];

      // Join workspace membership first so security rules allow reading students for comparison;
      // pairCodes.isFull and users/{uid} are NOT updated until teacher finalizes decision.
      if (assignedSection === 'A') {
        await updateDoc(doc(firestore, 'workspaces', workspaceId), {
          memberUids: updatedMemberUids,
          sectionA: myMemberInfo,
          updatedAt: now,
        });
      } else {
        await updateDoc(doc(firestore, 'workspaces', workspaceId), {
          memberUids: updatedMemberUids,
          sectionB: myMemberInfo,
          updatedAt: now,
        });
      }
      joinedWorkspaceTemporarily = true;
    }

    const cloudByRoll = await fetchServerSectionDocs(workspaceId, assignedSection);
    const cloudDocs = Array.from(cloudByRoll.values());
    const cloudNonEmptyCount = cloudDocs.filter(isCloudStudentNonEmpty).length;

    const localRows = await db.students.where('section').equals(assignedSection).sortBy('roll');
    const localNonEmptyRows = localRows.filter(isStudentRecordNonEmpty);
    const localNonEmptyCount = localNonEmptyRows.length;

    if (!uploadExistingMarks) {
      // Checkbox unticked: never upload local section entries
      if (localNonEmptyCount > 0 && cloudNonEmptyCount > 0) {
        const session: PendingJoinSession = {
          code,
          workspaceId,
          assignedSection,
          alreadyMember,
          uploadExistingMarks: false,
          cloudDocs,
          cloudNonEmptyCount,
          localNonEmptyCount,
          differingRolls: [],
        };
        setState({ status: 'unpaired' });
        return { status: 'needs_unticked_confirm', session };
      }

      // No overlap risk: keep local entries un-uploaded (dirty: false) and apply cloud if cloud has data
      if (cloudNonEmptyCount > 0) {
        await replaceLocalSectionWithCloudDocs(assignedSection, cloudByRoll);
      } else {
        await clearDirtyFlagsInSection(assignedSection);
      }
      await commitJoinWorkspaceFinish({ code, workspaceId, alreadyMember }, currentUser);
      return { status: 'completed' };
    }

    // Checkbox ticked: compare local records with cloud's for the same rolls
    const differingRolls: number[] = [];
    for (const localRow of localNonEmptyRows) {
      const cloudDoc = cloudByRoll.get(localRow.roll);
      if (
        cloudDoc &&
        isCloudStudentNonEmpty(cloudDoc) &&
        areLocalAndCloudStudentDifferent(localRow, cloudDoc)
      ) {
        differingRolls.push(localRow.roll);
      }
    }

    if (differingRolls.length > 0) {
      const session: PendingJoinSession = {
        code,
        workspaceId,
        assignedSection,
        alreadyMember,
        uploadExistingMarks: true,
        cloudDocs,
        cloudNonEmptyCount,
        localNonEmptyCount,
        differingRolls,
      };
      setState({ status: 'unpaired' });
      return { status: 'needs_conflict_resolution', session };
    }

    // Nothing differs or cloud is empty -> upload without asking (skipping rows already identical in cloud)
    const rowsToUpload = localNonEmptyRows.filter((row) => {
      const cloudDoc = cloudByRoll.get(row.roll);
      return !cloudDoc || areLocalAndCloudStudentDifferent(row, cloudDoc);
    });

    if (rowsToUpload.length > 0) {
      await uploadStudentRowsChunked(workspaceId, assignedSection, currentUser.uid, rowsToUpload);
    }
    await clearDirtyFlagsInSection(assignedSection);
    await commitJoinWorkspaceFinish({ code, workspaceId, alreadyMember }, currentUser);
    return { status: 'completed' };
  } catch (err: unknown) {
    if (joinedWorkspaceTemporarily) {
      try {
        await rollbackPendingWorkspaceJoin(tempWorkspaceId, currentUser.uid, tempAssignedSection);
      } catch {
        // Primary error is already reported below
      }
    }
    const msg = extractSyncErrorMessage(err, 'Failed to join workspace.');
    setState({ errorMessage: msg, status: 'unpaired' });
    throw new Error(msg);
  }
}

/**
 * Phase 2 of joining a workspace after the teacher resolves a conflict or confirms replacement.
 */
export async function finalizePendingJoin(
  session: PendingJoinSession,
  decision: 'replace_local_with_cloud' | 'keep_local' | 'keep_cloud'
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with Google first.');
  }

  setState({ errorMessage: null, status: 'connecting' });

  const cloudByRoll = new Map<number, CloudStudentDoc>();
  for (const d of session.cloudDocs) {
    cloudByRoll.set(d.roll, d);
  }

  try {
    if (decision === 'replace_local_with_cloud') {
      await replaceLocalSectionWithCloudDocs(session.assignedSection, cloudByRoll);
    } else if (decision === 'keep_local') {
      const localRows = await db.students
        .where('section')
        .equals(session.assignedSection)
        .sortBy('roll');
      const rowsToUpload = localRows.filter((row) => {
        if (!isStudentRecordNonEmpty(row)) return false;
        const cloudDoc = cloudByRoll.get(row.roll);
        return !cloudDoc || areLocalAndCloudStudentDifferent(row, cloudDoc);
      });
      if (rowsToUpload.length > 0) {
        await uploadStudentRowsChunked(
          session.workspaceId,
          session.assignedSection,
          currentUser.uid,
          rowsToUpload
        );
      }
      await clearDirtyFlagsInSection(session.assignedSection);
    } else if (decision === 'keep_cloud') {
      const diffSet = new Set<number>(session.differingRolls);

      // Apply cloud values locally for all differing rolls
      await db.transaction('rw', db.students, async () => {
        for (const roll of session.differingRolls) {
          const cloudDoc = cloudByRoll.get(roll);
          const localRow = await db.students
            .where({ section: session.assignedSection, roll })
            .first();
          if (localRow && localRow.id !== undefined && cloudDoc) {
            await db.students.update(localRow.id, {
              totalMarks: cloudDoc.totalMarks !== null ? cloudDoc.totalMarks : undefined,
              failedSubjects:
                cloudDoc.failedSubjects !== null ? cloudDoc.failedSubjects : undefined,
              gpa: cloudDoc.gpa !== null ? cloudDoc.gpa : undefined,
              excluded: cloudDoc.excluded === true ? true : undefined,
              exempt: cloudDoc.exempt === true ? true : undefined,
              dirty: false,
              updatedAt: cloudDoc.updatedAt || LEGACY_EPOCH_ISO,
            });
          }
        }
      });

      // Upload remaining non-empty local rolls where cloud had no data
      const localRows = await db.students
        .where('section')
        .equals(session.assignedSection)
        .sortBy('roll');
      const nonConflictingToUpload = localRows.filter((row) => {
        if (diffSet.has(row.roll)) return false;
        if (!isStudentRecordNonEmpty(row)) return false;
        const cloudDoc = cloudByRoll.get(row.roll);
        return !cloudDoc || areLocalAndCloudStudentDifferent(row, cloudDoc);
      });

      if (nonConflictingToUpload.length > 0) {
        await uploadStudentRowsChunked(
          session.workspaceId,
          session.assignedSection,
          currentUser.uid,
          nonConflictingToUpload
        );
      }
      await clearDirtyFlagsInSection(session.assignedSection);
    }

    await commitJoinWorkspaceFinish(session, currentUser);
  } catch (err: unknown) {
    const msg = extractSyncErrorMessage(err, 'জয়েন সম্পন্ন করতে সমস্যা হয়েছে।');
    setState({ errorMessage: msg, status: 'unpaired' });
    throw new Error(msg);
  }
}

/**
 * Cancels an in-progress join cleanly before any student records are overwritten or uploaded.
 */
export async function cancelPendingJoin(session: PendingJoinSession): Promise<void> {
  const currentUser = auth.currentUser;
  setState({ errorMessage: null, status: 'unpaired' });
  if (!currentUser || session.alreadyMember) {
    return;
  }
  try {
    await rollbackPendingWorkspaceJoin(
      session.workspaceId,
      currentUser.uid,
      session.assignedSection
    );
  } catch (err: unknown) {
    const msg = extractSyncErrorMessage(err, 'জয়েন বাতিল করার সময় ওয়ার্কস্পেস থেকে সরানো যায়নি।');
    setState({ errorMessage: msg });
    throw new Error(msg);
  }
}

/**
 * Regenerates a new 6-character pair code for the active workspace (when waiting for partner or after partner left).
 * Immediately invalidates the old code before issuing the new 24-hour code.
 */
export async function regenerateWorkspacePairCode(): Promise<string> {
  const currentUser = auth.currentUser;
  const ws = state.workspace;
  if (!currentUser || !ws) {
    throw new Error('No active workspace.');
  }

  let newCode = generatePairCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await getDoc(doc(firestore, 'pairCodes', newCode));
    if (!existing.exists()) break;
    newCode = generatePairCode();
  }

  const now = new Date().toISOString();
  const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);
  const openSection: SectionType = ws.sectionA === null ? 'A' : 'B';

  // 1. Immediately invalidate the old code
  const oldCode = ws.pairCode;
  if (oldCode && oldCode !== newCode) {
    try {
      await updateDoc(doc(firestore, 'pairCodes', oldCode), { isFull: true });
    } catch {
      // Ignore if update fails
    }
    try {
      await deleteDoc(doc(firestore, 'pairCodes', oldCode));
    } catch {
      // Ignore if delete fails
    }
  }

  // 2. Create the new pairCode doc with 24-hour expiration
  await setDoc(doc(firestore, 'pairCodes', newCode), {
    code: newCode,
    workspaceId: ws.workspaceId,
    creatorUid: currentUser.uid,
    openSection,
    isFull: ws.memberUids.length >= 2,
    createdAt: now,
    expiresAt,
  });

  // 3. Update workspace doc to point to the new code
  await updateDoc(doc(firestore, 'workspaces', ws.workspaceId), {
    pairCode: newCode,
    updatedAt: now,
  });

  setState({ partnerLeft: false });

  return newCode;
}

/**
 * Unpairs the current teacher from the workspace while keeping the current synced copy
 * of both sections locally in Dexie IndexedDB.
 * When the last member leaves (unpair), deletes that workspace's student documents and the workspace document.
 * If cloud deletion fails, shows a clear message and keeps the local data.
 */
export async function unpairFromWorkspace(): Promise<void> {
  const currentUser = auth.currentUser;
  const ws = state.workspace;
  const mySection = state.mySection;

  if (currentUser && ws && mySection) {
    try {
      const wsRef = doc(firestore, 'workspaces', ws.workspaceId);
      const wsSnap = await getDoc(wsRef);
      if (wsSnap.exists()) {
        const latestWs = parseWorkspaceData(wsSnap.data());
        if (latestWs) {
          const remainingUids = latestWs.memberUids.filter(
            (id) => id !== currentUser.uid
          );
          const now = new Date().toISOString();

          if (remainingUids.length === 0) {
            // Last member leaving: delete workspace's student documents and the workspace document
            const studentsColRef = collection(firestore, 'workspaces', ws.workspaceId, 'students');
            const studentsSnap = await withTimeout(
              getDocsFromServer(studentsColRef),
              12000,
              'ক্লাউড থেকে শিক্ষার্থীদের ডাটা যাচাই করতে সময়সীমা অতিক্রম হয়েছে।'
            );

            if (!studentsSnap.empty) {
              const CHUNK_SIZE = 10;
              for (let i = 0; i < studentsSnap.docs.length; i += CHUNK_SIZE) {
                const chunk = studentsSnap.docs.slice(i, i + CHUNK_SIZE);
                const batch = writeBatch(firestore);
                for (const d of chunk) {
                  batch.delete(d.ref);
                }
                await withTimeout(
                  batch.commit(),
                  12000,
                  'ক্লাউড থেকে শিক্ষার্থীদের ডাটা মুছতে সময়সীমা অতিক্রম হয়েছে।'
                );
              }
            }

            if (latestWs.pairCode) {
              try {
                await deleteDoc(doc(firestore, 'pairCodes', latestWs.pairCode));
              } catch {
                // Ignore if already deleted
              }
            }

            await withTimeout(
              deleteDoc(wsRef),
              12000,
              'ক্লাউড থেকে ওয়ার্কস্পেস মুছতে সময়সীমা অতিক্রম হয়েছে।'
            );
          } else {
            // Strict self-unpair update: only modify memberUids, own section slot (to null), and updatedAt
            if (mySection === 'A') {
              await updateDoc(wsRef, {
                memberUids: remainingUids,
                sectionA: null,
                updatedAt: now,
              });
            } else {
              await updateDoc(wsRef, {
                memberUids: remainingUids,
                sectionB: null,
                updatedAt: now,
              });
            }
          }
        }
      }
    } catch (err) {
      const msg = extractSyncErrorMessage(
        err,
        'ক্লাউড থেকে ওয়ার্কস্পেস বা ডাটা মুছে ফেলা যায়নি। স্থানীয় ডাটা সুরক্ষিত রাখা হয়েছে।'
      );
      setState({ errorMessage: msg });
      throw new Error(msg);
    }
  }

  detachListeners();

  if (currentUser) {
    await setUserWorkspacePointer(currentUser.uid, null, { throwOnFailure: true });
  }

  // Clear dirty flags locally while keeping all student marks from both sections intact
  await db.transaction('rw', db.students, async () => {
    const dirtyStudents = await db.students
      .filter((s) => s.dirty === true)
      .toArray();
    for (const s of dirtyStudents) {
      if (s.id !== undefined) {
        await db.students.update(s.id, { dirty: false });
      }
    }
  });

  setState({
    workspace: null,
    mySection: null,
    partnerMember: null,
    partnerLeft: false,
    status: 'unpaired',
    pendingCount: 0,
    uploadProgress: null,
    errorMessage: null,
    syncNotice: null,
  });
}

/**
 * Clears all data on this phone (both sections A and B, stored top-3 names),
 * detaches listeners, and resets local state to clean state without touching partner's cloud copy.
 */
export async function clearAllLocalPhoneData(): Promise<void> {
  const currentUser = auth.currentUser;
  if (state.workspace && currentUser) {
    try {
      await unpairFromWorkspace();
    } catch {
      detachListeners();
      if (currentUser) {
        await setUserWorkspacePointer(currentUser.uid, null);
      }
    }
  } else {
    detachListeners();
    if (currentUser) {
      await setUserWorkspacePointer(currentUser.uid, null);
    }
  }

  await resetDatabase();
  await db.snapshots.clear();
  clearStoredTopNames({ mySection: null });
  [
    'minMarks',
    'maxFailedSubjects',
    'specConsSortMode',
    'examType',
    'examYear',
    'className',
    'sectionName',
    'class10Section',
    'teacher1',
    'teacher2',
    LOCAL_WORKSPACE_KEY,
  ].forEach((k) => localStorage.removeItem(k));
  window.dispatchEvent(new CustomEvent('eduresult-backup-restored'));

  setState({
    workspace: null,
    mySection: null,
    partnerMember: null,
    partnerLeft: false,
    status: 'unpaired',
    pendingCount: 0,
    uploadProgress: null,
    errorMessage: null,
    syncNotice: null,
  });
}

/**
 * Called by StudentRow when the teacher edits a student in their own section.
 * Writes explicit null for missing optional fields, respects offline mode so stale
 * queued writes never bypass post-reconnect timestamp resolution, and surfaces errors clearly.
 */
export async function syncSingleStudentToCloud(
  section: string,
  roll: number
): Promise<void> {
  const currentUser = auth.currentUser;
  const ws = state.workspace;
  const mySection = state.mySection;

  if (!currentUser || !ws || !mySection || section !== mySection) {
    return;
  }

  try {
    await refreshPendingCount(mySection);

    // When offline, keep record dirty in Dexie with its local updatedAt so online reconnect
    // compares timestamps against the server rather than pushing a blind SDK queue mutation.
    if (!isOnline) {
      return;
    }

    const localStudent = await db.students
      .where('[section+roll]')
      .equals([section, roll])
      .first();
    if (!localStudent || localStudent.id === undefined) return;

    const capturedMarks = localStudent.totalMarks;
    const capturedFails = localStudent.failedSubjects;
    const capturedGpa = localStudent.gpa;
    const capturedExcluded = localStudent.excluded === true;
    const capturedExempt = localStudent.exempt === true;

    const docId = `${section}_${roll}`;
    const ref = doc(firestore, 'workspaces', ws.workspaceId, 'students', docId);
    const payload = buildStudentCloudPayload(localStudent, currentUser.uid);

    await withTimeout(
      setDoc(ref, payload),
      12000,
      `রোল ${toBengaliNum(roll)}-এর তথ্য ক্লাউডে সেভ করতে সময়সীমা অতিক্রম হয়েছে।`
    );

    // Clear dirty=false only if the local row hasn't been edited again while setDoc was in flight
    const latestLocal = await db.students.get(localStudent.id);
    if (
      latestLocal &&
      latestLocal.totalMarks === capturedMarks &&
      latestLocal.failedSubjects === capturedFails &&
      latestLocal.gpa === capturedGpa &&
      (latestLocal.excluded === true) === capturedExcluded &&
      (latestLocal.exempt === true) === capturedExempt
    ) {
      await db.students.update(localStudent.id, {
        dirty: false,
        updatedAt: payload.updatedAt,
      });
    }

    state = { ...state, errorMessage: null };
  } catch (err) {
    const msg = extractSyncErrorMessage(
      err,
      `রোল ${toBengaliNum(roll)}-এর তথ্য ক্লাউডে সেভ করা যায়নি।`
    );
    state = { ...state, errorMessage: msg };
    setState({ status: isOnline ? 'error' : 'offline' });
  } finally {
    await refreshPendingCount(mySection);
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Extracts a clean human-readable Bengali message from any Firestore or Error object
 * (including JSON-encoded FirestoreErrorInfo errors).
 */
export function extractSyncErrorMessage(err: unknown, fallback = 'ক্লাউড সিঙ্ক ব্যর্থ হয়েছে।'): string {
  if (!err) return fallback;
  let raw = err instanceof Error ? err.message : String(err);
  if (raw.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && typeof parsed.error === 'string' && parsed.error.trim()) {
        raw = parsed.error;
      }
    } catch {
      // Ignore JSON parse fallback
    }
  }

  // Keep messages that are already written in Bengali
  if (/[\u0980-\u09FF]/.test(raw)) {
    return raw;
  }

  const lower = raw.toLowerCase();
  if (lower.includes('permission') || lower.includes('insufficient')) {
    return 'ক্লাউডে সেভ করার অনুমতি নেই (Permission Denied)। আবার পেয়ার বা সাইন-ইন করে চেষ্টা করুন।';
  }
  if (lower.includes('quota') || lower.includes('resource-exhausted')) {
    return 'ক্লাউড ডাটাবেসের দৈনিক সীমা (Quota) পূর্ণ হয়েছে।';
  }
  if (lower.includes('unauthenticated') || lower.includes('auth')) {
    return 'সেশন মেয়াদোত্তীর্ণ হয়েছে। অনুগ্রহ করে পুনরায় Google সাইন-ইন করুন।';
  }
  if (lower.includes('offline')) {
    return 'ইন্টারনেট সংযোগ নেই (অফলাইন)। অনলাইনে এসে আবার চেষ্টা করুন।';
  }
  if (lower.includes('deadline') || lower.includes('timeout') || lower.includes('timed out')) {
    return 'ক্লাউড সার্ভারের সাথে সংযোগ করতে সময়সীমা অতিক্রম হয়েছে।';
  }
  if (lower.includes('unavailable') || lower.includes('network') || lower.includes('fetch')) {
    return 'নেটওয়ার্ক সমস্যার কারণে ক্লাউডের সাথে সংযোগ করা যায়নি।';
  }

  return fallback;
}

/**
 * Clears all student documents for the teacher's assigned section in Firestore
 * (in chunks of 10 deletes per writeBatch) using server-verified reads/commits.
 * Throws on offline, timeout, permission, or network error so the caller can alert the teacher.
 */
export async function clearMySectionInCloud(section: SectionType): Promise<void> {
  const currentUser = auth.currentUser;
  const ws = state.workspace;
  const mySection = state.mySection;

  if (!currentUser || !ws || !mySection || section !== mySection) {
    return;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const offlineMsg =
      'ইন্টারনেট সংযোগ নেই (অফলাইন)। ক্লাউড থেকে ডাটা মুছা যায়নি — অনলাইনে এসে আবার চেষ্টা করুন।';
    state = { ...state, errorMessage: offlineMsg };
    setState({ status: 'offline' });
    throw new Error(offlineMsg);
  }

  const studentsPath = `workspaces/${ws.workspaceId}/students`;
  const q = query(
    collection(firestore, 'workspaces', ws.workspaceId, 'students'),
    where('section', '==', section)
  );

  let snap;
  try {
    snap = await withTimeout(
      getDocsFromServer(q),
      12000,
      'ক্লাউড সার্ভারের সাথে সংযোগ করতে সময়সীমা অতিক্রম হয়েছে।'
    );
  } catch (err: unknown) {
    const msg = extractSyncErrorMessage(
      err,
      'ক্লাউড থেকে ডাটা যাচাই করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।'
    );
    state = { ...state, errorMessage: msg };
    setState({ status: isOnline ? 'error' : 'offline' });
    if (getErrorCode(err) === 'permission-denied') {
      handleFirestoreError(err, OperationType.LIST, studentsPath);
    }
    throw new Error(msg);
  }

  if (!snap.empty) {
    const docs = snap.docs;
    const CHUNK_SIZE = 10;
    for (let i = 0; i < docs.length; i += CHUNK_SIZE) {
      const chunk = docs.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(firestore);
      for (const d of chunk) {
        batch.delete(d.ref);
      }
      try {
        await withTimeout(
          batch.commit(),
          12000,
          'ক্লাউড ডাটা মুছতে গিয়ে সার্ভার সাড়া দেয়নি (Timeout)।'
        );
      } catch (err: unknown) {
        const msg = extractSyncErrorMessage(
          err,
          'ক্লাউড থেকে সব ডাটা মুছে ফেলা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
        );
        state = { ...state, errorMessage: msg };
        setState({ status: isOnline ? 'error' : 'offline' });
        if (getErrorCode(err) === 'permission-denied') {
          handleFirestoreError(err, OperationType.DELETE, studentsPath);
        }
        throw new Error(msg);
      }
    }
  }

  // Server delete confirmed: clear pending reset guard and clear dirty=false only on rows
  // that are still empty (preserving any new marks entered after local reset).
  clearPendingCloudSectionReset(ws.workspaceId, section);

  await db.transaction('rw', db.students, async () => {
    const sectionRows = await db.students.where('section').equals(section).toArray();
    for (const row of sectionRows) {
      if (row.id !== undefined && row.dirty === true && !isStudentRecordNonEmpty(row)) {
        await db.students.update(row.id, { dirty: false });
      }
    }
  });

  setState({ errorMessage: null });
  await refreshPendingCount(section);
}

/**
 * Resets the paired teacher's own section locally FIRST while setting a persistent
 * sync guard so onSnapshot cannot silently restore pre-reset cloud rows, then clears
 * the section in Firestore inside try/catch.
 */
export async function resetMySectionWithCloudSync(section: SectionType): Promise<void> {
  const ws = state.workspace;
  const mySection = state.mySection;

  if (!ws || !mySection || section !== mySection) {
    await resetSectionDatabase(section);
    return;
  }

  markPendingCloudSectionReset(ws.workspaceId, section);
  await resetSectionDatabase(section, { markClearedAsDirty: true });
  await refreshPendingCount(section);

  await clearMySectionInCloud(section);
}

/**
 * Flushes locally dirty records for the signed-in teacher's section (e.g. after restoring a backup).
 */
export async function triggerDirtySyncForMySection(): Promise<void> {
  const currentUser = auth.currentUser;
  const ws = state.workspace;
  const mySection = state.mySection;

  if (!ws || !mySection) return;

  await refreshPendingCount(mySection);

  if (!currentUser || !isOnline) {
    return;
  }

  if (hasPendingCloudSectionReset(ws.workspaceId, mySection)) {
    try {
      await clearMySectionInCloud(mySection);
    } catch (err) {
      const msg = extractSyncErrorMessage(
        err,
        'ক্লাউড থেকে সেকশন রিসেট সম্পন্ন করা যায়নি।'
      );
      state = { ...state, errorMessage: msg };
      setState({ status: isOnline ? 'error' : 'offline' });
      return;
    }
  }

  await flushDirtyLocalRecords(ws.workspaceId, mySection, currentUser.uid);
}

/**
 * Manual retry triggered by the teacher from the sync badge or error banner.
 * Retries pending cloud section reset first (if any) and then flushes dirty local records.
 */
export async function retryCloudSync(): Promise<void> {
  const currentUser = auth.currentUser;
  const ws = state.workspace;
  const mySection = state.mySection;

  if (!ws || !mySection) return;

  if (!currentUser) {
    state = {
      ...state,
      errorMessage: 'ক্লাউড সিঙ্ক করতে অনুগ্রহ করে Google অ্যাকাউন্টে সাইন-ইন করুন।',
    };
    setState({ status: 'error' });
    return;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    isOnline = false;
    state = {
      ...state,
      errorMessage: 'ইন্টারনেট সংযোগ নেই। অনলাইনে এসে আবার চেষ্টা করুন।',
    };
    setState({ status: 'offline' });
    await refreshPendingCount(mySection);
    return;
  }

  isOnline = true;
  state = { ...state, errorMessage: null, isRetryingSync: true };
  setState({ status: 'pending' });

  try {
    if (hasPendingCloudSectionReset(ws.workspaceId, mySection)) {
      await clearMySectionInCloud(mySection);
    }
    await flushDirtyLocalRecords(ws.workspaceId, mySection, currentUser.uid);
  } catch (err) {
    const msg = extractSyncErrorMessage(
      err,
      'ক্লাউডে সিঙ্ক করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
    );
    state = { ...state, errorMessage: msg };
    setState({ status: isOnline ? 'error' : 'offline' });
  } finally {
    state = { ...state, isRetryingSync: false };
    await refreshPendingCount(mySection);
  }
}

/**
 * Syncs print and ranking settings from ResultsView across the paired workspace.
 */
export async function syncWorkspaceSettingsToCloud(
  partialSettings: Partial<Omit<WorkspaceSettings, 'updatedAt' | 'updatedBy'>>
): Promise<void> {
  const currentUser = auth.currentUser;
  const ws = state.workspace;
  if (!currentUser || !ws) return;

  const cur = ws.settings || getDefaultSettingsFromLocal(currentUser.uid);
  const nextMaxFailed =
    partialSettings.maxFailedSubjects !== undefined
      ? parseMaxFailedSubjects(partialSettings.maxFailedSubjects)
      : parseMaxFailedSubjects(cur.maxFailedSubjects);

  const nextSectionName = sanitizeSharedSectionName(
    partialSettings.sectionName ?? cur.sectionName
  );
  const curSectionName = sanitizeSharedSectionName(cur.sectionName);

  const nextLastRollA =
    partialSettings.lastRollA !== undefined
      ? (parseLastRoll(partialSettings.lastRollA) ?? undefined)
      : (parseLastRoll(cur.lastRollA) ?? undefined);
  const nextLastRollB =
    partialSettings.lastRollB !== undefined
      ? (parseLastRoll(partialSettings.lastRollB) ?? undefined)
      : (parseLastRoll(cur.lastRollB) ?? undefined);

  const newSettings = {
    minMarks: partialSettings.minMarks ?? cur.minMarks,
    maxFailedSubjects: nextMaxFailed,
    specConsSortMode: partialSettings.specConsSortMode ?? cur.specConsSortMode,
    examType: partialSettings.examType ?? cur.examType,
    examYear: partialSettings.examYear ?? cur.examYear ?? getDefaultExamYear(),
    className: partialSettings.className ?? cur.className,
    sectionName: nextSectionName,
    teacher1: partialSettings.teacher1 ?? cur.teacher1,
    teacher2: partialSettings.teacher2 ?? cur.teacher2,
    ...(nextLastRollA !== undefined ? { lastRollA: nextLastRollA } : {}),
    ...(nextLastRollB !== undefined ? { lastRollB: nextLastRollB } : {}),
  };

  if (
    cur &&
    cur.minMarks === newSettings.minMarks &&
    parseMaxFailedSubjects(cur.maxFailedSubjects) === newSettings.maxFailedSubjects &&
    cur.specConsSortMode === newSettings.specConsSortMode &&
    cur.examType === newSettings.examType &&
    (cur.examYear ?? getDefaultExamYear()) === newSettings.examYear &&
    cur.className === newSettings.className &&
    curSectionName === newSettings.sectionName &&
    cur.teacher1 === newSettings.teacher1 &&
    cur.teacher2 === newSettings.teacher2 &&
    (parseLastRoll(cur.lastRollA) ?? undefined) === nextLastRollA &&
    (parseLastRoll(cur.lastRollB) ?? undefined) === nextLastRollB
  ) {
    return;
  }

  const now = new Date().toISOString();
  const writtenSettings: WorkspaceSettings = {
    ...newSettings,
    updatedBy: currentUser.uid,
    updatedAt: now,
  };

  try {
    await updateDoc(doc(firestore, 'workspaces', ws.workspaceId), {
      settings: writtenSettings,
      updatedAt: now,
    });
    if (state.errorMessage) {
      state = { ...state, errorMessage: null };
      setState({ status: computeConnectionStatus() });
    }
  } catch (err) {
    const msg = extractSyncErrorMessage(err, 'সেটিংস ক্লাউডে সিঙ্ক করা যায়নি।');
    state = { ...state, errorMessage: msg };
    setState({ status: isOnline ? 'error' : 'offline' });
  }
}
