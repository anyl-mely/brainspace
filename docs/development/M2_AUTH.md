# M2-A account implementation (#13, #14, #15)

Status: implementation prepared; local and CI acceptance must be recorded after execution.

## Contracts

- POST `/auth/register`: email only, HTTP 202; OTP verification and separate completion required (see v3 flow below).
- POST `/auth/login` and `/auth/refresh` (relative to `/api/v1`): user + short-lived HS256 access token; opaque refresh token in HttpOnly cookie. SHA-256 refresh hash stored in the Session row. Refresh atomically replaces the hash, keeps the original absolute expiry, rejects old refresh tokens. Access tokens are checked against active DB session and user on each protected request.
- POST `/auth/logout`: revokes the verified session/cookie session, clears cookie, HTTP 204. Idempotent.
- GET/PATCH `/users/me`: own account; patch allowlist displayName, bio, preferences (v4.4: avatarUrl server-managed) (JSON object). No role/status/password mutation.
- POST `/users/me/change-password`: current password verified, new bcrypt hash, all sessions revoked atomically; HTTP 204.
- GET `/admin/users`: search by name/email, role/status filters, page/limit, allowlisted sort, stable tie-break. Limited account DTO, never passwordHash or preferences.
- PATCH `/admin/users/:id`: ADMIN only; role STUDENT/INSTRUCTOR (no admin grant from web), ACTIVE/LOCKED. Self-demotion/self-lock rejected; at least one active admin preserved. Role changes or locking revoke sessions.
- GET `/admin/analytics`: aggregate counts and token/request totals only, no private content.

## Security and limitations

Access token is held in browser memory only. Refresh is single-flight per tab; startup restores a valid cookie; one retry for requests rejected with 401. Cookies use host-only HttpOnly, SameSite=Lax, Secure in production, path `/api/v1/auth`. Exact Origin is required for register/login/refresh/logout/password change. Local frontend and API must use the same hostname (localhost). Do not use cross-site Vercel/Render cookies with this configuration without implementing and testing a same-site proxy or an explicitly designed cross-site CSRF strategy. Deployment #12 is deferred.

Rate limits are in-memory per IP and endpoint for the single local server: 6 register, 12 login, 60 refresh, 10 password-change requests per minute. Proxy-aware and shared rate limiting must be reviewed before public deployment. Parallel tabs may race refresh rotation; failed refresh never clears the browser cookie at the server. Retry by reloading or sign in. No session secrets, raw refresh values, or passwords are logged or committed. Email verification extension adds a separate migration. Apply it to isolated dev/test DBs without reset.

## Run and verify

Use the existing isolated `.env.local-db` and `.env.test-db` created in M1. Do not reset databases. From backend, load `.env.local-db` to run `npm run dev`. Frontend uses `http://localhost:5173` and existing VITE_API_BASE_URL.

From backend run `npm run format` then `npm run check`. To execute live account integration tests, use Git Bash:

```bash
(
  set -e
  set -a
  source .env.test-db
  set +a
  BRAINSPACE_RUN_DB_TESTS=1 npm run test -- tests/account.integration.test.ts
)
```

The integration test refuses any target other than `brainspace_test` on 127.0.0.1:5434 as `brainspace_app`, creates random test users and deletes only those users at teardown. CI runs it after the temporary database is migrated and seeded. Normal offline checks intentionally skip the DB integration suite. Review the actual results before closing issues.

Frontend: `npm run format` and `npm run check`. Manual demo: register a new student, refresh browser, update own profile, change password and sign in again, sign out; sign in as locally seeded admin and grant Instructor or lock/unlock the newly registered test user. Confirm guards and revocation. Use seeded demo accounts only in local environments. Do not share DEMO_PASSWORD or credentials.

## Email OTP registration and password recovery (v3)

- POST `/auth/register`, `/auth/resend-verification`: normalized email only, generic HTTP 202. No new user until completion. POST `/auth/verify-email`: email, code (exactly six decimal digits), returns `{ grant }` on successful verification. POST `/auth/complete-registration`: token (grant), displayName, password; creates verified STUDENT in a transaction, HTTP 201.
- POST `/auth/forgot-password`: email, generic HTTP 202. POST `/auth/verify-reset-code`: email, code, returns a reset-only grant. POST `/auth/reset-password`: token (grant), newPassword; HTTP 204; consumes grant and revokes all sessions in one transaction. Existing verified active accounts only.
- Codes: crypto.randomInt, five minutes, five failed attempts persisted in DB, 60-second cooldown, five issuances per hour per email/purpose, and shared process-local IP rate limits. HMAC-SHA256 with a purpose-specific key derived from JWT_SECRET; includes purpose, normalized email and issue timestamp. No raw OTP in DB, logs or HTTP responses. Resend invalidates prior code and grant. Successful OTP verification consumes code and issues separate 32-byte random grant; grant is hashed with purpose separation and valid for ten minutes, single-use. No session or access token is issued by verification.
- Frontend three-stage form holds grant only in component memory. Timers are estimates; backend is authoritative. Refresh restarts the flow. Legacy link routes show the new OTP form; old links no longer accepted. New migration keeps existing users, learning data and active sessions. Legacy unverified students can reclaim their own account after verifying email; unverified privileged accounts require administrator-assisted recovery.
- Existing Gmail SMTP configuration remains unchanged. CI uses injected mail sender and isolated test DB; never sends real email. Mailpit optional. Generic request responses do not prove delivery. Review timing side channels, distributed IP rate limits, cleanup of expired challenges, mail provider limits and cookie deployment before public release. No real SMTP secrets or codes in Git.

## Profile & avatar storage (v4.4)

See [M2_PROFILE_STORAGE.md](M2_PROFILE_STORAGE.md) for private image storage and dedicated avatar endpoints. OTP, session and authorization policies are unchanged.

## Admin account management (v4.5)

See [M2_ADMIN.md](M2_ADMIN.md): atomic account-change audit, optional stale-write precondition, safe verification metadata, read-only audit endpoint. Existing OTP/session rules remain in force.

## M2-A final local acceptance (v4.6)

Use [M2_A_ACCEPTANCE.md](M2_A_ACCEPTANCE.md) and `python scripts/m2a_regression.py --run` after formatting and preflight. OTP v3 and private avatar v4.4 supersede original register/URL-write contracts. Keep prior security policies; record actual test/CI evidence separately.


## v4.6.2 — Password validation refinement

Chính sách bcrypt giữ nguyên 8–72 byte UTF-8, không trim/normalize/truncate mật khẩu. Mật khẩu 50 ký tự ASCII vẫn hợp lệ về độ dài; Unicode có thể chiếm nhiều byte. FE dùng password-policy.ts để phân biệt trống, ngắn, dài; Backend vẫn giữ schema và error contract hiện tại. Sai thông tin đăng nhập dùng INVALID_CREDENTIALS chung. Hint tạo mật khẩu mới khuyến nghị từ 15 ký tự, không bắt buộc. Không thay đổi OTP, Session, RBAC hay mật khẩu đã lưu.
