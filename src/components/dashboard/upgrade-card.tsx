import Link from "next/link";
import { LockKeyhole } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  getPlanFeatureLabel,
  getPlanFeatureUpgradeDescription,
  type PlanFeature,
} from "@/lib/plan-features";

type UpgradeCardProps = {
  description?: string;
  feature: PlanFeature;
  href: string;
  title?: string;
};

export function UpgradeCard({
  description,
  feature,
  href,
  title,
}: UpgradeCardProps) {
  const featureLabel = getPlanFeatureLabel(feature);

  return (
    <Card className="border-dashed bg-muted/30 shadow-sm">
      <CardContent className="flex min-h-[320px] flex-col items-center justify-center gap-5 px-6 py-12 text-center">
        <div className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary">
          <LockKeyhole className="size-7" />
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium text-primary">{featureLabel}</p>
          <h2 className="text-xl font-semibold">
            {title ?? "این قابلیت در پلن فعلی شما فعال نیست"}
          </h2>
          <p className="mx-auto max-w-lg text-sm leading-7 text-muted-foreground">
            {description ?? getPlanFeatureUpgradeDescription(feature)}
          </p>
        </div>
        <Button asChild>
          <Link href={href}>ارتقای پلن</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
