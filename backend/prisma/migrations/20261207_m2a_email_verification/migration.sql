BEGIN;
CREATE TYPE "AccountEmailPurpose" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD');
ALTER TABLE "users" ADD COLUMN "email_verified_at" TIMESTAMPTZ(3);
CREATE TABLE "account_email_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "purpose" "AccountEmailPurpose" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    CONSTRAINT "account_email_tokens_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "account_email_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "account_email_tokens_token_hash_key" ON "account_email_tokens"("token_hash");
CREATE UNIQUE INDEX "account_email_tokens_user_id_purpose_key" ON "account_email_tokens"("user_id", "purpose");
-- All existing sessions must sign in again. No accounts or learning data are deleted.
UPDATE "sessions" SET "revoked_at" = CURRENT_TIMESTAMP, "updated_at" = CURRENT_TIMESTAMP WHERE "revoked_at" IS NULL;
COMMIT;
