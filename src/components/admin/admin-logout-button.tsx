"use client";

import { LoaderCircle, LogOut } from "lucide-react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

export function AdminLogoutButton() {
  const { pending } = useFormStatus();

  return (
    <Button
      className="h-10 w-full justify-start rounded-xl border border-destructive-border bg-destructive-muted text-destructive shadow-none transition-colors hover:bg-destructive-muted hover:text-destructive"
      disabled={pending}
      type="submit"
      variant="ghost"
    >
      {pending ? <LoaderCircle className="size-4 animate-spin" /> : <LogOut className="size-4" />}
      {pending ? "در حال خروج..." : "خروج از حساب"}
    </Button>
  );
}
