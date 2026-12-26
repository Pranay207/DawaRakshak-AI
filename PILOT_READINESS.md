# DawaRakshak: review before a hospital pilot

This review examines the current application and code from the perspective of a pharmacist managing stock and follow-up work. It has not involved observation of a hospital dispensary or interviews with practising pharmacists. It is a product-readiness assessment, not clinical sign-off.

The software has a useful foundation: import previews, explicit stock changes, individual accounts, review history, separate action completion and verification, package photos, and tested recovery. Passing software tests establishes expected application behaviour; it does not establish clinical detection performance or reduced medication harm.

My recommendation is to begin with a pharmacist-led shadow evaluation after agreeing the scope and responsibilities below. Operational reliance needs further validation.

## Highest-priority changes

| Priority | Current finding | Next improvement |
|---|---|---|
| 1 | Screening starts with a reference pair or similar names. Photos do not generate packaging-similarity alerts. Staff cannot manually create a pair for unrelated names with confusing packaging. The starter library contains 23 pairs, including one Indian brand example. | Add **Report a possible mix-up** from any two stocked items, with a packaging/name/strength/route reason and optional photographs. Let a designated pharmacist approve hospital-specific pairs and aliases, with source, version and review date. Evaluate on the hospital's formulary, including pairs the algorithm does not flag. |
| 2 | An inventory record has one free-text shelf; different bins for the same product need different inventory codes. Manufacturer, route and package details can be missing; a filled strength field can still contain ambiguous text. An upload timestamp does not establish when the source stock export was created. | Separate product identity from structured department/rack/bin records, including several locations for one product. Distinguish confirmed, missing and unverified product details. Capture source-export time, show freshness prominently and make matching errors easy to correct. Product barcodes can support identification where the hospital has a maintained mapping and a documented fallback. |
| 3 | Confirming a pair puts it in the LASA register, even when no action has been assigned. The LASA CSV and action CSV are separate. | Show **Risk confirmed → Action required → Awaiting verification → Control verified** clearly, while retaining the pair as a continuing risk record. Include owner, action status, due date, evidence and verification date in a combined report. A green action status must not suggest that dispensing is authorised or that the risk has disappeared. |
| 4 | Completion and verification require short free-text notes. Actions cannot be reassigned or closed as no longer applicable. Removing an item can leave a reopened action that cannot be completed because the pair is archived. | Add structured evidence tied to the current stock/package version, such as which actual bin or package was checked. Support reassignment, due-date changes, escalation and reasoned closure when stock is retired. Preserve the history. Require a different authorised reviewer for verification. |
| 5 | Any relevant item change can reopen related decisions and actions. Earlier completion evidence remains visible after reopening. | Agree reopening rules with the pharmacist lead. Explain the precise reason, distinguish historical evidence from current evidence, and provide an actionable “changed since last review” queue. Track repeat dismissals and unnecessary reviews to assess workload. |
| 6 | Administrators can currently record pair decisions and verify actions as well as manage access. | Separate administrative permissions from clinical approval permissions. The hospital should designate and verify who may perform pharmacist review; an administrator account alone should not confer that authority. |

WHO describes LASA hazards involving names, packaging and presentation, which supports reviewing more than name similarity. Its guidance should inform the hospital's locally approved process. [WHO LASA guidance](https://www.who.int/publications/i/item/9789240058897)

ISMP's current hospital guidance includes evaluating new-product barcodes and handling scanning failures. Product identification should complement the hospital's existing safety controls. [ISMP 2026–2027 best practices](https://online.ecri.org/hubfs/ISMP/Resources/ISMP_TargetedMedicationSafetyBestPractices_Hospitals.pdf)

## Usability and operational preparation

Provide an explicit sign-in page and separate first-time setup; this is now implemented at /login and /setup. Use clear action wording, a concise daily list, useful filters for overdue/unassigned work, and an efficient review-and-next flow. Test these with actual pharmacists during ordinary and busy periods.

Printable registers and labels may help, but label wording and placement need hospital approval. Use maintained, sourced Tall Man lettering patterns where appropriate rather than inventing them. [FDA name differentiation project](https://www.fda.gov/drugs/medication-errors-related-cder-regulated-drug-products/fda-name-differentiation-project)

For a single-computer evaluation, agree a managed device, individual accounts, protected backup storage outside that device, a tested recovery process, inactivity locking and a downtime procedure. The current eight-hour session expiry is not an inactivity lock. The current deployment is local-only; several people using different devices would require a separately reviewed hospital-hosted deployment. Do not expand network access by merely changing the listening address.

## Suggested initial evaluation

Start with one dispensary, two designated pharmacist reviewers and a proposed two-to-four-week shadow phase. These are planning suggestions, not validated requirements. Keep existing clinical controls in place and require the hospital's normal approval process for any real storage or labelling change.

Have pharmacists independently assess known local hazards and a representative sample of unflagged pairs. Resolve disagreements and separate the evaluation set from examples used to tune matching rules. Keep the algorithm and reference-library versions with the results.

Measure useful flags and missed hazards, false alerts per 100 stocked products, review time, identification/import problems, stale stock files, overdue actions and the quality of independently verified changes. Agree acceptance criteria and a response to important misses with the hospital lead before starting. Counts of flags or verified tasks do not establish a percentage reduction in medication errors.

The first development increment should address manual hazard reporting, dependable product/location records and explicit risk-to-action reporting. Those changes would make the pharmacist's daily questions easier to answer: what changed, what needs attention, and what was actually checked.
