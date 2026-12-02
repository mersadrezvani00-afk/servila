CREATE INDEX "RestaurantUser_role_isActive_idx" ON "RestaurantUser"("role", "isActive");

CREATE INDEX "orders_createdAt_idx" ON "orders"("createdAt");

CREATE INDEX "Subscription_status_currentPeriodEnd_idx" ON "Subscription"("status", "currentPeriodEnd");

CREATE INDEX "Payment_status_createdAt_idx" ON "Payment"("status", "createdAt");

CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
