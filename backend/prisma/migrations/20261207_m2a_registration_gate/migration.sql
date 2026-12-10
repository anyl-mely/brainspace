BEGIN;
CREATE TABLE "registration_requests" (
  "email" VARCHAR(254) NOT NULL,
  "token_hash" TEXT NOT NULL,
  "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "registration_requests_pkey" PRIMARY KEY ("email")
);
CREATE UNIQUE INDEX "registration_requests_token_hash_key" ON "registration_requests"("token_hash");
CREATE INDEX "registration_requests_expires_at_idx" ON "registration_requests"("expires_at");
-- Previously issued activation links are no longer accepted. Existing accounts remain intact.
UPDATE "account_email_tokens" SET "consumed_at" = CURRENT_TIMESTAMP
WHERE "purpose" = 'VERIFY_EMAIL' AND "consumed_at" IS NULL;
COMMIT;
