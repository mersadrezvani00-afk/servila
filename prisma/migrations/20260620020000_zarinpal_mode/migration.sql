CREATE TYPE "ZarinpalMode" AS ENUM ('SANDBOX', 'PRODUCTION');

ALTER TABLE "PlatformSetting"
ADD COLUMN "zarinpalMode" "ZarinpalMode";
