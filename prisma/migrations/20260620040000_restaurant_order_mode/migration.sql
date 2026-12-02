CREATE TYPE "RestaurantOrderMode" AS ENUM ('TABLE', 'OPEN', 'HYBRID');

ALTER TABLE "Restaurant"
ADD COLUMN "orderMode" "RestaurantOrderMode" NOT NULL DEFAULT 'TABLE';
