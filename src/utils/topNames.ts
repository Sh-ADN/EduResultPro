import { getDefaultExamYear } from './bengali';

export const TOP_NAMES_STORAGE_KEY = 'eduresult_top3_names_v1';
const LEGACY_TOP_NAMES_KEY = 'topNames';

export interface StoredTopNamesRecord {
  contextLabel: string;
  names: Record<string, string>;
}

/**
 * Deletes the old localStorage key "topNames" once at startup.
 */
export function cleanupLegacyTopNamesOnce(): void {
  try {
    localStorage.removeItem(LEGACY_TOP_NAMES_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function buildContextLabel(
  className: string,
  examType: string,
  examYear: string
): string {
  const cls = `${className || '৬ষ্ঠ'} শ্রেণি`;
  const exam = (examType || '').trim() || 'বার্ষিক পরীক্ষা';
  const year = (examYear || '').trim() || getDefaultExamYear();
  return `${cls} · ${exam} · ${year}`;
}

export function getCurrentContextLabel(): string {
  try {
    const className = localStorage.getItem('className') || '৬ষ্ঠ';
    const examType = localStorage.getItem('examType') ?? 'বার্ষিক পরীক্ষা';
    const examYear = localStorage.getItem('examYear') ?? getDefaultExamYear();
    return buildContextLabel(className, examType, examYear);
  } catch {
    return buildContextLabel('৬ষ্ঠ', 'বার্ষিক পরীক্ষা', getDefaultExamYear());
  }
}

function sanitizeNamesMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && v.length > 0) {
      clean[k] = v;
    }
  }
  return clean;
}

export function readStoredTopNamesRecord(): StoredTopNamesRecord | null {
  try {
    const raw = localStorage.getItem(TOP_NAMES_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (typeof record.contextLabel !== 'string') {
      return null;
    }
    return {
      contextLabel: record.contextLabel,
      names: sanitizeNamesMap(record.names),
    };
  } catch {
    return null;
  }
}

/**
 * Reads top-3 names ONLY from the new single localStorage object key,
 * and ignores stored names if the stored contextLabel differs from currentContextLabel.
 */
export function readTopNamesForContext(currentContextLabel: string): Record<string, string> {
  const record = readStoredTopNamesRecord();
  if (!record || record.contextLabel !== currentContextLabel) {
    return {};
  }
  return { ...record.names };
}

export function writeTopNamesForContext(
  contextLabel: string,
  names: Record<string, string>
): void {
  try {
    const payload: StoredTopNamesRecord = {
      contextLabel,
      names: sanitizeNamesMap(names),
    };
    localStorage.setItem(TOP_NAMES_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearStoredTopNames(options?: {
  mySection?: 'A' | 'B' | null;
  contextLabel?: string;
}): void {
  try {
    const mySection = options?.mySection ?? null;
    if (mySection === 'A' || mySection === 'B') {
      const existing = readStoredTopNamesRecord();
      const targetLabel = options?.contextLabel ?? getCurrentContextLabel();
      if (!existing || existing.contextLabel !== targetLabel) {
        localStorage.removeItem(TOP_NAMES_STORAGE_KEY);
        return;
      }
      const myPrefix = `${mySection}_`;
      const remaining: Record<string, string> = {};
      for (const [k, v] of Object.entries(existing.names)) {
        if (!k.startsWith(myPrefix)) {
          remaining[k] = v;
        }
      }
      writeTopNamesForContext(targetLabel, remaining);
      return;
    }

    localStorage.removeItem(TOP_NAMES_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function replaceStoredTopNames(
  contextLabel: string,
  incomingNames: Record<string, string>,
  options?: { mySection?: 'A' | 'B' | null }
): void {
  try {
    const mySection = options?.mySection ?? null;
    const cleanIncoming = sanitizeNamesMap(incomingNames);

    if (mySection === 'A' || mySection === 'B') {
      const existing = readStoredTopNamesRecord();
      const myPrefix = `${mySection}_`;
      const partnerPrefix = mySection === 'A' ? 'B_' : 'A_';
      const merged: Record<string, string> = {};

      // Keep partner's names ONLY if existing record belongs to the same contextLabel
      if (existing && existing.contextLabel === contextLabel) {
        for (const [k, v] of Object.entries(existing.names)) {
          if (k.startsWith(partnerPrefix)) {
            merged[k] = v;
          }
        }
      }

      for (const [k, v] of Object.entries(cleanIncoming)) {
        if (k.startsWith(myPrefix)) {
          merged[k] = v;
        }
      }

      writeTopNamesForContext(contextLabel, merged);
      return;
    }

    writeTopNamesForContext(contextLabel, cleanIncoming);
  } catch {
    // Ignore storage errors
  }
}
