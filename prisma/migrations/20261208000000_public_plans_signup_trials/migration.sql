ALTER TABLE "SubscriptionPlan"
  ADD COLUMN "publiclyListed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "signupTrialDays" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "SubscriptionPlan_signupTrialDays_range" CHECK ("signupTrialDays" BETWEEN 0 AND 90);
