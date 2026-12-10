# M2-A v4.4 — User Profile, Avatar Upload & Storage Service

Scope: #14, additive avatar endpoints, server-owned avatar references, Vietnamese-first Profile & Security UI and Account Menu synchronization. Navigation v4.3.1, session/OTP/RBAC, password change implementation, Prisma schema and migrations remain unchanged.

## Storage policy

- The merged [backend manifest](../../backend/package.json) pins `sharp`. The [image normalizer](../../backend/src/modules/account/avatar-image.ts) checks and re-encodes bytes before the [avatar service](../../backend/src/modules/account/avatar.service.ts) updates the user's reference.
- `ObjectStorage` exposes `put` (immutable key), `read` (bounded bytes) and idempotent `remove`; only feature services decide authorization. `LocalObjectStorage` writes under `backend/uploads/objects` by default in development (run backend from backend directory; existing root `.gitignore` ignores `uploads/`). No Express static mount. A configured `STORAGE_LOCAL_ROOT` must be an absolute, trusted private directory outside public serving paths. Test storage uses an isolated temporary directory, not development storage. Production refuses to start the account router without an explicit storage root; a durable private storage provider/volume, backup, monitoring and orphan reconciliation are release gates at M5. Do not put a production service on ephemeral local disk or share this adapter with untrusted filesystem writers. Do not store real files in Git.
- JPEG, PNG, WebP input up to 2 MiB and 12 million decoded pixels. MIME and file signatures must agree with actual image decoder format. Reject invalid input, unsupported formats (including SVG/GIF), oversized images, and multi-page/animated input detected by the decoder. Re-encode a single square 384x384 WebP, max 256 KiB; strip original EXIF/GPS/filename. No arbitrary URL ingestion or external image requests. Process-local rate limit and at most two concurrent image-processing operations. Review quotas, memory, decompression, native dependency updates and rate limiting again before public release.
- Reuse `users.avatar_url` / `avatarUrl` (nullable): new managed values are relative API references `/api/v1/users/me/avatar/<uuid>`. The version is random and the object key is `avatars/<verified-user-id>/<version>.webp`. This reference is not a public image URL. GET requires the caller's bearer token and the current avatar version of that same account. Image data is returned as bounded Base64 WebP JSON, with no-store, to preserve the existing authenticated JSON Fetch client. No persistent browser cache or third-party images. Old absolute URL values are preserved until explicit replacement/removal and never fetched by the new UI. No data migration.
- Intentional write-contract refinement: generic PATCH `/users/me` accepts displayName, bio and preferences only. `avatarUrl` is read-only to clients; use dedicated upload/delete endpoints. Reject arbitrary avatar references, including null via generic PATCH. Existing profile data, preferences, email, role and sessions stay unchanged.
- New objects are written before the DB transaction. Transaction revalidates session, compares the previous reference (optimistic concurrency), updates only the avatar field and returns the user DTO. Cleanup of the superseded object happens after commit. On a known transaction rejection, clean the candidate; on ambiguous DB failure retain it for reconciliation rather than risk deleting a live object. Cleanup failures warn without logging path, credentials or image bytes; reconciliation/retention and distributed storage are M5 follow-ups. No filesystem/DB distributed transaction or cross-instance lock is claimed.

## Avatar API (base `/api/v1`)

| Method | Path | Input | Result |
|---|---|---|---|
| POST | `/users/me/avatar` | Bearer + allowed Origin; raw JPEG/PNG/WebP request body | 200 user DTO |
| GET | `/users/me/avatar/:version` | Bearer; own current version only | 200 `{ contentType: "image/webp", base64 }`, success envelope |
| DELETE | `/users/me/avatar` | Bearer + allowed Origin | 200 user DTO, avatarUrl null |

Expected errors: 400 INVALID_AVATAR, 401 UNAUTHENTICATED, 403 FORBIDDEN, 404 NOT_FOUND, 409 CONFLICT, 413 PAYLOAD_TOO_LARGE, 415 UNSUPPORTED_MEDIA_TYPE, 429 RATE_LIMITED, 503 STORAGE_UNAVAILABLE. API errors are localized at the UI boundary. Existing app JSON limit is not raised; POST uses route-specific bounded raw parsing after origin/auth/rate checks.

## Frontend

- `/profile` and its workspace query hint remain unchanged. Personal information and Security use accessible section buttons. Draft is preserved while switching sections, not promised across route changes/refresh. Email is read-only, role and verification display only. PATCH sends only name and bio; preferences preserved. Original PasswordForm retained. Preview is a temporary object URL revoked when replaced/unmounted; upload starts only after explicit save. Delete requires confirmation.
- Profile and account header share owner-scoped TanStack Query keys; name and avatar refetch after mutations. No token/grant copied to URL or storage. The previous AuthProvider's cache clear is preserved. Header loads private avatar by version via account request, never renders arbitrary avatarUrl. Missing/broken images fall back to initials. Admin table still uses initials (cross-user avatar retrieval is intentionally not added).

## Verification

Source coverage includes [avatar-storage unit tests](../../backend/tests/avatar-storage.test.ts), [account DB integration](../../backend/tests/account.integration.test.ts) and [ProfileExperience component tests](../../frontend/src/features/account/ProfileExperience.test.tsx). Native browser interactions and production storage require separate runtime evidence.

Run backend format and check, then existing isolated DB account integration (BRAINSPACE_RUN_DB_TESTS=1, backend `.env.test-db`, loopback 5434 / brainspace_test). Test uses random temporary users/storage and cleans up after. CI's existing account integration command covers the new assertions. Run frontend format/check. Do not reset, migrate or seed development DB just for this package. Manual: upload valid image, cancel preview, reject SVG/fake/oversize, replace/delete, verify across reload and role-specific header, check legacy URL fallback, profile and password change, verify session/OTP regression and responsive keyboard. Record actual PASS/FAIL/NOT RUN.
