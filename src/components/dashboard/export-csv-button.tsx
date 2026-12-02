"use client";
import { Download } from "lucide-react";
import { useStaffPermissions } from "./staff-permission-context";

import { Button } from "@/components/ui/button";

export function ExportCsvButton({
  href,
  label = "خروجی اکسل",
}: {
  href: string;
  label?: string;
}) {
  const permissions = useStaffPermissions();
  if (permissions?.exports === false) return null;
  return (
    <Button asChild variant="outline">
      <a href={href}>
        <Download className="size-4" />
        {label}
      </a>
    </Button>
  );
}
