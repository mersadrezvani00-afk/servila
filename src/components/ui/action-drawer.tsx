"use client";

import { X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { useEffect, useId } from "react";

import { Button } from "@/components/ui/button";
import { useOverlay } from "@/components/ui/interaction-provider";
import { cn } from "@/lib/utils";

type ActionDrawerProps = {
  children: ReactNode;
  description?: string;
  footer?: ReactNode;
  status?: ReactNode;
  title: string;
  trigger: ReactNode;
  triggerClassName?: string;
  triggerSize?: ComponentProps<typeof Button>["size"];
  triggerVariant?: ComponentProps<typeof Button>["variant"];
  width?: "md" | "lg";
};

export function ActionDrawer({
  children,
  description,
  footer,
  status,
  title,
  trigger,
  triggerClassName,
  triggerSize = "default",
  triggerVariant = "outline",
  width = "lg",
}: ActionDrawerProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const { close, isMounted, isOpen, open } = useOverlay(id);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const closeAfterSuccess = () => close();
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("action-form-success", closeAfterSuccess);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("action-form-success", closeAfterSuccess);
    };
  }, [close, isOpen]);

  return (
    <>
      <Button
        className={triggerClassName}
        onClick={open}
        size={triggerSize}
        type="button"
        variant={triggerVariant}
      >
        {trigger}
      </Button>

      {isMounted ? (
        <div
          aria-labelledby={titleId}
          aria-modal="true"
          className={cn(
            "fixed inset-0 z-[80] bg-foreground/35 backdrop-blur-sm",
            !isOpen && "invisible pointer-events-none opacity-0",
          )}
          role="dialog"
        >
          <aside
            className={cn(
              "admin-drawer-enter absolute inset-y-0 right-0 flex w-full flex-col border-l bg-card text-card-foreground shadow-2xl",
              width === "md" ? "max-w-[420px]" : "max-w-[520px]",
            )}
          >
            <header className="flex shrink-0 items-start justify-between gap-4 border-b px-6 py-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold" id={titleId}>{title}</h2>
                  {status}
                </div>
                {description ? <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{description}</p> : null}
              </div>
              <Button aria-label="بستن" onClick={close} size="icon" type="button" variant="ghost">
                <X className="size-4" />
              </Button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">{children}</div>
            <footer className="shrink-0 border-t bg-card px-6 py-4">
              {footer ?? (
                <div className="flex justify-end">
                  <Button onClick={close} type="button" variant="outline">بستن</Button>
                </div>
              )}
            </footer>
          </aside>
        </div>
      ) : null}
    </>
  );
}
