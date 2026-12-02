CREATE TABLE "RestaurantPublicSlug" (
  "slug" TEXT PRIMARY KEY,
  "restaurantId" TEXT REFERENCES "Restaurant"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "RestaurantPublicSlug_restaurantId_idx" ON "RestaurantPublicSlug"("restaurantId");

INSERT INTO "RestaurantPublicSlug" ("slug", "restaurantId")
SELECT "slug", "id" FROM "Restaurant";

-- Preserve prior slugs when existing audit entries agree on the restaurant.
WITH recorded_slugs AS (
  SELECT log."metadata" ->> 'slug' AS "slug", r."id" AS "restaurantId"
  FROM "AuditLog" AS log
  JOIN "Restaurant" AS r ON r."id" = log."restaurantId" AND r."id" = log."entityId"
  WHERE log."entityType" = 'Restaurant' AND log."action" IN ('restaurant.created', 'restaurant.updated')
    AND (log."metadata" ->> 'slug') ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    AND length(log."metadata" ->> 'slug') <= 120
)
INSERT INTO "RestaurantPublicSlug" ("slug", "restaurantId")
SELECT "slug", min("restaurantId") FROM recorded_slugs GROUP BY "slug"
HAVING count(DISTINCT "restaurantId") = 1
ON CONFLICT ("slug") DO NOTHING;

CREATE FUNCTION reserve_restaurant_public_slug() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "RestaurantPublicSlug" ("slug", "restaurantId") VALUES (NEW."slug", NEW."id")
  ON CONFLICT ("slug") DO UPDATE SET "restaurantId" = EXCLUDED."restaurantId"
  WHERE "RestaurantPublicSlug"."restaurantId" = EXCLUDED."restaurantId";
  IF NOT FOUND THEN
    RAISE unique_violation USING CONSTRAINT = 'RestaurantPublicSlug_pkey', MESSAGE = 'Restaurant public slug is already reserved';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER restaurant_public_slug_reserved
AFTER INSERT OR UPDATE OF "slug" ON "Restaurant"
FOR EACH ROW EXECUTE FUNCTION reserve_restaurant_public_slug();
