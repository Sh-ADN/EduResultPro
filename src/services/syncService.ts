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
  getDocs,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, googleProvider, firestore } from '../firebase';
import {
  db,
  resetSectionDatabase,
  isStudentRecordNonEmpty,
  type Student,
} from '../db';

export type SectionType = 'A' | 'B';

export interface SectionMember {
  uid: string;
  displayName: string;
  email: string;
  joinedAt: string;
}

export interface WorkspaceSettings {
  minMarks: number;
  specConsSortMode: 'marks' | 'failed_then_marks';
  examType: string;
  className: string;
  sectionName: string;
  teacher1: string;
  teacher2: string;
  updatedAt: string;
}

export interface WorkspaceData {
  workspaceId: string;
  pairCode: string;
  creatorUid: string;
  memberUids: string[];
  sectionA: SectionMember | null;
  sectionB: SectionMember | null;
  settings: WorkspaceSettings;
  createdAt: string;
  updatedAt: string;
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
  uploadProgress: { uploaded: number; total: number } | null;
  errorMessage: string | null;
  isModalOpen: boolean;
}

const LOCAL_WORKSPACE_KEY = 'eduresult_sync_workspace_id';
const PAIR_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

let state: SyncState = {
  authInitialized: false,
  user: null,
  workspace: null,
  mySection: null,
  partnerMember: null,
  partnerLeft: false,
  status: 'unpaired',
  pendingCount: 0,
  uploadProgress: null,
  errorMessage: null,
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

// Track active Firestore snapshot unsubscribers
let workspaceUnsubscribe: Unsubscribe | null = null;
let studentsUnsubscribe: Unsubscribe | null = null;
let isSyncEngineStarted = false;
let isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
let hasSnapshotPendingWrites = false;

function computeConnectionStatus(): SyncConnectionStatus {
  if (!state.workspace || !state.mySection) return 'unpaired';
  if (!isOnline) return 'offline';
  if (state.uploadProgress !== null || state.pendingCount > 0 || hasSnapshotPendingWrites) {
    return 'pending';
  }
  return 'synced';
}

async function refreshPendingCount(mySection: SectionType | null) {
  if (!mySection || !state.workspace) {
    setState({ pendingCount: 0, status: computeConnectionStatus() });
    return;
  }
  try {
    const sectionRows = await db.students.where('section').equals(mySection).toArray();
    const dirtyCount = sectionRows.filter((r) => r.dirty === true).length;
    state = { ...state, pendingCount: dirtyCount };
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

function getDefaultSettingsFromLocal(): WorkspaceSettings {
  const savedClass = localStorage.getItem('className');
  return {
    minMarks: Number(localStorage.getItem('minMarks') || 0),
    specConsSortMode:
      (localStorage.getItem('specConsSortMode') as 'marks' | 'failed_then_marks') || 'marks',
    examType: localStorage.getItem('examType') ?? 'বার্ষিক পরীক্ষা',
    className: savedClass || '৬ষ্ঠ',
    sectionName: localStorage.getItem('sectionName') ?? '(ক+খ)',
    teacher1: localStorage.getItem('teacher1') || '',
    teacher2: localStorage.getItem('teacher2') || '',
    updatedAt: new Date().toISOString(),
  };
}

function applyWorkspaceSettingsToLocalStorage(settings?: WorkspaceSettings) {
  if (!settings) return;
  localStorage.setItem('minMarks', String(settings.minMarks ?? 0));
  localStorage.setItem('specConsSortMode', settings.specConsSortMode || 'marks');
  localStorage.setItem('examType', settings.examType ?? 'বার্ষিক পরীক্ষা');
  localStorage.setItem('className', settings.className || '৬ষ্ঠ');
  localStorage.setItem('sectionName', settings.sectionName ?? '(ক+খ)');
  localStorage.setItem('teacher1', settings.teacher1 ?? '');
  localStorage.setItem('teacher2', settings.teacher2 ?? '');
  window.dispatchEvent(new CustomEvent('eduresult-settings-synced', { detail: settings }));
}

async function setUserWorkspacePointer(uid: string, workspaceId: string | null) {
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
    console.warn('Could not update user workspace pointer:', err);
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
async function checkIfPartnerLeftByPairCode(pairCode: string): Promise<boolean> {
  if (!pairCode) return false;
  try {
    const codeSnap = await getDoc(doc(firestore, 'pairCodes', pairCode));
    if (!codeSnap.exists()) return true;
    return codeSnap.data()?.isFull === true;
  } catch {
    return false;
  }
}

/**
 * Formats a Student record for Firestore with explicit null for missing optional numbers
 * and strictly the 7 allowed keys.
 */
function buildStudentCloudPayload(student: Student, uid: string) {
  const hasValidMarks =
    student.totalMarks !== undefined &&
    student.totalMarks !== null &&
    !isNaN(Number(student.totalMarks));
  const hasValidFails =
    student.failedSubjects !== undefined &&
    student.failedSubjects !== null &&
    !isNaN(Number(student.failedSubjects));
  const hasValidGpa =
    student.gpa !== undefined &&
    student.gpa !== null &&
    !isNaN(Number(student.gpa));

  return {
    roll: Math.trunc(Number(student.roll)),
    section: (student.section === 'B' ? 'B' : 'A') as SectionType,
    name: (student.name ?? '').slice(0, 120),
    totalMarks: hasValidMarks ? Math.trunc(Number(student.totalMarks)) : null,
    failedSubjects: hasValidFails ? Math.trunc(Number(student.failedSubjects)) : null,
    gpa: hasValidGpa ? Number(Number(student.gpa).toFixed(2)) : null,
    updatedBy: uid,
    updatedAt: new Date().toISOString(),
  };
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
  const allSectionRows = await db.students.where('section').equals(section).sortBy('roll');
  const nonEmptyRows = allSectionRows.filter(isStudentRecordNonEmpty);

  if (nonEmptyRows.length === 0) {
    return;
  }

  const CHUNK_SIZE = 10;
  const total = nonEmptyRows.length;
  let uploaded = 0;

  setState({
    uploadProgress: { uploaded: 0, total },
    status: 'pending',
  });

  for (let i = 0; i < nonEmptyRows.length; i += CHUNK_SIZE) {
    const chunk = nonEmptyRows.slice(i, i + CHUNK_SIZE);
    let attempt = 0;
    const maxAttempts = 3;

    while (attempt < maxAttempts) {
      try {
        const batch = writeBatch(firestore);
        for (const student of chunk) {
          const docId = `${section}_${student.roll}`;
          const ref = doc(firestore, 'workspaces', workspaceId, 'students', docId);
          batch.set(ref, buildStudentCloudPayload(student, uid));
        }
        await batch.commit();

        // Clear dirty flag locally for committed chunk
        await db.transaction('rw', db.students, async () => {
          for (const student of chunk) {
            if (student.id !== undefined) {
              await db.students.update(student.id, { dirty: false });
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
          setState({ uploadProgress: null, status: computeConnectionStatus() });
          throw err;
        }
        // Exponential backoff (400ms, 800ms)
        await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt - 1)));
      }
    }
  }

  setState({ uploadProgress: null });
  await refreshPendingCount(section);
}

/**
 * Syncs any locally dirty records in mySection that were edited while offline or before reconnect.
 * Never uploads blank/untouched records unless explicitly marked dirty by a real teacher edit.
 */
async function flushDirtyLocalRecords(workspaceId: string, mySection: SectionType, uid: string) {
  const sectionRows = await db.students.where('section').equals(mySection).toArray();
  const dirtyRows = sectionRows.filter((r) => r.dirty === true);
  if (dirtyRows.length === 0) return;

  const CHUNK_SIZE = 10;
  for (let i = 0; i < dirtyRows.length; i += CHUNK_SIZE) {
    const chunk = dirtyRows.slice(i, i + CHUNK_SIZE);
    try {
      const batch = writeBatch(firestore);
      for (const student of chunk) {
        const docId = `${mySection}_${student.roll}`;
        const ref = doc(firestore, 'workspaces', workspaceId, 'students', docId);
        batch.set(ref, buildStudentCloudPayload(student, uid));
      }
      await batch.commit();
      await db.transaction('rw', db.students, async () => {
        for (const student of chunk) {
          if (student.id !== undefined) {
            await db.students.update(student.id, { dirty: false });
          }
        }
      });
    } catch (err) {
      console.warn('Deferred dirty chunk sync (will retry via local cache):', err);
    }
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
  uid: string
) {
  detachListeners();

  const partnerSection: SectionType = mySection === 'A' ? 'B' : 'A';

  // Consistent data requirement: Clear all local rows of the PARTNER's section back to blank
  // pending state before applying the cloud snapshot. Never clear MY section locally.
  await resetSectionDatabase(partnerSection);

  // 1. Workspace document listener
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

      const wsData = snap.data() as WorkspaceData;
      if (!Array.isArray(wsData.memberUids) || !wsData.memberUids.includes(uid)) {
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

      applyWorkspaceSettingsToLocalStorage(wsData.settings);

      state = {
        ...state,
        workspace: wsData,
        mySection: resolvedMySection,
        partnerMember: partnerMember ?? null,
        partnerLeft: nextPartnerLeft,
      };
      setState({ status: computeConnectionStatus() });
    },
    async (err: any) => {
      if (err?.code === 'permission-denied') {
        await handleStaleWorkspacePointer(uid);
      } else {
        console.error('Workspace listener error:', err);
        setState({ status: isOnline ? 'error' : 'offline' });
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
            const data = change.doc.data();
            const docSection = data.section as SectionType;
            const docRoll = Number(data.roll);

            if (!docSection || isNaN(docRoll) || docRoll < 1 || docRoll > 200) {
              continue;
            }

            const localRow = await db.students
              .where({ section: docSection, roll: docRoll })
              .first();

            if (!localRow || localRow.id === undefined) continue;

            if (docSection !== mySection) {
              // PARTNER'S SECTION: Always apply incoming snapshot changes
              if (change.type === 'removed') {
                await db.students.update(localRow.id, {
                  name: '',
                  totalMarks: undefined,
                  failedSubjects: undefined,
                  gpa: undefined,
                  newRoll: undefined,
                  category: undefined,
                  dirty: false,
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
                const nextName = typeof data.name === 'string' ? data.name : '';

                await db.students.update(localRow.id, {
                  name: nextName,
                  totalMarks: nextMarks,
                  failedSubjects: nextFails,
                  gpa: nextGpa,
                  dirty: false,
                });
              }
            } else {
              // MY SECTION: Apply incoming snapshot changes ONLY when the local record has
              // no unsent edit (dirty is false) AND the document has no pending local writes,
              // so a late server echo can never overwrite what the teacher is typing.
              const docHasPendingWrites = change.doc.metadata.hasPendingWrites;
              if (!localRow.dirty && !docHasPendingWrites) {
                if (change.type === 'removed') {
                  await db.students.update(localRow.id, {
                    name: '',
                    totalMarks: undefined,
                    failedSubjects: undefined,
                    gpa: undefined,
                    newRoll: undefined,
                    category: undefined,
                    dirty: false,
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
                  const nextName = typeof data.name === 'string' ? data.name : '';

                  if (
                    localRow.name !== nextName ||
                    localRow.totalMarks !== nextMarks ||
                    localRow.failedSubjects !== nextFails ||
                    localRow.gpa !== nextGpa
                  ) {
                    await db.students.update(localRow.id, {
                      name: nextName,
                      totalMarks: nextMarks,
                      failedSubjects: nextFails,
                      gpa: nextGpa,
                      dirty: false,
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
    async (err: any) => {
      if (err?.code === 'permission-denied') {
        await handleStaleWorkspacePointer(uid);
      } else {
        console.error('Students snapshot error:', err);
      }
    }
  );

  // Flush any dirty records in mySection that were edited locally
  await flushDirtyLocalRecords(workspaceId, mySection, uid);
}

/**
 * Connects to an existing workspaceId (used on auto-reconnect after sign-in or page reload).
 * Safely cleans up stale pointers if the workspace is server-confirmed missing or user is no longer a member.
 */
async function connectToExistingWorkspace(workspaceId: string, currentUser: User) {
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

    const wsData = wsSnap.data() as WorkspaceData;
    if (!Array.isArray(wsData.memberUids) || !wsData.memberUids.includes(currentUser.uid)) {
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

    await attachWorkspaceListeners(workspaceId, mySection, currentUser.uid);
  } catch (err: any) {
    if (err?.code === 'permission-denied') {
      await handleStaleWorkspacePointer(currentUser.uid);
    } else {
      console.error('Failed to connect to workspace:', err);
      setState({ status: isOnline ? 'error' : 'offline' });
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
    window.addEventListener('online', () => {
      isOnline = true;
      setState({ status: computeConnectionStatus() });
      if (state.workspace && state.mySection && state.user) {
        flushDirtyLocalRecords(state.workspace.workspaceId, state.mySection, state.user.uid);
      }
    });
    window.addEventListener('offline', () => {
      isOnline = false;
      setState({ status: computeConnectionStatus() });
    });
  }

  // Handle redirect sign-in result if mobile browser used signInWithRedirect
  getRedirectResult(auth).catch((err) => {
    console.warn('Redirect sign-in check:', err);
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
        const ptrData = userPointerSnap.data();
        if (typeof ptrData?.workspaceId === 'string' && ptrData.workspaceId.trim() !== '') {
          targetWorkspaceId = ptrData.workspaceId.trim();
        }
      }
    } catch (err) {
      console.warn('Could not read users/{uid} pointer, checking local cache:', err);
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

/**
 * Signs in with Google using Popup first, falling back to Redirect if popup is blocked on mobile.
 */
export async function signInWithGoogle(): Promise<void> {
  setState({ errorMessage: null });
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (err: any) {
    if (
      err?.code === 'auth/popup-blocked' ||
      err?.code === 'auth/cancelled-popup-request'
    ) {
      await signInWithRedirect(auth, googleProvider);
      return;
    }
    const msg =
      err?.code === 'auth/popup-closed-by-user'
        ? 'Sign-in window was closed before completing.'
        : err?.message || 'Failed to sign in with Google.';
    setState({ errorMessage: msg });
    throw err;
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
      settings: getDefaultSettingsFromLocal(),
      createdAt: now,
      updatedAt: now,
    };

    // 1. Create workspace document
    await setDoc(doc(firestore, 'workspaces', workspaceId), workspaceDoc);

    // 2. Create pairCode lookup document
    await setDoc(doc(firestore, 'pairCodes', pairCode), {
      code: pairCode,
      workspaceId,
      creatorUid: currentUser.uid,
      openSection,
      isFull: false,
      createdAt: now,
    });

    // 3. Save users/{uid} pointer for auto-reconnect
    await setUserWorkspacePointer(currentUser.uid, workspaceId);

    setState({
      workspace: workspaceDoc,
      mySection: selectedSection,
      partnerMember: null,
      partnerLeft: false,
      status: isOnline ? 'synced' : 'offline',
    });

    // 4. Upload existing non-empty local marks for selectedSection if requested
    if (uploadExistingMarks) {
      await uploadExistingSectionMarks(workspaceId, selectedSection, currentUser.uid);
    }

    // 5. Attach real-time listeners (also resets partner section locally first)
    await attachWorkspaceListeners(workspaceId, selectedSection, currentUser.uid);

    return pairCode;
  } catch (err: any) {
    const msg = err?.message || 'Failed to create workspace.';
    setState({ errorMessage: msg, status: 'unpaired' });
    throw err;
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

    const codeData = codeSnap.data();
    const workspaceId = codeData.workspaceId as string;

    const wsSnap = await getDoc(doc(firestore, 'workspaces', workspaceId));
    if (!wsSnap.exists()) {
      throw new Error('The workspace for this code no longer exists.');
    }

    const wsData = wsSnap.data() as WorkspaceData;

    // Check if current user is already a member (re-entering code on new phone)
    if (Array.isArray(wsData.memberUids) && wsData.memberUids.includes(currentUser.uid)) {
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
  } catch (err: any) {
    const msg = err?.message || 'Invalid pair code.';
    setState({ errorMessage: msg });
    throw err;
  }
}

/**
 * Joins a workspace using a 6-character pair code (or reconnects without error if already a member).
 */
export async function joinWorkspaceByCode(
  rawCode: string,
  uploadExistingMarks: boolean
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with Google first.');
  }

  setState({ errorMessage: null, status: 'connecting' });

  try {
    const info = await inspectPairCode(rawCode);
    const { code, workspaceId, assignedSection, alreadyMember } = info;
    const now = new Date().toISOString();

    if (!alreadyMember) {
      const wsSnap = await getDoc(doc(firestore, 'workspaces', workspaceId));
      const wsData = wsSnap.data() as WorkspaceData;

      const myMemberInfo: SectionMember = {
        uid: currentUser.uid,
        displayName:
          currentUser.displayName || currentUser.email?.split('@')[0] || 'Teacher',
        email: currentUser.email || '',
        joinedAt: now,
      };

      const updatedMemberUids = [...wsData.memberUids, currentUser.uid];

      // Strict join update: ONLY modify memberUids, the one open section slot, and updatedAt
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

      // Strict non-creator pairCodes update: ONLY flip isFull from false -> true
      await updateDoc(doc(firestore, 'pairCodes', code), {
        isFull: true,
      });
    }

    // Save users/{uid} pointer for auto-reconnect
    await setUserWorkspacePointer(currentUser.uid, workspaceId);

    // Upload existing non-empty local marks for assignedSection if requested
    if (uploadExistingMarks) {
      await uploadExistingSectionMarks(workspaceId, assignedSection, currentUser.uid);
    }

    // Connect & attach real-time listeners (clears partner section locally before applying cloud snapshot)
    await connectToExistingWorkspace(workspaceId, currentUser);
  } catch (err: any) {
    const msg = err?.message || 'Failed to join workspace.';
    setState({ errorMessage: msg, status: 'unpaired' });
    throw err;
  }
}

/**
 * Regenerates a new 6-character pair code for the active workspace (when waiting for partner or after partner left).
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
  const openSection: SectionType = ws.sectionA === null ? 'A' : 'B';

  await setDoc(doc(firestore, 'pairCodes', newCode), {
    code: newCode,
    workspaceId: ws.workspaceId,
    creatorUid: currentUser.uid,
    openSection,
    isFull: ws.memberUids.length >= 2,
    createdAt: now,
  });

  if (ws.pairCode) {
    try {
      await deleteDoc(doc(firestore, 'pairCodes', ws.pairCode));
    } catch {
      // Ignore if old code was already deleted
    }
  }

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
 */
export async function unpairFromWorkspace(): Promise<void> {
  const currentUser = auth.currentUser;
  const ws = state.workspace;
  const mySection = state.mySection;

  detachListeners();

  if (currentUser) {
    await setUserWorkspacePointer(currentUser.uid, null);
  }

  if (currentUser && ws && mySection) {
    try {
      const wsRef = doc(firestore, 'workspaces', ws.workspaceId);
      const wsSnap = await getDoc(wsRef);
      if (wsSnap.exists()) {
        const latestWs = wsSnap.data() as WorkspaceData;
        const remainingUids = (latestWs.memberUids || []).filter(
          (id) => id !== currentUser.uid
        );
        const now = new Date().toISOString();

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
    } catch (err) {
      console.warn('Could not update workspace on unpair:', err);
    }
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
  });
}

/**
 * Called by StudentRow when the teacher edits a student in their own section.
 * Writes explicit null for missing optional fields, queues offline automatically via
 * Firestore persistentLocalCache, and clears dirty=false once confirmed.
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

  await refreshPendingCount(mySection);

  const localStudent = await db.students.where({ section, roll }).first();
  if (!localStudent || localStudent.id === undefined) return;

  const capturedName = localStudent.name;
  const capturedMarks = localStudent.totalMarks;
  const capturedFails = localStudent.failedSubjects;
  const capturedGpa = localStudent.gpa;

  const docId = `${section}_${roll}`;
  const ref = doc(firestore, 'workspaces', ws.workspaceId, 'students', docId);
  const payload = buildStudentCloudPayload(localStudent, currentUser.uid);

  try {
    await setDoc(ref, payload);

    // Clear dirty=false only if the local row hasn't been edited again while setDoc was in flight
    const latestLocal = await db.students.get(localStudent.id);
    if (
      latestLocal &&
      latestLocal.name === capturedName &&
      latestLocal.totalMarks === capturedMarks &&
      latestLocal.failedSubjects === capturedFails &&
      latestLocal.gpa === capturedGpa
    ) {
      await db.students.update(localStudent.id, { dirty: false });
    }
  } catch (err) {
    console.warn(`Queued or failed sync for ${docId}:`, err);
  } finally {
    await refreshPendingCount(mySection);
  }
}

/**
 * Clears all student documents for the teacher's assigned section in Firestore
 * (in chunks of 10 deletes per writeBatch) when the teacher resets their section.
 */
export async function clearMySectionInCloud(section: SectionType): Promise<void> {
  const currentUser = auth.currentUser;
  const ws = state.workspace;
  const mySection = state.mySection;

  if (!currentUser || !ws || !mySection || section !== mySection) {
    return;
  }

  const q = query(
    collection(firestore, 'workspaces', ws.workspaceId, 'students'),
    where('section', '==', section)
  );
  const snap = await getDocs(q);
  if (snap.empty) return;

  const docs = snap.docs;
  const CHUNK_SIZE = 10;
  for (let i = 0; i < docs.length; i += CHUNK_SIZE) {
    const chunk = docs.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(firestore);
    for (const d of chunk) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
}

/**
 * Syncs print and ranking settings from ResultsView across the paired workspace.
 */
export async function syncWorkspaceSettingsToCloud(
  partialSettings: Partial<Omit<WorkspaceSettings, 'updatedAt'>>
): Promise<void> {
  const currentUser = auth.currentUser;
  const ws = state.workspace;
  if (!currentUser || !ws) return;

  const cur = ws.settings || getDefaultSettingsFromLocal();
  const newSettings = {
    minMarks: partialSettings.minMarks ?? cur.minMarks,
    specConsSortMode: partialSettings.specConsSortMode ?? cur.specConsSortMode,
    examType: partialSettings.examType ?? cur.examType,
    className: partialSettings.className ?? cur.className,
    sectionName: partialSettings.sectionName ?? cur.sectionName,
    teacher1: partialSettings.teacher1 ?? cur.teacher1,
    teacher2: partialSettings.teacher2 ?? cur.teacher2,
  };

  if (
    cur &&
    cur.minMarks === newSettings.minMarks &&
    cur.specConsSortMode === newSettings.specConsSortMode &&
    cur.examType === newSettings.examType &&
    cur.className === newSettings.className &&
    cur.sectionName === newSettings.sectionName &&
    cur.teacher1 === newSettings.teacher1 &&
    cur.teacher2 === newSettings.teacher2
  ) {
    return;
  }

  const now = new Date().toISOString();
  try {
    await updateDoc(doc(firestore, 'workspaces', ws.workspaceId), {
      settings: {
        ...newSettings,
        updatedAt: now,
      },
      updatedAt: now,
    });
  } catch (err) {
    console.warn('Could not sync settings to workspace:', err);
  }
}
