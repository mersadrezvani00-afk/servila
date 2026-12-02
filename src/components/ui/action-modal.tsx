"use client";

import { X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { useEffect, useId } from "react";

import { Button } from "@/components/ui/button";
import { useOverlay } from "@/components/ui/interaction-provider";
import { cn } from "@/lib/utils";

type ActionModalProps = {
  children: ReactNode;
  description?: string;
  footer?: ReactNode;
  size?: "md" | "lg" | "xl";
  status?: ReactNode;
  title: string;
  trigger: ReactNode;
  triggerClassName?: string;
  triggerSize?: ComponentProps<typeof Button>["size"];
  triggerVariant?: ComponentProps<typeof Button>["variant"];
};

const sizeClassName = {
  md: "max-w-[600px]",
  lg: "max-w-[720px]",
  xl: "max-w-[800px]",
};

export function ActionModal({
  children,
  description,
  footer,
  size = "lg",
  status,
  title,
  trigger,
  triggerClassName,
  triggerSize = "default",
  triggerVariant = "outline",
}: ActionModalProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const { close, isOpen, open } = useOverlay(id);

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

      {isOpen ? (
        <div
          aria-labelledby={titleId}
          aria-modal="true"
          className="fixed inset-0 z-[80] grid place-items-center bg-foreground/40 px-4 py-6 backdrop-blur-sm"
          role="dialog"
        >
          <button aria-label="بستن" className="absolute inset-0 cursor-default" onClick={close} type="button" />
          <div
            className={cn(
              "admin-modal-enter relative flex max-h-[88vh] w-full flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-2xl",
              sizeClassName[size],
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
            <footer className="shrink-0 border-t bg-muted/30 px-6 py-4">
              {footer ?? (
                <div className="flex justify-end">
                  <Button onClick={close} type="button" variant="outline">بستن</Button>
                </div>
              )}
            </footer>
          </div>
        </div>
      ) : null}
    </>
  );
}
