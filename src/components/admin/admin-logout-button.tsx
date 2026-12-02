"use client";

import { LoaderCircle, LogOut } from "lucide-react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

export function AdminLogoutButton() {
  const { pending } = useFormStatus();

  return (
    <Button
      className="h-10 w-full justify-start rounded-xl border border-red-100 bg-red-50 text-red-700 shadow-none transition-colors hover:bg-red-100 hover:text-red-800"
      disabled={pending}
      type="submit"
      variant="ghost"
    >
      {pending ? <LoaderCircle className="size-4 animate-spin" /> : <LogOut className="size-4" />}
      {pending ? "در حال خروج..." : "خروج از حساب"}
    </Button>
  );
}
