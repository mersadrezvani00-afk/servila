"use client";

import Link from "next/link";
import { MoreHorizontal } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function ActionMenu({
  children,
  label = "باز کردن عملیات",
  className,
}: {
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  useEffect(() => {
    if (!open) return;

    function positionMenu() {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = 224;
      const estimatedHeight = 320;
      const left = Math.min(Math.max(rect.right - width, 8), window.innerWidth - width - 8);
      const below = rect.bottom + 8;
      const top =
        below + estimatedHeight > window.innerHeight
          ? Math.max(8, rect.top - estimatedHeight - 8)
          : below;
      setMenuStyle({ left, top, width });
    }

    positionMenu();
    window.addEventListener("resize", positionMenu);
    window.addEventListener("scroll", positionMenu, true);
    return () => {
      window.removeEventListener("resize", positionMenu);
      window.removeEventListener("scroll", positionMenu, true);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn("relative inline-flex", className)}>
      <Button
        aria-expanded={open}
        aria-label={label}
        className="size-9"
        onClick={() => setOpen((value) => !value)}
        ref={triggerRef}
        size="icon"
        type="button"
        variant="outline"
      >
        <MoreHorizontal className="size-4" />
      </Button>
      {open ? (
        <div
          className="fixed z-[65] rounded-xl border border-border bg-card p-2 shadow-xl"
          style={menuStyle}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function ActionMenuSection({
  children,
}: {
  children: ReactNode;
}) {
  return <div className="grid gap-1">{children}</div>;
}

export function ActionMenuLink({
  href,
  children,
  danger,
  target,
}: {
  href: string;
  children: ReactNode;
  danger?: boolean;
  target?: string;
}) {
  return (
    <Link
      className={cn(
        "rounded-xl px-3 py-2 text-sm transition-colors hover:bg-muted",
        danger && "text-destructive hover:bg-destructive-muted",
      )}
      href={href}
      target={target}
    >
      {children}
    </Link>
  );
}

export function ActionMenuSubmit({ action, children }: { action: () => Promise<void>; children: ReactNode }) {
  return <form action={action}><ActionMenuSubmitButton>{children}</ActionMenuSubmitButton></form>;
}

function ActionMenuSubmitButton({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <Button className="min-h-11 w-full justify-start gap-0 rounded-xl px-3 font-normal hover:bg-muted" disabled={pending} type="submit" variant="ghost">
      {children}
    </Button>
  );
}
