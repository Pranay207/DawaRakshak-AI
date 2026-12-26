# DawaRakshak

A local pharmacy workspace for reviewing possible look-alike and sound-alike (LASA) stock pairs, assigning follow-up work, comparing real package photos and maintaining an exportable register.

## Run on Windows

Requires Python 3.10+ and Node.js 22.12+. Double-click **Install DawaRakshak.cmd** once, then **Launch DawaRakshak.cmd**. The installer creates a project virtual environment, installs Python/frontend dependencies and builds the interface. Internet is needed for installation; the built application runs locally.

Alternatively:

```powershell
& './setup_app.ps1'
& './start_app.ps1'
```

Open http://127.0.0.1:8765/login to sign in. On a new installation, choose **Set up workspace** to open `/setup` and create the first administrator account with a password of at least 12 characters. Setup includes password confirmation and is available only before an administrator exists. Choose **Create account** on the sign-in page, or open `/register`, to register with your full name, username, password and confirmation. New personal accounts await administrator approval. An administrator approves the request and assigns a role under **Settings → Staff accounts**; the new user then signs in with their own credentials. Administrators can also create accounts directly in Settings. Existing inventory and reviews are retained. Keep the server terminal open; Ctrl+C stops it. Relaunching reopens the same database.

## Complete workflow

1. Sign in at `/login`. Protected workspace links return there when signed out and resume the requested page after sign-in. **Practice** contains illustrative inventory; **Pharmacy** starts empty and remains separate.
2. In **Inventory**, choose a CSV UTF-8 export, match its columns and optionally save that mapping. Item code and medicine name are required. Ingredient, strength, form, shelf, manufacturer, route and package version are supported. Inspect the mapped sample rows and before/after changes, then apply. Unmapped columns are discarded, never saved. Do not upload patient records.
3. **Add or update** preserves items absent from the CSV; **Replace full list** removes them only after explicit confirmation. A missing column preserves existing values; a blank cell in a mapped column clears the value. Use stable, unique codes per product/bin. Duplicate codes are rejected. Limit: 2 MB and 2,000 items.
4. In **Review queue**, compare stock details, source references, photos and change history. A reviewer confirms, dismisses with a reason, or requests more information. Reviewer identity comes from the signed-in account. Previous decisions remain in history. Stock/package changes reopen affected reviews.
5. A confirmed pair appears in **LASA register**, with a downloadable CSV. Confirming a pair does not mean follow-up work is complete.
6. **Assign a follow-up action** to an active account with a due date. The owner or administrator records completion evidence. A different reviewer/administrator independently verifies it. Stock changes reopen related actions, retaining their history and old evidence; confirm the latest pair before completing them again. **Download actions** exports owner, status, evidence and history separately.
7. In **Package photos**, choose a stocked item and add dated JPEG/PNG images (5 MB, 20 megapixels maximum), manufacturer and package version. Latest and previous versions display side by side; all older versions remain accessible. Images are decoded/re-encoded as JPEG, resized to at most 2,000 pixels per side, and metadata is stripped. New photos reopen affected pairs/actions. This is human visual comparison, not automated packaging classification.
8. **Evidence & screening** shows 23 sourced starter pairs (22 FDA generic pairs and one published Indian brand example), local outcome counts and a labelled CSV benchmark. The benchmark reports precision/recall on that supplied set without modifying stock. Labelled examples are not clinical validation.
9. Administrators use **Settings** to add accounts, change roles, disable accounts, reset passwords, inspect activity, create/download backups and restore a compatible copy.

## Access and recovery

Staff can import stock, upload photos and complete their own tasks. Reviewers can additionally decide pairs, assign actions and verify someone else's completion. Administrators also manage users/backups. Each person's actions should use their own account. Public registration creates an inactive pending account, grants no workspace access and never lets the registrant choose a role. Approval is required before sign-in. Registration attempts are limited to ten per five minutes on this installation. The last active administrator cannot be disabled or demoted.

Passwords use salted PBKDF2-HMAC-SHA256 (600,000 iterations). Sessions use random server-side tokens with an eight-hour lifetime and HttpOnly/SameSite cookies. Password/access changes revoke affected sessions. The server binds to loopback and checks local hostnames and a custom request header for writes. This is a single-computer installation; it is not configured for network or cloud deployment.

Data is stored in `app_data/dawarakshak.sqlite3`. Photos are embedded in the database, so consistent SQLite backups include them along with both workspaces, accounts and histories. Backups are stored in `app_data/backups/<database-name>/`.

An automatic snapshot is taken after account setup and on the first authenticated change each UTC day (also checked at startup). Seven automatic days are retained; manual and pre-restore snapshots remain. Download backups to a secure separate device/location; local copies alone do not protect against disk failure. Backups are **not encrypted** and contain password hashes.

Restoring needs an administrator password and the word RESTORE. The app validates the database format, version, table columns, integrity, foreign keys and active admin account, saves a recovery snapshot, then replaces the workspace under an exclusive application lock. All sessions are revoked. Sign in with credentials from the restored backup. Only this schema's backups are accepted; do not restore the older original demo database. Launch a single server process per database; multiple independent processes are not supported for restoration.

## Screening limits and evidence

Screening combines documented reference pairs, Jaro-Winkler/Levenshtein spelling similarity and a phonetic heuristic for Latin alphabetic names. Context highlights differing ingredient/strength/form/route and shared shelves. Conservative normalisation equates common mass/concentration formats (500 mg = 0.5 g; 5 mg/5 ml = 1 mg/ml). Ambiguous, mixed-unit and missing strengths are not inferred. Queue priority is not a clinical probability.

The starter references are intentionally limited. They are not a complete Indian brand dictionary. No clinical sensitivity, specificity, prevented-error rate, regulatory approval or pharmacist validation is claimed. A hospital pilot, expert-labelled representative Indian stock data, workflow evaluation and appropriate governance are still needed before operational use. The app does not prescribe, recommend substitutions, approve dispensing or certify a medicine as safe.

Reference provenance:
- [FDA Name Differentiation Project](https://www.fda.gov/drugs/medication-errors-related-cder-regulated-drug-products/fda-name-differentiation-project)
- [Published Indian LASA report](https://pmc.ncbi.nlm.nih.gov/articles/PMC11127203/)

## Development

Backend: Python/FastAPI/SQLAlchemy/SQLite/Pillow. Frontend: React 19/TypeScript/Vite/Tailwind/TanStack Query. All runtime assets/fonts are served locally.

```powershell
& '.venv/Scripts/python.exe' -m pip install -r requirements-dev.txt
& '.venv/Scripts/python.exe' -m pytest -q
pnpm --dir web build
```

The browser check starts its own server on an available local port with a fresh database and a generated synthetic photo. It never uses the app database on port 8765. On Windows it uses Microsoft Edge when installed; otherwise install Chromium first:

```powershell
pnpm --dir web exec playwright install chromium
pnpm --dir web test:e2e
```

For CI or another Python environment, set `DAWA_TEST_PYTHON` to the Python executable with the backend dependencies installed. `DAWA_BROWSER_EXECUTABLE` selects a different Chromium-based browser. Test artifacts and disposable databases stay under the ignored `app_data/browser-check/` directory.

GitHub Actions runs the API checks on Python 3.10 and 3.12, and builds the frontend and executes the browser workflow with Chromium. This is software verification, not clinical validation.

For frontend work, `pnpm --dir web dev` proxies API calls to port 8765.

The original Ideathon HTML presentation remains in `index.html` / `start_demo.bat`. It is separate from the working application.
