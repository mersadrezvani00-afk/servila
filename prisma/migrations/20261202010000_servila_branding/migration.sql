BEGIN;

ALTER TABLE "PlatformSetting" ALTER COLUMN "platformName" SET DEFAULT 'سرویلا';

UPDATE "PlatformSetting"
SET "platformName" = 'سرویلا'
WHERE "platformName" IN ('میزینو', 'Mizino', 'سکو منو', 'MenuPilot');

ALTER TABLE "ThemeSetting"
  ALTER COLUMN "primaryColor" SET DEFAULT '#fa6744',
  ALTER COLUMN "secondaryColor" SET DEFAULT '#272a31',
  ALTER COLUMN "accentColor" SET DEFAULT '#b8bcc7',
  ALTER COLUMN "backgroundColor" SET DEFAULT '#1f2126',
  ALTER COLUMN "textColor" SET DEFAULT '#edf0f5';

-- Update the former stock palettes. Restaurant edits are retained.
UPDATE "ThemeSetting" AS theme
SET "primaryColor" = '#fa6744',
    "secondaryColor" = '#272a31',
    "accentColor" = '#b8bcc7',
    "backgroundColor" = '#1f2126',
    "textColor" = '#edf0f5'
WHERE COALESCE(BTRIM(theme."customCss"), '') = ''
  AND theme."backgroundColor" = '#ffffff'
  AND (
    (theme."primaryColor" = '#16a34a'
      AND theme."secondaryColor" = '#f5f1e8'
      AND theme."accentColor" = '#f59e0b'
      AND theme."textColor" = '#111827')
    OR
    (theme."primaryColor" = '#e75c00'
      AND theme."secondaryColor" = '#f7f7f7'
      AND theme."accentColor" = '#e75c00'
      AND theme."textColor" = '#171717'
      AND EXISTS (
        SELECT 1
        FROM "Restaurant" AS restaurant
        WHERE restaurant."id" = theme."restaurantId" AND restaurant."slug" = 'demo'
      ))
  );

COMMIT;
