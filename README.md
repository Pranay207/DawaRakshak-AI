# DawaRakshak

### A pharmacist-led workspace for LASA stock review and follow-up

DawaRakshak helps pharmacy teams review possible **look-alike and sound-alike (LASA)** medicine pairs, document decisions, assign follow-up actions and retain evidence of independent verification.

The application brings stock imports, medicine details, package photographs and review history into one local workspace. It is designed to support the work around inventory review and shelf replenishment, with pharmacists responsible for interpreting findings and approving changes.

[Getting started](#getting-started) · [Pharmacy workflow](#pharmacy-workflow) · [Technical overview](#technical-overview) · [Verification](VERIFICATION.md) · [Hospital pilot readiness](PILOT_READINESS.md) · [Build status](https://github.com/Pranay207/DawaRakshak-AI/actions/workflows/test.yml)

## Project status

**Functional local application with tested software workflows.** The current release runs on a single computer and includes individual accounts, inventory screening, review records, action tracking, package photo history and database recovery.

A pharmacist-led hospital pilot and clinical validation remain pending. The earlier Ideathon presentation is preserved separately in [index.html](index.html); use the application launch instructions below to run the working product.

## What the application provides

| Capability | What a pharmacy team can do |
| --- | --- |
| Inventory imports | Upload an ERP-style CSV, map columns, save a mapping profile and inspect changes before applying them. |
| Explainable screening | Review possible pairs alongside name similarity, sourced reference pairs and available stock details. |
| Recorded decisions | Confirm, dismiss or request more information, with the signed-in reviewer and previous decisions retained. |
| Follow-up actions | Assign an owner and due date, record completion evidence and obtain verification from a different authorised reviewer. |
| Package photo history | Compare dated package photographs and retain previous versions with manufacturer and package details. |
| Exportable records | Download the confirmed LASA register and a separate action register containing ownership, evidence and history. |
| Individual access | Register personal accounts, approve access and assign staff, reviewer or administrator permissions. |
| Local data recovery | Create, download and restore database backups containing accounts, inventory, photographs and review history. |

Relevant stock changes and new package photographs reopen affected reviews and actions while retaining their history.

## Getting started

### Requirements

- Windows with **Python 3.10 or later** and **Node.js 22.12 or later**.
- Internet access for the initial installation. The built application serves its interface and fonts locally.
- The project files downloaded or cloned to a local folder.

The installer uses an existing pnpm installation when available and otherwise runs pnpm through npx.

### Install and launch

1. Double-click **Install DawaRakshak.cmd** and let installation finish.
2. Double-click **Launch DawaRakshak.cmd**.
3. Open [DawaRakshak sign-in](http://127.0.0.1:8765/login) if the browser does not open automatically.

The same steps can be run from PowerShell in the project directory:

```powershell
& './setup_app.ps1'
& './start_app.ps1' -OpenBrowser
```

Keep the server terminal open while using the application. Press **Ctrl+C** to stop it. Relaunching opens the same local database and preserves existing records.

### Set up accounts

| Situation | How to proceed |
| --- | --- |
| First use on a new installation | Choose **Set up workspace** to create the first administrator account. Setup is available only before an administrator exists. |
| Joining an existing workspace | Choose **Create account** and enter your full name, username, password and password confirmation. |
| Approving a registration | An administrator opens **Settings → Staff accounts**, assigns a role and selects **Approve account**. |
| Returning to the application | Choose **Administrator** or **Pharmacy team**, then enter your own username and password. Protected links return you to the requested workspace after sign-in. |
| Recovering access | Contact the workspace administrator to check your username or reset your password. |

New accounts remain pending until approved and receive no workspace access during that period. Registrants cannot assign their own roles. Account creation requires a password of at least 12 characters.

**Pharmacy team** covers staff and pharmacist reviewers. The selected sign-in option is checked against the account's assigned role; choosing the other option shows guidance to switch before signing in.

Administrators can also create accounts directly in Settings. The last active administrator cannot be disabled or demoted.

## Pharmacy workflow

### 1. Choose a workspace

**Practice** contains illustrative stock for exploring the workflow. **Pharmacy** starts empty and holds the stock imported for the local installation. Their inventory and review records remain separate.

### 2. Import and inspect stock

In **Inventory**, upload a UTF-8 CSV, match the column headings and review the import preview. Save the mapping for future exports from the same source.

- **Add or update** keeps existing items that are absent from the file.
- **Replace full list** removes absent items after explicit confirmation.
- A missing column preserves an existing field; an empty cell in a mapped column clears it.
- Unmapped columns are discarded. Upload stock data only; exclude patient records.

Each record needs a stable, unique item code and medicine name. Duplicate item codes are rejected. Imports support up to **2 MB and 2,000 items**.

| Field | Requirement |
| --- | --- |
| Item code, medicine name | Required |
| Ingredient, strength, dosage form, shelf or bin | Supported; missing details are highlighted for review |
| Manufacturer, administration route, package version | Optional stock context |

Example files: [practice inventory](examples/practice-inventory.csv) and [stock update](examples/practice-stock-update.csv).

### 3. Review possible pairs

Open **Review queue** to compare medicine details, the reasons for a flag, source references, photographs and change history. An authorised reviewer records a decision and note under their own account.

Confirmed pairs appear in the **LASA register**. Pair confirmation and action completion have separate statuses, so the register can include a confirmed risk whose follow-up work is still outstanding.

### 4. Complete and verify follow-up work

Assign an action to an active account with a due date. The owner or an administrator records completion evidence. A different reviewer or administrator then verifies the work.

When relevant stock or package evidence changes, the affected action reopens. Earlier evidence remains in its history, and the current pair must be confirmed before the reopened action can be completed again.

### 5. Maintain package evidence and export records

In **Package photos**, upload dated JPEG or PNG images with manufacturer and package version details. Compare the latest and previous versions and access earlier photographs.

Images are limited to **5 MB and 20 megapixels**, re-encoded as JPEG, resized to a maximum of 2,000 pixels per side and stripped of metadata.

Download the **LASA register CSV** for confirmed pairs and the **action register** for owners, progress, completion evidence and verification history.

## Technical overview

| Layer | Technology and responsibility |
| --- | --- |
| Interface | React 19, TypeScript, Vite, Tailwind CSS and TanStack Query |
| Application API | Python, FastAPI and SQLAlchemy |
| Storage | SQLite, including package images and workflow history |
| Name screening | RapidFuzz spelling comparisons, Jellyfish phonetic matching and documented reference pairs |
| Image handling | Pillow for image validation, resizing and re-encoding |
| Verification | pytest API/workflow checks and Playwright browser checks |

### How screening works

Screening combines documented reference pairs, Jaro–Winkler and Levenshtein spelling similarity, and a phonetic heuristic for Latin alphabetic names. Available ingredient, strength, dosage form, route and shared-shelf information adds context to the review.

Strength normalisation handles supported mass and concentration formats, such as **500 mg = 0.5 g** and **5 mg/5 ml = 1 mg/ml**. Missing, mixed-unit or ambiguous strengths are left for review.

Queue priority determines review order; it is not a clinical probability. Package photographs support human comparison. Automated image-based packaging similarity is not implemented.

### Access model

| Role | Permissions |
| --- | --- |
| Pharmacy staff | Import stock, upload package photographs and complete assigned actions. |
| Pharmacist reviewer | Staff permissions, plus pair decisions, action assignment and independent verification. |
| Administrator | Review and operational permissions, plus account management, activity review, backups and restoration. |

The current administrator role includes review permissions. Separating administrative access from clinical approval authority is identified in the [pilot readiness review](PILOT_READINESS.md).

### Local storage and recovery

The default database is `app_data/dawarakshak.sqlite3`. Backups are stored under `app_data/backups/<database-name>/` and include photographs, accounts and both workspaces.

An automatic snapshot is created after initial setup and on the first authenticated change each UTC day, with startup checks as well. Seven automatic days are retained; manual and pre-restore snapshots remain available.

Restoration requires an administrator password and explicit confirmation. The app validates the backup, creates a recovery snapshot and revokes all sessions after restoration. Use a compatible backup from the current application schema and run one server process per database.

Backups are **unencrypted** and contain password hashes. Store downloaded copies in a protected location outside the application device.

### Authentication and deployment

Passwords use salted PBKDF2-HMAC-SHA256 with 600,000 iterations. Server-side sessions expire after eight hours and use HttpOnly/SameSite cookies. Password and access changes revoke affected sessions. Public registration is limited to ten requests per five minutes per installation.

The server binds to the local loopback address and checks local hostnames and a custom request header for writes. The current deployment supports a **single computer**. Hospital network access or cloud hosting requires a separate deployment and access-control design.

## Development and verification

Install the application first, then run the following from the project directory:

```powershell
& '.venv/Scripts/python.exe' -m pip install -r requirements-dev.txt
& '.venv/Scripts/python.exe' -m pip check
& '.venv/Scripts/python.exe' -m pytest -q
pnpm --dir web build
pnpm --dir web test:e2e
```

The browser check uses Microsoft Edge on Windows when available. Otherwise, install Playwright Chromium before running it:

```powershell
pnpm --dir web exec playwright install chromium
```

Browser checks create a disposable database and start their own server on an available local port. They leave the application on port 8765 unchanged. Artifacts remain in the ignored `app_data/browser-check/` directory.

- `DAWA_TEST_PYTHON` selects the Python executable for browser-test backend dependencies.
- `DAWA_BROWSER_EXECUTABLE` selects another Chromium-based browser.
- `pnpm --dir web dev` starts the frontend development server with API calls proxied to port 8765.

[GitHub Actions](https://github.com/Pranay207/DawaRakshak-AI/actions/workflows/test.yml) runs the API suite on Python 3.10 and 3.12, builds the frontend and checks the browser workflow with Chromium. The latest recorded local verification includes **63 passing API tests** and a complete browser walkthrough. See [VERIFICATION.md](VERIFICATION.md) for coverage and reproduction details.

### Repository guide

| Path | Contents |
| --- | --- |
| `backend/` | API, screening, workflow rules, authentication and persistence |
| `web/` | React application and frontend build configuration |
| `tests/` | API tests and the complete browser workflow |
| `examples/` | Sample inventory CSV files |
| [VERIFICATION.md](VERIFICATION.md) | Software checks and their scope |
| [PILOT_READINESS.md](PILOT_READINESS.md) | Priorities for a pharmacist-led hospital evaluation |
| `index.html`, `start_demo.bat` | Earlier Ideathon presentation |

## Evidence and clinical scope

The starter reference library contains **23 sourced pairs**: 22 FDA generic-name pairs and one published Indian brand example. It is not a comprehensive Indian medicine dictionary.

**Evidence & screening** can evaluate a supplied labelled CSV and report precision and recall without changing stock. These results describe that dataset; software checks and illustrative examples do not establish clinical performance or reduced medication errors.

DawaRakshak supports pharmacist review. It does not prescribe, recommend substitutions, authorise dispensing or certify a medicine as safe. Representative Indian stock data, pharmacist-led evaluation and hospital governance are required before operational reliance.

Reference sources:

- [FDA Name Differentiation Project](https://www.fda.gov/drugs/medication-errors-related-cder-regulated-drug-products/fda-name-differentiation-project)
- [Published Indian LASA report](https://pmc.ncbi.nlm.nih.gov/articles/PMC11127203/)

## Developer

**Lakshmi Pranay Tej Ravulakol**

AI, ML and full-stack enthusiast · KG Reddy College of Engineering & Technology

[GitHub](https://github.com/Pranay207) · [LinkedIn](https://linkedin.com/in/ravulakollakshmipranaytej)
