"use client";

import { CheckCircle2, Info, XCircle, X } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const icons = {
  success: CheckCircle2,
  error: XCircle,
  info: Info,
};

export function FlashBanner({
  type,
  message,
}: {
  type?: "success" | "error" | "info";
  message?: string;
}) {
  const [visible, setVisible] = useState(Boolean(type && message));

  useEffect(() => {
    setVisible(Boolean(type && message));
    if (!type || !message) return;
    const timer = window.setTimeout(() => setVisible(false), 4500);
    return () => window.clearTimeout(timer);
  }, [message, type]);

  if (!type || !message || !visible) return null;

  const Icon = icons[type];

  return (
    <div className="fixed bottom-4 right-4 z-50 w-[min(92vw,26rem)]">
      <div
        className={cn(
          "rounded-2xl border bg-background/95 p-4 shadow-2xl backdrop-blur",
          type === "success" && "border-primary/20",
          type === "error" && "border-destructive-border",
          type === "info" && "border-primary/20",
        )}
      >
        <div className="flex items-start gap-3">
          <span
            className={cn(
              "mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl",
              type === "success" && "bg-primary/10 text-primary",
              type === "error" && "bg-destructive-muted text-destructive",
              type === "info" && "bg-primary/10 text-primary",
            )}
          >
            <Icon className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <Badge
              className={cn(
                "mb-2",
                type === "success" && "bg-primary text-primary-foreground",
                type === "error" && "bg-destructive text-destructive-foreground",
                type === "info" && "bg-primary text-primary-foreground",
              )}
            >
              {type}
            </Badge>
            <p className="text-sm leading-6 text-foreground">{message}</p>
          </div>
          <Button
            aria-label="Dismiss notification"
            className="size-8 shrink-0"
            onClick={() => setVisible(false)}
            size="icon"
            type="button"
            variant="ghost"
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
