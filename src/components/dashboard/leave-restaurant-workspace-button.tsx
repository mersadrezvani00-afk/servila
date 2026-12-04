"use client";

import { ArrowRight } from "lucide-react";
import { useFormStatus } from "react-dom";

import { leaveRestaurantWorkspace } from "@/app/admin/restaurants/workspace-actions";
import { Button } from "@/components/ui/button";

export function LeaveRestaurantWorkspaceButton({ className }: { className?: string }) {
  return <form action={leaveRestaurantWorkspace} className={className}><SubmitButton /></form>;
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button className="min-h-11 w-full justify-start" disabled={pending} type="submit" variant="outline">
      <ArrowRight aria-hidden="true" className="size-4" />
      بازگشت به پنل ادمین
    </Button>
  );
}
