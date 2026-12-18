# Security Architecture & Hardening Status

This document summarizes the security protections currently implemented for **ফলাফল বিবরণী — EduResult Pro** and lists the remaining cloud console configurations that cannot be automated from this environment.

---

## 1. What Is Protected & How

### A. Cloud Firestore Security Rules (`firestore.rules` — Deployed)
The repository `firestore.rules` file is deployed directly to the project's Firestore database (`ai-studio-eduresultpro-22159a2a-e9c8-4e39-a8cf-cd5864d4546a` in `eloquent-reef-0qmt3`) and enforces:

- **Authenticated Access Only**: Every read and write rule requires a verified Firebase Auth user (`request.auth != null`).
- **Two-Teacher Workspace Isolation (`/workspaces/{workspaceId}`)**:
  - Collection listing is disabled (`allow list: if false`).
  - Only workspace members (`request.auth.uid in memberUids`, capped at `memberUids.size() <= 2`) can read or update workspace settings.
  - Joining a workspace requires `memberUids.size() == 1` and a valid, unexpired, non-full `pairCodes` document.
  - Workspace deletion is permitted only when the last remaining member unpairs (`memberUids.size() <= 1`).
- **Section-Level Write Isolation (`/workspaces/{workspaceId}/students/{studentDocId}`)**:
  - Both paired teachers can read all student records (`A` and `B`) inside their workspace.
  - Writes (`create`, `update`, and section-reset `delete`) enforce `isAssignedToSection(workspaceId, section)`: Section A teacher can only modify `A_{roll}` documents and Section B teacher can only modify `B_{roll}` documents.
  - Cloud deletion of all student documents during final unpair is allowed only for the last remaining workspace member (`isLastMember`).
- **Pair Code Anti-Enumeration & Expiration (`/pairCodes/{code}`)**:
  - Collection listing is blocked (`allow list: if false`); codes can only be looked up by exact 6-character ID.
  - Generated codes use a 32-character unambiguous alphabet (`crypto.getRandomValues`) and store a 24-hour `expiresAt` timestamp enforced by both the client and `firestore.rules` (`request.time < pairCodeDoc.expiresAt`).
  - A join succeeds only when `isFull == false` and marks `isFull = true` so a code cannot be reused. Regenerating a code deletes the old `pairCodes` document immediately.
- **Schema & Range Validation (`isValidStudent`, `isValidSectionMember`, `/users/{uid}`)**:
  - Rejects unexpected fields via `keys().hasOnly(...)`.
  - Validates student fields: `roll` (`1–200`), `section` (`A` or `B`), `totalMarks` (`null` or integer `0–1150`), `failedSubjects` (`null` or integer `0–9`), `gpa` (`null` or `0–5.0`), `excluded`/`exempt` booleans, and `updatedBy == request.auth.uid`.
  - Per-user workspace pointers (`/users/{uid}`) are strictly readable and writable only by the owning `uid`.

### B. Client-Side & Export Protections
- **Student Name Minimization**: Top-3 student names entered on the result sheet are stored locally per exam/class context (`localStorage` via `src/utils/topNames.ts`) and are not uploaded to Cloud Firestore by the client.
- **XSS-Safe `.doc` Generation (`src/utils/pdfGenerator.ts`)**: `generateDocBlob` constructs DOM elements and inserts all teacher-typed values (teacher names, exam metadata, student names) using `textContent` and `document.createTextNode`, never injecting user-typed strings via `innerHTML`.
- **Sync Echo & Focus Protection (`src/services/syncService.ts`)**: Workspace settings snapshots are applied only when `hasPendingWrites` is false, the write originated from the partner (`updatedBy !== uid`), and the corresponding UI field is not focused.
- **Safe Destructive Actions (`src/components/DataSafetyControls.tsx`, `src/utils/backup.ts`)**: Resetting marks or clearing phone data triggers an automatic JSON backup download and requires explicit confirmation; signing out does not delete local data.

### C. Firebase App Check (Client Monitoring Integration)
- `src/firebase.ts` integrates `initializeAppCheck` with `ReCaptchaV3Provider` (`isTokenAutoRefreshEnabled: true`) from the installed `firebase/app-check` SDK.
- Reads the public reCAPTCHA v3 site key from `import.meta.env.VITE_RECAPTCHA_SITE_KEY` (or `firebase-applet-config.json` `recaptchaSiteKey`).
- When no key is configured, App Check initialization is skipped cleanly so offline usage and existing features continue working without interruption.
- Configured for **monitoring mode only** (tokens are attached when a site key is present; enforcement is **not** enabled).

---

## 2. Items Not Done / Requiring Manual Console Action

The following security layers could **not** be completed from this environment because there is no Google Cloud Console, IAM, API Key management, reCAPTCHA Admin, or Billing account access available here:

1. **Firebase Web API Key HTTP Referrer Restrictions (Not Possible From Here)**
   - **Why not done**: Restricting API keys requires Google Cloud Console / `gcloud` API Keys permissions that are unavailable in this sandbox.
   - **Action needed**: In **Google Cloud Console → APIs & Services → Credentials**, edit the Firebase Web API key (`apiKey` in `firebase-applet-config.json`) under **Application restrictions → Websites (HTTP referrers)** and allow only this app's URLs and Firebase auth domain:
     - `https://ais-dev-atzsrfsk2lcxg5rdjcn6at-791060717359.asia-southeast1.run.app/*`
     - `https://ais-pre-atzsrfsk2lcxg5rdjcn6at-791060717359.asia-southeast1.run.app/*`
     - `https://eloquent-reef-0qmt3.firebaseapp.com/*`
     - `http://localhost:3000/*` (only if local development is used)

2. **reCAPTCHA v3 Site Key Creation & Firebase Console App Check Registration (Console Step Pending)**
   - **Why partially external**: Client SDK integration (`src/firebase.ts`) is complete and reads `VITE_RECAPTCHA_SITE_KEY`, but creating a reCAPTCHA v3 site key and registering it in Firebase Console requires owner console access.
   - **Action needed**: Create a reCAPTCHA v3 site key for the app domains, register it in **Firebase Console → App Check** (keeping enforcement **OFF / Unenforced** for monitoring mode), and set `VITE_RECAPTCHA_SITE_KEY` in the deployment environment.

3. **Monthly Cloud Billing Budget Alert (Not Possible From Here)**
   - **Why not done**: Setting budgets and notification thresholds requires Google Cloud Billing permissions that are unavailable from this environment.
   - **Action needed**: In **Google Cloud Console → Billing → Budgets & alerts**, create a small monthly budget alert (e.g. $1–$5/month with 50% / 90% / 100% email thresholds) on project `eloquent-reef-0qmt3`.
