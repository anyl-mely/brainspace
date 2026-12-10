# M2-A v4.6 — Regression, documentation and local acceptance

**Repository checkpoint.** PR #52 received an approving review and merged at `1cd243d`. GitHub reports both the PR run and the merge-commit run successful, including the isolated PostgreSQL step. The final local record below remains open for browser checks, real SMTP and Issue #13/#14 AC decisions. See the [Testing Guide](TESTING_GUIDE.md#bằng-chứng-ci-m2).

Local record status: **prepared, final execution evidence pending**. Scope covers #13 CORE-01, #14 CORE-02, #15 CORE-03 and AUTH-01..06. Historical baseline on `milestone/m2-core-crud`: v4.1–v4.5 accepted by team leader (v4.5: 47/47 reported PASS).

## Current contract and acceptance changes

- Registration now requires email OTP, then a separate single-use grant to complete creation. Duplicate *request* for an existing verified account returns the same generic 202, not the original 409, and creates no duplicate user. Reuse/invalid grant is rejected. Email uniqueness remains enforced. Legacy unverified student reclaim follows the v3 policy. This is an intentional anti-enumeration change; align Issue #13 AC and T01 before closure.
- `avatarUrl` remains in User DTO, but is server-managed. PATCH `/users/me` only accepts displayName, bio, preferences. POST/GET/DELETE own-avatar routes handle bytes and references; arbitrary avatarUrl (including null) via PATCH is rejected. Align Issue #14 AC before closure.
- Admin may grant STUDENT/INSTRUCTOR only; server checks self-lock/demotion, last active admin, invalidates sessions and relevant challenges and writes one transactional log per actual role/status change. `expectedUpdatedAt` is optional for compatibility; UI sends it and handles stale 409. Audit log is application append-only, not tamper-proof at database level.
- [Account and session](M2_AUTH.md), [Profile and storage](M2_PROFILE_STORAGE.md), [Admin and audit](M2_ADMIN.md), [API](../design/API_SPECIFICATION.md), [Test guide](TESTING_GUIDE.md) are normative implementation references together; no migration edits.

## Execution (Windows Git Bash, repository root)

For current development branches, use the package scripts and isolated DB target in the [Implementation Guide](../../IMPLEMENTATION_GUIDE.md#5-testing-và-quality-gates). The historical commands below reconstruct the M2 milestone run. The runner preflight requires `milestone/m2-core-crud`.

Stop dev processes. Check reviewed dependencies already installed and DB testing container running. `.env.test-db` in backend must specify NODE_ENV=test, app/migrator roles and loopback 127.0.0.1:5434 / brainspace_test; do not share its contents. Test database already has all migrations/grants through v4.5. If it does not, stop and follow existing test-only migration procedure. No seed, reset or development DB access is needed.

```
(cd backend && npm run format)
(cd frontend && npm run format)
python scripts/m2a_regression.py --preflight
python scripts/m2a_regression.py --run
```

The runner checks target URL and required paths, runs backend and frontend `npm run check`, then explicitly runs existing account DB integration with `BRAINSPACE_RUN_DB_TESTS=1` and verifies executed Vitest assertions (not just exit code). The integration test itself verifies actual DB identity. Runner writes a sanitized summary outside the repo (HEAD, dirty flag, source fingerprint, exit codes, executed DB tests). It does not install, migrate, seed, reset, run Git mutations or make a CI claim. The npm commands can produce normal ignored generated/build outputs; tests write only isolated fixtures. Review terminal logs and remove secrets before sharing. If preflight fails, do not weaken guards; inspect configuration privately. Runner supports a literal key=value test env file with optional whole-value quotes, not shell expansions. Re-run after fixing any failures. Source fingerprint is a local evidence identifier, not a commit signature.

## Requirement traceability (all final statuses pending until execution)

| Issue / test | Expected | Evidence |
|---|---|---|
| #13 AC1 / T01 | Normalized unique email, OTP + grant, bcrypt 8–72 UTF-8 bytes, STUDENT server-side; duplicate request generic 202, no duplicate | account integration + OTP tests + manual SMTP; AC delta approval |
| #13 AC2 / T02 | DB-backed short JWT, hashed rotating refresh, origin/cookie policy, revoke | account integration, API/client and provider tests; browser refresh/logout |
| #13 AC3 / T02/T03 | Wrong credential 401, rate limit 429, old session denied, UI/guard | account integration + router + manual |
| #14 AC1 / AUTH-03 | Own profile only, allowlisted fields, avatar separate and owner-only | account schema, integration, avatar-storage/ProfileExperience; AC delta approval |
| #14 AC2 / AUTH-04 | Correct old password, new hash, revoke; reset grant single-use | account integration and manual |
| #14 AC3 / T23 | Validation, error/empty/loading, forbidden fields and token reuse rejected | backend/frontend tests and manual |
| #15 AC1 / T03 | Search/filter/page, promote/demote, lock/unlock, active session revoked | account integration + AdminExperience |
| #15 AC2 / T03 | Guest 401, wrong role 403, protected self/last admin, cross-owner avatar 404 | integration + route guards; last-admin scenarios on isolated fixtures only |
| #15 AC3 / AUTH-05/06 | Counts/usage only, no private learning content, admin guards, audit transaction | integration + UI, database constraint rollback regression |

## Manual regression matrix

Use disposable test accounts and images; do not use the only admin or real customer data. Record PASS/FAIL/BLOCKED/NOT RUN, environment/head/fingerprint, expected/actual and sanitized evidence. Do not mark an item from prior acceptance alone if the present run is meant to be final evidence.

| ID | Scenario | Expected |
|---|---|---|
| R01 | Guest catalog, registration OTP, resend/cooldown, wrong/expired OTP, valid grant, reuse | Email first, no user before completion, one verified STUDENT, invalid/reused code/grant rejected |
| R02 | Login wrong/correct, refresh, reload, logout, old token | Generic 401, authorized correct workspace, revoked session denied |
| R03 | Forgot password, reset grant, old/new password | Generic request, single-use grant, old password/session invalid |
| R04 | Student/Instructor/Admin, direct URLs including audit, forbidden roles | correct workspace; wrong role denied; no private content |
| R05 | Profile valid/invalid name/bio, dirty draft, change password | save/persist, clear localized errors, preferences preserved, revoke |
| R06 | Valid avatar PNG/JPEG/WebP, preview/cancel, replace/delete/reload | own current image and header synchronized, fallback initials, old version inaccessible |
| R07 | Fake/SVG/oversized image, arbitrary avatarUrl, cross-account version | no unauthorized write/read, correct failure, existing avatar intact |
| R08 | Admin search/filter/page/detail/refresh, real analytics | minimal DTO, correct counts, no fake data |
| R09 | Admin confirm/cancel, role/lock/unlock, stale 409, audit filter/page | exactly one event per actual change, no audit on cancel/no-op/denied, current session revoked |
| R10 | Profile preserves workspace, role-specific public labels, active nav, instructor context after reload | correct navigation with no security privilege changes |
| R11 | Desktop/tablet/mobile (1440/768/390px), Tab, focus, Escape/dialog, skip link | no accidental clipping/overflow; keyboard usable |
| R12 | Offline/error/empty/loading, missing avatar and recovery | appropriate UI without raw technical errors/secrets |
| R13 | Real SMTP local using disposable inbox (not CI) | OTP received and both flows complete; no OTP shown in logs/response |
| R14 | Git diff, tracked filenames, migrations, package lock, docs | no secrets or uploads, additive migrations unchanged, dependency consistency, AC alignment |

## Review findings and remaining gates

- Strengthened DB integration: check the *recovered active* token before/after promotion (the former test checked an already-revoked token); no-op/stale request must preserve state and the current instructor session; an intentionally invalid audit insert in a transaction must reject and roll back the temporary target's update. This checks DB constraint and rollback, not a simulated failure of the production service's audit call. Existing assertions remain.
- `expectedUpdatedAt` optional compatibility and millisecond timestamp comparison are known constraints. No absolute idempotency or distributed locks promised. Review if concurrency needs a version counter before scaling.
- M5 release blockers: private durable storage and backups/orphan reconciliation, distributed/proxy-aware limits and mail delivery/rate policy, same-site cookie deployment and CSRF review, DB-level audit grants/retention, security event logs, deployment smoke and recovery. Audit log does not log failed security actions. No MFA, account deletion or admin hierarchy in v1 scope unless approved. Full project E2E and CI review remain later gates.
- v4.6 does not prove full WCAG, code coverage, penetration testing, production-readiness or clean-clone CI. Separate dependency audit, inspect `npm audit` findings (do not force-fix), Git secret review, then PR review/CI after explicit approval. No automatic issue closure or board mutation.

## Final local acceptance record (fill with actual evidence)

- Date / operator / branch / HEAD / source fingerprint:
- Backend check / Frontend check / executed DB integration counts:
- T01–T03 and R01–R14 status and evidence:
- Issue #13/#14 contract delta approved by team leader:
- P0 defects remaining (must be zero for local acceptance):
- P1 deferrals / owner / milestone:
- CI, peer review and merge: verified for PR #52. See the repository checkpoint above.

## v4.6.1 — Follow-up to product experience feedback

Three reported issues: duplicate dashboard audit link, misleading credential error, inconsistent user-row actions. Fixed in frontend only; prior DB migrations and API contracts are unchanged. Stable `INVALID_CREDENTIALS` and `INVALID_CURRENT_PASSWORD` codes now have specific Vietnamese messages; unknown 5xx errors receive a safe system message, not a credential error. Existing rate-limit, OTP and session handling is retained.

Re-run `npm run format` in frontend, then the v4.6 regression runner on the isolated test DB. Expected additional cases: 9 shared ActionMenu tests, 3 AdminUserActions tests, 4 error-label tests (117 + 16 = 133 expected frontend tests; 15 files; counts pending actual execution). Verify wrong password and nonexistent email share the same message, valid login succeeds, dashboard has only one in-content audit link, all action triggers align, menu/confirmation and audit behavior remain correct on desktop/mobile and keyboard. Retain prior v4.6 evidence separately; collect a new report.json for the refined source fingerprint. No new dependency, database migration or issue closure.


## v4.6.2 — Targeted regression

- [ ] Kiểm tra bảng người dùng, căn ngang/dọc, badge Bạn, ngày giờ và menu các tài khoản khác.
- [ ] Kiểm tra độ dài 0/7/8/50/72/73 byte, Unicode và emoji ở FE/BE.
- [ ] Kiểm tra đăng nhập/đăng ký/đổi/đặt lại mật khẩu; thông báo trống, ngắn, dài và sai credential; không cắt mật khẩu.
- [ ] Frontend/Backend Quality Gate và DB integration thật PASS; lưu evidence mới và rà soát git diff.

Không đánh dấu PASS trước khi chạy trên local. Không có migration hoặc dependency mới.
