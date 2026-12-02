"use client";

import { X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { useEffect, useId, useRef } from "react";

import { Button } from "@/components/ui/button";
import { useOverlay } from "@/components/ui/interaction-provider";
import { cn } from "@/lib/utils";

type ConfirmSubmitButtonProps = Omit<ComponentProps<typeof Button>, "onClick" | "type"> & {
  confirmMessage: string;
  confirmTitle?: string;
  children: ReactNode;
};

export function ConfirmSubmitButton({
  children,
  confirmMessage,
  confirmTitle = "تأیید عملیات",
  className,
  ...props
}: ConfirmSubmitButtonProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const formRef = useRef<HTMLFormElement | null>(null);
  const { close, isOpen, open } = useOverlay(id);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [close, isOpen]);

  return (
    <>
      <Button
        {...props}
        className={cn(className)}
        onClick={(event) => {
          event.preventDefault();
          formRef.current = event.currentTarget.form;
          open();
        }}
        type="button"
      >
        {children}
      </Button>

      {isOpen ? (
        <div
          aria-labelledby={titleId}
          aria-modal="true"
          className="fixed inset-0 z-[90] grid place-items-center bg-black/40 px-4 py-6 backdrop-blur-[3px]"
          role="dialog"
        >
          <button aria-label="انصراف" className="absolute inset-0 cursor-default" onClick={close} type="button" />
          <div className="admin-modal-enter relative w-full max-w-[520px] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
            <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
              <div>
                <h2 className="text-lg font-semibold text-foreground" id={titleId}>{confirmTitle}</h2>
                <p className="mt-2 text-sm leading-7 text-muted-foreground">{confirmMessage}</p>
              </div>
              <Button aria-label="بستن" onClick={close} size="icon" type="button" variant="ghost">
                <X className="size-4" />
              </Button>
            </header>
            <footer className="flex flex-wrap justify-end gap-3 bg-muted/40 px-6 py-4">
              <Button onClick={close} type="button" variant="outline">انصراف</Button>
              <Button
                type="button"
                variant={(props.variant as ComponentProps<typeof Button>["variant"]) ?? "destructive"}
                onClick={() => {
                  const form = formRef.current;
                  close();
                  formRef.current = null;
                  form?.requestSubmit();
                }}
              >
                {children}
              </Button>
            </footer>
          </div>
        </div>
      ) : null}
    </>
  );
}
