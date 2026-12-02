CREATE TYPE "RestaurantOrderingMode" AS ENUM ('VIEW_ONLY', 'ORDER_ACTIVE');

CREATE TYPE "RestaurantPaymentMode" AS ENUM ('ONLINE_ONLY', 'CASH_ONLY', 'BOTH');

ALTER TABLE "Restaurant"
ADD COLUMN "orderingMode" "RestaurantOrderingMode" NOT NULL DEFAULT 'ORDER_ACTIVE',
ADD COLUMN "paymentMode" "RestaurantPaymentMode" NOT NULL DEFAULT 'BOTH';
