ALTER TABLE "Restaurant" ADD COLUMN "menuLanguages" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE "Restaurant"
SET "menuLanguages" = ARRAY["menuSecondaryLanguage"]
WHERE "menuSecondaryLanguage" IN ('en', 'ar');
