# M2-B — Unified Course Management & Enrollment

Status: implementation candidate; record actual local tests, not an assumed PASS. Issues #16/CORE-04, #17/CORE-05, #18/CORE-06. Dev A owns #16/#17 and reviews domain; Dev C owns #18. Coordinate before applying to a shared working tree. Preserve M2-A v4.6.2, Git branch and workflow.

## Architecture and constraints

- Existing Course/Chapter/Lesson/Enrollment/LessonProgress tables remain; new additive CourseModerationLog table stores actor/course IDs, title snapshot, PENDING → PUBLISHED/REJECTED, reason and time. A decision and its event commit in one transaction. No success event on invalid state or failure; no edit/delete API. DB privileges not immutable at this stage (M5). Account audit contract untouched.
- Course metadata CRUD is limited to an active verified owning Instructor and DRAFT. No client-supplied ownership/status, moderation reason or storage keys. Public catalog only PUBLISHED. Public DTO excludes instructor email/ID, moderation reason, lesson body, enrollment information. Owner/Admin receives managed metadata; enrolled readers also see ARCHIVED metadata.
- Instructor writes and moderation/enrollment/progress use Serializable transactions with bounded retry, parameterized course row locking and a parent row version touch to prevent stale sibling allocations. Per-parent unique sort order; reorder requires exact complete sibling permutation, two-phase positive positions. Up to 100 chapters/course and 200 lessons/chapter (implementation limits). Deleting any chapter or lesson in a course with enrollment is disallowed to preserve learner history. Course hard-delete only DRAFT with zero enrollments.
- DRAFT → PENDING requires at least one lesson; PENDING read-only. Admin approves/rejects with nonblank reason (1–1000). REJECTED or PUBLISHED → DRAFT via explicit confirmation. PUBLISHED → ARCHIVED; no restore from ARCHIVED in v1.0. Existing enrollment survives DRAFT/PENDING/REJECTED but access to unreviewed content is paused. PUBLISHED/ARCHIVED permits enrolled readers; only PUBLISHED accepts new enrollment. Owner previews own content; Admin previews submitted/reviewed courses, not DRAFT lesson bodies. No public lesson preview. No self-enrollment (Instructor can study other instructors' courses).
- Course title 1–150, category 1–80, description ≤10,000, chapter/lesson titles 1–150, Markdown ≤20,000, HTTPS video URL ≤2,048, no URL credentials. API request size also subject to existing Express JSON limit. No file attachments in this slice: the spec permits video URL **or** authorized attachment; video URL chosen, legacy attachmentKey not returned or editable. Video opens external HTTPS link with no opener/referrer; no server fetch or iframe. Markdown deliberately supports headings, bold, list, code and safe HTTPS links; raw HTML treated as text, no remote image load, no HTML injection. Full CommonMark/GFM and controlled private attachment storage are deferred.
- Enrollment is free, unique user/course, idempotent repeat; no new enrollment for archived/draft. Progress uses unique enrollment+lesson, complete/undo idempotent, server rounded percentage (zero when no lessons). Instructor sees only enrollment names/IDs and progress for owned course; no private learning artifacts. UI uses query cache partition by identity/role, authenticated AccountContext, invalidates course queries after successful writes. Course catalog hint preserved for Instructor learner context. Guest login return only safe public course UUID paths.

## API (base /api/v1)

Existing envelope `{success:true,data:...}` and sanitized error envelope; 204 has no body. GET catalog public; optional Bearer for detail; all other APIs require verified sessions. 400 invalid input, 401 unauthenticated, 403 wrong role, 404 inaccessible/private, 409 invalid state/constraint conflict.

| Method & path | Input / result |
|---|---|
| GET /courses | search, exact category, level, page (1–1000), limit (1–100); defaults 1/20. Published DTO list `{items,pagination:{page,limit,total}}` |
| GET /courses/:id | Public or scoped managed DTO: id, title, description, category, level, status, createdAt, updatedAt, instructor:{displayName}, chapterCount. Managed adds instructorId, moderationReason, enrollmentCount |
| GET /instructor/courses | Owner scoped list; same filters plus status |
| POST /courses | title, category, level, optional description; managed DTO (201) |
| PATCH/DELETE /courses/:id | DRAFT metadata subset / 204 delete |
| GET /courses/:id/content | Owner, scoped Admin or eligible enrolled learner; outline `{id,title,status,chapters:[{id,title,sortOrder,lessons:[{id,title,sortOrder}]}],completedIds,total,progress,canManage}` |
| POST /courses/:id/chapters | `{title}`; chapter DTO (201) |
| PATCH/DELETE /chapters/:id | `{title}` / 204 |
| PATCH /courses/:id/chapters/reorder | `{orderedIds:[UUID...]}`; 204 |
| POST /chapters/:id/lessons | `{title,markdown?,videoUrl?:string|null}`; lesson editor DTO (201) |
| PATCH/DELETE /lessons/:id | Editable lesson fields / 204 |
| PATCH /chapters/:id/lessons/reorder | `{orderedIds:[UUID...]}`; 204 |
| GET /lessons/:id | Scoped lesson DTO plus courseId, completed, canComplete. No attachmentKey |
| POST /courses/:id/submit, /reopen-draft, /archive | Managed DTO; state rules above |
| GET /admin/courses | Managed list; status defaults PENDING; admin-only |
| PATCH /admin/courses/:id/status | `{status:'PUBLISHED'|'REJECTED',reason,expectedUpdatedAt}`; ISO UTC timestamp from reviewed Course; stale revision returns 409 without a decision or audit event; transaction + event |
| GET /admin/course-audit-logs | page, limit, optional courseId; separate audit list |
| GET /courses/:id/enrollment | Current learner membership or null (does not reveal private course data) |
| POST /courses/:id/enroll | Idempotent membership `{id,courseId,enrolledAt}` |
| GET /enrollments/me | Page of membership summaries, course identity/title/status/instructor, completed,total,progress,available |
| PATCH /lessons/:id/progress | `{completed:boolean}`; `{completed,total,completedCount,progress}` |
| GET /courses/:id/students/progress | Owner; page of enrollment and user displayName/ID, completed,total,progress |

## UI routes

- `/courses`, `/courses/:courseId` public; catalog/details only real API data.
- `/instructor/courses`, `/instructor/courses/new`, `/instructor/courses/:courseId/edit`, `/instructor/courses/:courseId/students` protected Instructor.
- `/admin/courses`, `/admin/courses/:courseId`, `/admin/course-audit-logs` protected Admin. Account audit still at `/admin/audit-logs`.
- `/app/enrollments`, `/app/enrollments/:courseId`, `/app/enrollments/:courseId/lessons/:lessonId` learner roles. Shared UI, ConfirmationDialog, ActionMenu, Vietnamese labels, pagination, responsive overflow, keyboard navigation and error/loading/empty states.

## Deployment and evidence

1. Stop dev processes; coordinate #18, apply installer dry-run/diff then apply. Never reset local branch or DB.
2. `python scripts/m2b_regression.py --migrate-test` verifies exact isolated DB URLs (127.0.0.1:5434 brainspace_test) then deploys existing + additive migration and grants app permissions. No seed/reset. Testing database must be running. `npm run format` for touched packages; `python scripts/m2b_regression.py --run` checks both Quality Gates and both integration suites, fails on skip/missing evidence, records source fingerprint. Do not accept if any gate is blocked. `--migrate-dev` uses `.env.local-db`, brainspace_dev:15433, only after matching current-source regression evidence passes (runner enforces this) and confirming backup. No production database.
3. Manual T07/T08: Instructor create/edit chapter/lesson, reorder, submit, Admin reject and approve with reason, Guest sees published metadata, Student enroll (repeat), lesson access and progress, Instructor own student summary, reopen/re-review preserves progress, archive old learners retain access, fresh enrollment denied. Check cross-role access, XSS text, network errors, UI responsiveness and workspace context.
4. Verify Git diff, including untracked files (secrets, uploads, .env ignored); audit dependencies, review CI. Record actual test counts/status and sanitized evidence. Do not mark issues Done until review/CI/merge.

## Known limitations and decisions

Separate moderation audit, restricted Markdown subset and video-link-only are deliberate scope decisions. No payment, certificates, rating, marketing media, versioned published content, full E2E automation or private attachments. Enrollment progress reads use bounded per-enrollment counts; optimize with grouped queries/indices after measuring scale. Writes serialize per course, suitable for mock project, not a high-throughput production claim. Production storage, DB privileges, backups and rate limits remain release gates. No test results claimed until actual execution on user's checkout.

### M2-B v1.0.1 — Transaction retry compatibility

- Keep Serializable isolation, the parent course lock, the enrollment unique constraint and the existing three-attempt limit. Retry the entire rolled-back transaction, including its persisted session and role checks, on P2034, PostgreSQL 40001/40P01, and Prisma raw/adapter wrappers that explicitly identify the same conflict. Do not retry arbitrary P2010 errors, unique violations, permissions, connection failures or unknown commit outcomes. Exhausted conflict retries return the existing safe HTTP 409.
- The v1.0 local regression observed one concurrent duplicate enrollment returning HTTP 500; the wrapper mismatch is a source-supported hypothesis, not a confirmed captured SQLSTATE. Preserve the original PostgreSQL integration assertion (both HTTP 200, same ID, one row). Run it repeatedly against the isolated database, then run the complete unified regression. The new unit suite checks compatibility and non-retry behavior. Do not migrate development unless the current-source unified regression passes.

## M2-B v1.0.2 — Course authoring, lifecycle and audit refinement

- Instructor curriculum uses a hierarchical Chapter/Lesson builder. Saved lessons have an explicit Edit action and open in a persistent adjacent editor on desktop; mobile stacks the editor below the outline. Unsaved edits trigger a before-unload warning and a discard confirmation before switching lessons or closing the editor.
- Admin Dashboard course metrics distinguish total courses from DRAFT, PENDING, PUBLISHED, REJECTED and ARCHIVED. Counts come from the database and are not inferred from the public catalog.
- The global Admin Audit page exposes separate Account and Course tabs. Account audit remains in `admin_audit_logs`; course moderation/lifecycle events remain in `course_moderation_logs`. The course log records actor role and a display-name snapshot lookup, without exposing private lesson content.
- Course lifecycle audit records Admin approve/reject, Admin archive/restore and Instructor archive/restore. Instructor may archive only an owned PUBLISHED course and may restore only a course that the same instructor archived. Admin may archive PENDING/PUBLISHED courses and restore any ARCHIVED course. Restore always returns to DRAFT; publication requires a new moderation decision.
- ARCHIVED keeps existing Enrollment and LessonProgress. Existing learners retain access; new enrollment is blocked. Archive/restore never deletes course content or learning history.
- Content versioning is intentionally deferred. Editing a PUBLISHED course still requires reopening it as DRAFT and resubmitting; existing learners temporarily lose lesson access until it is approved again. This limitation is documented for future versioned publishing.

## M2-B v1.0.3 candidate — Restore eligibility hotfix

- `GET /courses/:id/content` adds `canRestore` (boolean). True only for the owner Instructor of an ARCHIVED course whose latest recorded archive is PUBLISHED → ARCHIVED by that same Instructor.
- Admin archives, including PENDING → ARCHIVED, take precedence over older Instructor archives. Unknown legacy archive provenance is Admin-only. No historical audit records are fabricated.
- The Instructor editor exposes Restore only after the server confirms eligibility. The server re-checks under the existing course lock and transaction before writing. Admin can restore legacy archives to DRAFT using the existing endpoint; re-review is required.
- No schema or migration change. Preserve content, enrollment and lesson progress. Re-run the full regression and manual acceptance; do not mark PASS before evidence.

### v1.0.3 unified refinement (candidate)

- Instructor Restore is authorized against the latest lifecycle event, under the existing locked transaction. Missing, contradictory or timestamp-tied provenance is Admin-only, not silently repaired. Browser requests without a JSON body are covered by an integration test. Read-only `--diagnose` can show recorded provenance on the development database; it does not mutate data.
- Admin lesson preview uses a two-column responsive layout, explicit Close and click-to-toggle, selected state and focus return. Approve is primary, Reject is danger, Archive is secondary with destructive confirmation.
- Curriculum ActionMenu has a compact fixed-width trigger. Draft delete actions use server-confirmed, per-item dependency checks. Enrollment alone does not prevent deleting a lesson or chapter; the parent course hard-delete rule is unchanged.
- An Admin archive from PENDING must not expose unapproved content to an existing learner. Recorded PUBLISHED archives and legacy archives from v1.0 preserve enrolled access; pending archives block detail/content/lesson/progress access and mark enrollment availability false. No migration or historical audit fabrication. Preserve enrollment and progress.
- Run formatting, full regression, and manual acceptance. No commit, push or migration by this installer.

### Dependency-aware curriculum deletion (v1.0.3)

- Supersedes the enrollment-wide chapter/lesson deletion restriction only. Course deletion remains blocked when enrollment exists. Owner Instructor and DRAFT are mandatory.
- Hard delete a lesson only if no LessonProgress rows and attachmentKey is null; delete a chapter only if every child lesson satisfies that predicate. Empty chapters are deletable. Check under the existing serializable parent-course lock; the restrictive progress FK remains intact. No file deletion or new storage workflow.
- Owner DRAFT outline returns deletionPolicy with blockedLessonIds and blockedChapterIds; absent policy disables delete. The backend rechecks on each write. Do not expose individual learner progress in that policy.
- Existing lesson ordering remains stable (gaps are harmless; UI derives ordinal from sorted rows). Existing enrollment/outline/student progress queries compute totals dynamically, so deleting an uncompleted lesson may increase the percentage while preserving completed rows. Re-review is mandatory before publication.
- A previously accessed lesson with no saved LessonProgress cannot be distinguished from an unused lesson in this data model. Soft delete, lesson history and full course content versioning remain separate design work; never bypass foreign keys or silently delete completed data.
