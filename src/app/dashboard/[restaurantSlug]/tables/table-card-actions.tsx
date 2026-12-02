"use client";

import { Copy } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast-provider";

export function CopyTableLinkButton({ url }: { url: string }) {
  const toast = useToast();

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("لینک میز کپی شد.");
    } catch {
      toast.error("کپی لینک انجام نشد.");
    }
  }

  return (
    <Button
      onClick={copy}
      size="sm"
      type="button"
      variant="outline"
    >
      <Copy className="size-4" />
      کپی لینک
    </Button>
  );
}
