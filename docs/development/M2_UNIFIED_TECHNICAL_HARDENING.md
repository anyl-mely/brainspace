# M2 Unified Technical Hardening v2

## Scope

Preserve M2-A and M2-B accepted workflows and UI. No new dependency, database migration, or new business module. Apply is not acceptance; actual quality and manual regression evidence is required.

Implementation checkpoint is PR #52 at `1cd243d`. This document describes observed source behavior. Execution status belongs in [M2-A](M2_A_ACCEPTANCE.md) and [M2-B](M2_B_ACCEPTANCE.md) acceptance records.

## Moderation revision

Approve/reject `PATCH /api/v1/admin/courses/:id/status` requires `status`, `reason`, and `expectedUpdatedAt` (canonical UTC ISO timestamp with three fractional-second digits from the reviewed managed Course). The service compares it to the locked Course row inside the existing Serializable write, before any status/audit update. Missing/malformed timestamps return 400; stale timestamps return 409. Course metadata and lifecycle writes advance the timestamp strictly, including repeat submissions within the same millisecond. Existing instructor-only edits in DRAFT and moderation-only PENDING remain unchanged. Archive/restore use their existing contracts.

Admin review fetches current metadata/content, pins the review revision, and requires reload if that revision changes. Confirmation submits the pinned timestamp.

## Editor drafts and navigation

The shared route tree now runs through a Data Router in production and memory Data Router in route tests. Existing public, guest, role and protected route definitions are retained. Create/Edit course pages each register one navigation blocker and beforeunload listener while a draft or mutation is pending. The existing confirmation dialog handles SPA links, POP history, and programmatic route changes. Successful create navigation bypasses the blocker only after save. Metadata, existing lesson, new lesson, and chapter forms track dirty state separately; changing/closing one form confirms only that form's discard. Dirty inputs survive ordinary metadata refetches; successful saves clear the corresponding dirty state; failed saves do not. Inputs are disabled during writes. The course editor prevents submit with unsaved data or pending writes.

This is in-memory protection, not persistent autosave or multi-author draft merging. Browser beforeunload behavior is browser-controlled. Authentication/session invalidation remains authoritative and may unmount private editors. Remote deletion/access loss may also unmount them; no private draft is stored in localStorage. Archive/restore do not acquire the approve/reject revision precondition.

The Admin Dashboard uses separate snapshots for account/AI totals and course status totals. The grouped Course response provides its total and status breakdown. The displayed course total falls back to the Account response before Course data is available. Query mutations default to zero automatic retries. Successful course commands invalidate the `course` family. For an Admin, they also invalidate the `admin-course-analytics` and `course-audit` keys scoped to that account. The general `admin-analytics` key remains separate. [Course hooks](../../frontend/src/features/course/course-hooks.ts) · [Admin Dashboard](../../frontend/src/features/account/AdminPages.tsx) · [Query defaults](../../frontend/src/app/providers/query-client.ts)

## Verification gates

- Format touched TypeScript/Markdown using the repository's installed Prettier; run the existing backend and frontend `npm run check` gates.
- Use the [Implementation Guide](../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates) for the live suites on an isolated `brainspace_test` target. The historical M2-B runner requires the M2 milestone branch.
- Verify old and current revision, missing/invalid timestamp and simultaneous Admin decisions; stale decisions create no audit log.
- Verify route/role/session regression, navigation by link, Back/Forward, programmatic navigation, reload, cancel/discard, dirty metadata + lesson independently, new lesson/chapter discard, refetch, save failure/success and mutation input lock.
- Verify Admin dashboard and course audit immediately after mutations. Record actual PASS/FAIL/BLOCKED. Do not merge while a required gate fails.

Automated source evidence: [Course integration](../../backend/tests/course.integration.test.ts), [schema tests](../../backend/tests/course.schemas.test.ts), [transaction retry tests](../../backend/tests/course.transaction.test.ts), [review component](../../frontend/src/features/course/CourseAdminPages.test.tsx), [editor component](../../frontend/src/features/course/CourseTeachingPages.test.tsx), [draft state](../../frontend/src/features/course/course-draft.test.tsx) and [router](../../frontend/src/app/router/AppRouter.test.tsx). Use a real browser for native prompt/focus, viewport and end-to-end role/session journeys. This reconciliation did not execute those checks.
