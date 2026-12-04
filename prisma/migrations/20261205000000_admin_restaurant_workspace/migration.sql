CREATE TABLE "AdminRestaurantWorkspace" (
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminRestaurantWorkspace_pkey" PRIMARY KEY ("tokenHash"),
    CONSTRAINT "AdminRestaurantWorkspace_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AdminRestaurantWorkspace_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "AdminRestaurantWorkspace_userId_expiresAt_idx" ON "AdminRestaurantWorkspace"("userId", "expiresAt");
CREATE INDEX "AdminRestaurantWorkspace_restaurantId_idx" ON "AdminRestaurantWorkspace"("restaurantId");
