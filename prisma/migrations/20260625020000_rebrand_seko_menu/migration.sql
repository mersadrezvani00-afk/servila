ALTER TABLE "PlatformSetting"
ALTER COLUMN "platformName" SET DEFAULT 'سکو منو';

UPDATE "PlatformSetting"
SET "platformName" = 'سکو منو'
WHERE "platformName" = 'MenuPilot';
