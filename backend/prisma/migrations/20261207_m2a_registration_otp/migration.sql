BEGIN;
-- Add OTP state without changing previous migration files or deleting accounts.
ALTER TABLE "registration_requests"
  ADD COLUMN "otp_hash" TEXT,
  ADD COLUMN "verified_at" TIMESTAMPTZ(3),
  ADD COLUMN "failed_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "request_window_start" TIMESTAMPTZ(3),
  ADD COLUMN "request_count" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "registration_requests_otp_attempts_check" CHECK ("failed_attempts" BETWEEN 0 AND 5),
  ADD CONSTRAINT "registration_requests_otp_requests_check" CHECK ("request_count" BETWEEN 0 AND 5);
ALTER TABLE "account_email_tokens"
  ADD COLUMN "otp_hash" TEXT,
  ADD COLUMN "verified_at" TIMESTAMPTZ(3),
  ADD COLUMN "failed_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "request_window_start" TIMESTAMPTZ(3),
  ADD COLUMN "request_count" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "account_email_tokens_otp_attempts_check" CHECK ("failed_attempts" BETWEEN 0 AND 5),
  ADD CONSTRAINT "account_email_tokens_otp_requests_check" CHECK ("request_count" BETWEEN 0 AND 5);
-- Invalidate v2 links; enable fresh OTP requests immediately. Keep all users and sessions.
UPDATE "registration_requests" SET "expires_at" = LEAST("expires_at", CURRENT_TIMESTAMP), "issued_at" = LEAST("issued_at", CURRENT_TIMESTAMP - INTERVAL '60 seconds');
UPDATE "account_email_tokens" SET "consumed_at" = COALESCE("consumed_at", CURRENT_TIMESTAMP), "issued_at" = LEAST("issued_at", CURRENT_TIMESTAMP - INTERVAL '60 seconds');
COMMIT;
