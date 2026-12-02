ALTER TABLE "Restaurant" ADD COLUMN "menuSecondaryLanguage" TEXT;
ALTER TABLE "Restaurant" ADD CONSTRAINT "Restaurant_menuSecondaryLanguage_check"
    CHECK ("menuSecondaryLanguage" IN ('en', 'ar'));
ALTER TABLE "Category" ADD COLUMN "menuTranslations" JSONB;
ALTER TABLE "MenuItem" ADD COLUMN "menuTranslations" JSONB;
