# M2-B local acceptance evidence

Status: NOT RUN for local acceptance. GitHub CI results are recorded separately in the [Testing Guide](TESTING_GUIDE.md#bằng-chứng-ci-m2). Enter local checkout, timestamp, source fingerprint and report path after a run.

| Gate | Status / actual evidence |
|---|---|
| Dry-run, scope, backup | NOT RUN |
| Test DB migration/grants | NOT RUN |
| Backend format/lint/typecheck/tests/build | NOT RUN |
| Frontend format/lint/typecheck/tests/build | NOT RUN |
| Account real DB integration | NOT RUN |
| Course real DB integration | NOT RUN |
| M2-B regression report, source/head unchanged | NOT RUN |
| Dev DB migration/grants (after test success) | NOT RUN |
| T07 authoring, moderation, visibility, audit | NOT RUN |
| T08 enrollment, ownership, learning progress | NOT RUN |
| Responsive, keyboard, error/loading/empty UI | NOT RUN |
| Git tracked/untracked content + dependencies | NOT RUN |
| #16/#17/#18 AC and local acceptance (Dev C coordination) | NOT RUN |
| PR review/CI/merge | PR #52 APPROVED and merged at `1cd243d`. PR and merge-commit CI succeeded |

Manual journeys: use test identities with distinct Instructor, Student and Admin roles. Never use live user data in evidence. See M2_COURSES.md for explicit business decisions and known limitations.

## M2-B v1.0.2 — Manual product acceptance additions

- Instructor curriculum hierarchy is clear; Chapter and Lesson actions use the shared ActionMenu.
- Selecting a saved lesson opens its editor beside the curriculum on desktop; the edit action is explicit and does not require scrolling to the bottom.
- Unsaved lesson changes warn before browser exit, switching lessons or closing the editor; discard confirmation behaves correctly.
- Admin Dashboard shows total course count and accurate counts for all five lifecycle states.
- Global Admin Audit page has Account and Course tabs. Successful approve, reject, archive and restore actions appear in the Course tab with actor, role, course, before/after status, reason and time.
- Instructor may archive only own PUBLISHED courses and restore only courses the same Instructor archived. Admin may archive PENDING/PUBLISHED and restore any ARCHIVED course.
- Restore always returns to DRAFT and requires resubmission/reapproval before public visibility. Existing Enrollment and LessonProgress remain intact.

## Hardening v2 regression evidence to record

- [Course PostgreSQL tests](../../backend/tests/course.integration.test.ts) cover stale/resubmitted review revisions, simultaneous decisions, archive provenance, dependency-aware curriculum deletion and retention of progress. [Frontend tests](../../frontend/src/features/course/CourseTeachingPages.test.tsx) cover editor draft transitions. [review tests](../../frontend/src/features/course/CourseAdminPages.test.tsx) cover the pinned revision.
- Manual browser evidence remains separate for link/history/programmatic navigation, browser reload/close, native dialog focus, failed/retried save and dashboard/audit refresh. Check that an Admin archive from PENDING leaves existing enrollment visible but unavailable to learners. Use the [hardening verification guide](M2_UNIFIED_TECHNICAL_HARDENING.md).
