# ফলাফল বিবরণী — EduResult Pro

An offline-first Progressive Web App (PWA) built for Bangladeshi school teachers to enter student marks, classify and rank results across sections, collaborate in real time between two section teachers, and export print-ready A4 sheets.

---

## Key Features

### 1. Fast Offline-First Data Entry (`DataEntryView`)
- **IndexedDB Storage (`src/db.ts` via Dexie v4)**: Stores 200 roll slots per section (`A` / `ক` and `B` / `খ`), local snapshots, and a local-only `changeLog` (capped at 200 newest entries). Uses a compound `[section+roll]` index for fast lookups.
- **Section Management**:
  - Supports Classes `৬ষ্ঠ`, `৭ম`, `৮ম`, `৯ম` (combined `ক+খ` ranking & GPA support), and `১০ম` (single-section local-only `ক`/`খ` selection with GPA support).
  - Configurable last roll (`শেষ রোল`) with incremental "আরও রোল দেখান" expansion so long classes stay fast.
  - Per-student inputs: Total Marks (`0–1150`), Failed Subjects (`0–9`), and GPA (`0.00–5.00` for Classes 9 & 10 when `failedSubjects === 0`; stored GPA is preserved if failed subjects temporarily change above 0).
  - Special flags: Exclude (`বাদ দিন`) and Special Exemption (`বিশেষ ছাড়`, toggled via ~1s long-press on the roll badge).
- **Undo / Change Log (`ChangeLogView`)**:
  - Tracks this teacher's edits to `totalMarks`, `failedSubjects`, `gpa`, `excluded`, and `exempt` in `db.changeLog` (up to 200 entries) and allows one-tap undo through the normal save & sync path.

### 2. Unified Classification & Ranking (`src/utils/engine.ts`)
- Single pure `classifyStudent(student, settings)` and `rankAndClassifyStudents(students, settings)` used across Data Entry stats, filtering, and final Results compilation:
  1. **মেধাতালিকা** (`0` failed subjects; Classes 9–10 sorted by GPA desc → marks desc; Classes 6–8 by marks desc).
  2. **১ম বিবেচনা** (`1` failed subject).
  3. **২য় বিবেচনা** (`2` failed subjects).
  4. **বিশেষ বিবেচনা** (`3+` failed subjects, followed by `বিশেষ ছাড়` / exempt students sorted by marks).
  5. **অনুত্তীর্ণ** (below `minMarks` or above `maxFailedSubjects`, if configured).
- **Shared Tie-Breaker**: Equal marks (and equal GPA in Classes 9–10) break ties by lower roll number first, then Section `ক` (`A`) before Section `খ` (`B`).

### 3. Two-Teacher Real-Time Cloud Sync (`src/services/syncService.ts` & `firestore.rules`)
- Optional **Google Sign-In** (Firebase Authentication) + **Cloud Firestore** pairing using a 6-character pair code (valid for 24 hours; regenerating immediately invalidates the previous code).
- Each paired teacher can edit only their assigned section (`A` or `B`) while viewing their partner's section live.
- Workspace settings sync between paired phones with focus protection and echo suppression so active typing is never overwritten.
- Unpairing when you are the last member cleans up cloud workspace and student documents; failed cloud writes surface in the Bengali sync status badge with a retry option.

### 4. Exports, Printing & Data Safety
- **A4 Print / Save as PDF**: Native `window.print()` with `@media print` A4 formatting and bundled `@fontsource/noto-sans-bengali` font.
- **A4 PDF Download & Share (`src/utils/pdfGenerator.ts`)**: Client-side PDF generation via `html2canvas-pro` + `jspdf`, with Web Share API fallback.
- **Word (`.doc`) Export**: Plain table-based HTML `.doc` blob using safe DOM text insertion (`textContent` / `createTextNode`).
- **CSV Export**: Hand-built UTF-8 with BOM CSV (`নতুন রোল, শাখা, রোল, ক্যাটাগরি, মোট নম্বর, ফেইল বিষয়, জিপিএ, বিশেষ ছাড়, নাম`) for Excel.
- **Snapshots & JSON Backups (`src/utils/snapshots.ts`, `src/utils/backup.ts`)**: Save/load/export local snapshots, download/restore full JSON backups, and clear phone data safely after an automatic backup download.

### 5. PWA & Resilience
- Configured with `vite-plugin-pwa` (`registerType: 'prompt'`) — prompts with an update banner instead of reloading mid-typing.
- Wrapped with `ErrorBoundary` views offering JSON backup download and error details on unexpected crashes.

---

## Tech Stack

- **Frontend**: React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react`, `@fontsource/noto-sans-bengali`
- **Local Persistence**: IndexedDB via `dexie` & `dexie-react-hooks`
- **Cloud Sync**: `firebase` (Firebase Auth + Cloud Firestore)
- **Exports**: `jspdf`, `html2canvas-pro`
- **Testing & PWA**: `vitest`, `vite-plugin-pwa`

---

## Project Structure

```text
src/
├── App.tsx                       # App shell, navigation tabs, update/sync banners, error boundaries
├── db.ts                         # Dexie IndexedDB schema (v2–v5: students, snapshots, changeLog)
├── firebase.ts                   # Firebase initialization using firebase-applet-config.json
├── index.css                     # Tailwind CSS v4 + Noto Sans Bengali + @media print A4 layout
├── constants/limits.ts           # Marks, GPA, and roll limits
├── services/syncService.ts       # Auth, workspace pairing, offline queue & Firestore listeners
├── types/student.ts              # Shared Student types
├── components/                   # Sticky stats bar, StudentRow, SyncPairingModal, DataSafetyControls, PWA banners
├── views/
│   ├── DataEntryView.tsx         # Section marks entry, search/filters, roll expansion
│   ├── ResultsView.tsx           # Result sheet preview, export settings & DOC/PDF/Print/CSV exports
│   └── ChangeLogView.tsx         # Recent edit history with one-tap undo
└── utils/
    ├── engine.ts                 # classifyStudent, rankAndClassifyStudents, compileResults, getPendingRolls
    ├── engine.test.ts            # Vitest unit tests for classification, ranking, and tie-breakers
    ├── pdfGenerator.ts           # A4 PDF, safe DOC, and UTF-8 BOM CSV generators
    ├── backup.ts                 # JSON backup export/restore & clear-phone helpers
    ├── snapshots.ts              # Local Dexie snapshot save/load/export utilities
    ├── changeLog.ts              # 200-entry local change log reader/writer
    ├── bengali.ts                # Bengali numerals, section labels, and filename helpers
    ├── topNames.ts               # Context-scoped top-3 merit student names storage
    └── pendingSaveTracker.ts     # Tracks active input saves to avoid PWA reload interruption
```

---

## Development & Scripts

Install dependencies:
```bash
npm install
```

Run the development server (port 3000):
```bash
npm run dev
```

Run type-checking and linting:
```bash
npm run typecheck
npm run lint
```

Run unit tests:
```bash
npm test
```

Build for production:
```bash
npm run build
```
