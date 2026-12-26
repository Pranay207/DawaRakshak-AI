# Local verification

Verified with the built React interface and FastAPI server on Windows.

- Python API/workflow suite: **63 tests passed**. Two upstream deprecation warnings were reported; no test failures.
- Frontend: TypeScript check and Vite production build passed.
- Browser: Microsoft Edge, controlled with Playwright, using a separate temporary database on an automatically selected available port. All workflow checks passed with zero browser runtime errors.
- Mobile and tablet layouts: 390 x 844 and 768 x 1024 pixels; inventory, review, LASA register, actions, photos, evidence and settings had no page-wide horizontal overflow.
- Windows installer and launcher PowerShell scripts passed syntax checks.

## Browser checks completed

1. Create the initial administrator account and sign in.
2. Create an individual pharmacy staff account.
3. Upload an ERP-style CSV, map arbitrary headings, discard an unrelated price column, save a mapping profile, preview and apply.
4. Confirm a LASA pair under the signed-in reviewer identity.
5. Download the LASA register CSV and check that it contains the pair and reviewer.
6. Assign an action to staff with a due date.
7. Sign in as the owner and record completion evidence.
8. Sign in as a different reviewer/administrator and verify the action.
9. Download the action register with its evidence and history.
10. Upload two dated package versions; compare the images and retain previous versions.
11. Confirm that new package evidence reopens the relevant pair and action.
12. Run the labelled-pair screening benchmark without modifying inventory.
13. Create and download a database backup.
14. Make an additional account change, restore the backup and confirm that the later account is gone.
15. Confirm that restoration signs out the session and that the restored administrator can sign in.
16. Change the administrator password through the visible form, confirm sign-out and sign in with the new password.
17. Exercise the mobile and tablet layouts.
18. Open `/login` and `/setup` directly, confirm separate forms, verify first-time password confirmation, and return to the requested workspace after sign-in.
19. Confirm configured installations cannot repeat setup, invalid credentials leave the user on login, and external return URLs stay inside the app.
20. Register a personal account from the sign-in page, check duplicate usernames and password confirmation, verify access is blocked pending approval, approve the request as an administrator, then sign in with the personal credentials and assigned staff permissions.
21. Choose Administrator or Pharmacy team on the sign-in page; reject a valid account under the wrong option without creating a session, switch options and sign in successfully, and confirm the assigned role in the workspace. Both choices fit the mobile and tablet layouts.

Additional API tests cover stale import/review/action versions, removal confirmation and archived history, rejected CSVs, file/mapping/workspace binding, unit normalisation, missing data, account roles and forged reviewer identity, last-administrator protection, duplicate/cross-workspace photo access, corrupt-backup rejection, photo recovery, backup session invalidation, expired sessions, registration privilege controls and attempt limits, pending-account persistence across restarts, exact password preservation, password reset and account disablement, malformed benchmark rows, invalid image formats, application JSON integrity on restore, manual action reopening and administration-route differences. Sign-in tests cover all assigned roles, both wrong-option directions, generic invalid-password responses and pending-account rejection under either option; existing API clients that omit the option retain their assigned permissions.

## Reproduce the checks

```powershell
& '.venv/Scripts/python.exe' -m pip install -r requirements-dev.txt
& '.venv/Scripts/python.exe' -m pytest -q
& '.venv/Scripts/python.exe' -m pip check
pnpm --dir web install --frozen-lockfile
pnpm --dir web build
pnpm --dir web test:e2e
```

The browser check generates its own fixture and temporary database, starts and stops its own local server, and leaves the application on port 8765 alone. On hosts without Microsoft Edge, install Playwright Chromium as described in README.md. Windows PowerShell launcher/installer syntax and staged-file whitespace checks passed. The staged source was checked to exclude local databases, credentials, recordings and build/dependency folders.

GitHub Actions is configured to repeat API checks on Python 3.10/3.12 and the browser workflow on Linux with Chromium. Local results above do not claim a remote CI result.

## Existing data

The original local database was backed up before the upgrade. Its practice stock (13 items) and one prior review were retained. Browser testing used separate databases; sample test accounts and synthetic package images were not added to the Pharmacy workspace.

## Limits of these checks

This establishes software workflow behaviour on this computer. It does not establish clinical sensitivity, specificity, prevented-error rates, regulatory approval, hospital pilot acceptance or production deployment readiness. The reference library is a sourced starter set; a representative Indian stock benchmark and pharmacist-led evaluation remain necessary.
