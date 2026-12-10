# M2 Unified Technical Hardening v2

## Scope

Preserve M2-A and M2-B accepted workflows and UI. No new dependency, database migration, or new business module. Apply is not acceptance; actual quality and manual regression evidence is required.

## Moderation revision

Approve/reject `PATCH /api/v1/admin/courses/:id/status` requires `status`, `reason`, and `expectedUpdatedAt` (canonical UTC ISO timestamp with three fractional-second digits from the reviewed managed Course). The service compares it to the locked Course row inside the existing Serializable write, before any status/audit update. Missing/malformed timestamps return 400; stale timestamps return 409. Course metadata and lifecycle writes advance the timestamp strictly, including repeat submissions within the same millisecond. Existing instructor-only edits in DRAFT and moderation-only PENDING remain unchanged. Archive/restore use their existing contracts.

Admin review fetches current metadata/content, pins the review revision, and requires reload if that revision changes. Confirmation does not silently substitute a newer timestamp. Successful Admin course mutations invalidate both the existing course query family and the account analytics/course audit prefixes.

## Editor drafts and navigation

The shared route tree now runs through a Data Router in production and memory Data Router in route tests. Existing public, guest, role and protected route definitions are retained. Create/Edit course pages each register one navigation blocker and beforeunload listener while a draft or mutation is pending. The existing confirmation dialog handles SPA links, POP history, and programmatic route changes. Successful create navigation bypasses the blocker only after save. Metadata, existing lesson, new lesson, and chapter forms track dirty state separately; changing/closing one form confirms only that form's discard. Dirty inputs survive ordinary metadata refetches; successful saves clear the corresponding dirty state; failed saves do not. Inputs are disabled during writes. The course editor prevents submit with unsaved data or pending writes.

This is in-memory protection, not persistent autosave or multi-author draft merging. Browser beforeunload behavior is browser-controlled. Authentication/session invalidation remains authoritative and may unmount private editors. Remote deletion/access loss may also unmount them; no private draft is stored in localStorage. Archive/restore do not acquire the approve/reject revision precondition.

## Verification gates

- Format touched TypeScript/Markdown using the repository's installed Prettier; run the existing backend and frontend `npm run check` gates.
- Run `python scripts/m2b_regression.py --run` with the existing isolated brainspace_test setup (no dev/prod database writes, no new migration required for this patch).
- Verify old and current revision, missing/invalid timestamp and simultaneous Admin decisions; stale decisions create no audit log.
- Verify route/role/session regression, navigation by link, Back/Forward, programmatic navigation, reload, cancel/discard, dirty metadata + lesson independently, new lesson/chapter discard, refetch, save failure/success and mutation input lock.
- Verify Admin dashboard and course audit immediately after mutations. Record actual PASS/FAIL/BLOCKED. Do not merge while a required gate fails.
