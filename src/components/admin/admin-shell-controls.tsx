"use client";

import Link from "next/link";
import { Building2, CreditCard, FileText, Layers3, Search, UserRound, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useOverlay } from "@/components/ui/interaction-provider";
import { cn } from "@/lib/utils";

type SearchItem = {
  href: string;
  id: string;
  kind: "restaurant" | "user";
  label: string;
  meta: string;
};

type CommandResult = {
  href: string;
  id: string;
  icon: typeof Search;
  label: string;
  meta: string;
};

const actions: CommandResult[] = [
  {
    href: "/admin/restaurants",
    id: "create-restaurant",
    icon: Building2,
    label: "ایجاد رستوران",
    meta: "مدیریت رستوران‌ها",
  },
  {
    href: "/admin/subscription-plans",
    id: "create-plan",
    icon: Layers3,
    label: "ایجاد پلن اشتراک",
    meta: "پلن‌ها و اشتراک‌ها",
  },
  {
    href: "/admin/payments",
    id: "payments",
    icon: CreditCard,
    label: "بررسی پرداخت‌ها",
    meta: "تراکنش‌ها و بازپرداخت",
  },
  {
    href: "/admin/settings",
    id: "logs",
    icon: FileText,
    label: "مشاهده لاگ‌های سیستم",
    meta: "تنظیمات و فعالیت‌ها",
  },
];

export function AdminShellControls({ searchItems }: { searchItems: SearchItem[] }) {
  const overlayId = useId();
  const { close, isOpen, open } = useOverlay(overlayId);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (isOpen) close();
        else open();
      }
      if (event.key === "Escape") close();
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [close, isOpen, open]);

  useEffect(() => {
    if (isOpen) window.setTimeout(() => inputRef.current?.focus(), 40);
    else setQuery("");
    setActiveIndex(0);
  }, [isOpen]);

  const groups = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const matches = (label: string, meta: string) =>
      !normalized || `${label} ${meta}`.toLowerCase().includes(normalized);

    return [
      {
        id: "restaurants",
        label: "Restaurants",
        items: searchItems
          .filter((item) => item.kind === "restaurant" && matches(item.label, item.meta))
          .slice(0, 5)
          .map((item) => ({ ...item, icon: Building2 })),
      },
      {
        id: "users",
        label: "Users",
        items: searchItems
          .filter((item) => item.kind === "user" && matches(item.label, item.meta))
          .slice(0, 5)
          .map((item) => ({ ...item, icon: UserRound })),
      },
      {
        id: "actions",
        label: "Actions",
        items: actions.filter((item) => matches(item.label, item.meta)),
      },
    ];
  }, [query, searchItems]);

  const flatResults = groups.flatMap((group) => group.items);

  function navigate(result: CommandResult) {
    close();
    router.push(result.href);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % Math.max(flatResults.length, 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => (current - 1 + Math.max(flatResults.length, 1)) % Math.max(flatResults.length, 1));
    } else if (event.key === "Enter" && flatResults[activeIndex]) {
      event.preventDefault();
      navigate(flatResults[activeIndex]);
    }
  }

  let resultIndex = -1;

  return (
    <>
      <button
        className="hidden h-9 w-56 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs text-muted-foreground shadow-sm transition-colors hover:border-primary/25 lg:flex"
        onClick={open}
        type="button"
      >
        <Search className="size-3.5" />
        <span className="flex-1 text-right">جست‌وجو...</span>
        <kbd className="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[9px]" dir="ltr">
          Ctrl K
        </kbd>
      </button>

      <Button
        aria-label="باز کردن جست‌وجو"
        className="lg:hidden"
        onClick={open}
        size="icon"
        type="button"
        variant="outline"
      >
        <Search className="size-4" />
      </Button>

      {isOpen ? (
        <div
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-start justify-center bg-black/25 px-4 pt-[14vh] backdrop-blur-[2px]"
          role="dialog"
        >
          <button
            aria-label="بستن جست‌وجو"
            className="absolute inset-0 cursor-default"
            onClick={close}
            type="button"
          />
          <div className="admin-modal-enter relative w-full max-w-lg overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
            <div className="flex items-center gap-3 border-b border-border px-4">
              <Search className="size-4 text-primary" />
              <input
                aria-label="جست‌وجوی سراسری"
                className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder="رستوران، کاربر یا اقدام..."
                ref={inputRef}
                value={query}
              />
              <button
                aria-label="بستن"
                className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
                onClick={close}
                type="button"
              >
                <X className="size-3.5" />
              </button>
            </div>

            <div className="max-h-[25rem] overflow-y-auto p-2">
              {groups.map((group) => {
                if (!group.items.length) return null;
                return (
                  <section key={group.id}>
                    <p className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
                      {group.label}
                    </p>
                    {group.items.map((item) => {
                      resultIndex += 1;
                      const index = resultIndex;
                      const Icon = item.icon;
                      return (
                        <Link
                          className={cn(
                            "flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors",
                            activeIndex === index ? "bg-primary/10" : "hover:bg-muted/40",
                          )}
                          href={item.href}
                          key={`${group.id}-${item.id}`}
                          onClick={close}
                          onMouseEnter={() => setActiveIndex(index)}
                        >
                          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-primary">
                            <Icon className="size-3.5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-foreground">{item.label}</span>
                            <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{item.meta}</span>
                          </span>
                        </Link>
                      );
                    })}
                  </section>
                );
              })}
              {flatResults.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-muted-foreground">نتیجه‌ای پیدا نشد.</p>
              ) : null}
            </div>
            <div className="flex items-center gap-4 border-t border-border px-4 py-2 text-[10px] text-muted-foreground/70">
              <span>↑↓ حرکت</span>
              <span>Enter انتخاب</span>
              <span>Esc بستن</span>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
