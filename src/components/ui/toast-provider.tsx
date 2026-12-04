"use client";

import {
  CheckCircle2,
  CircleAlert,
  Info,
  X,
} from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ToastType = "success" | "error" | "info";

type ToastInput = {
  message: string;
  type: ToastType;
};

type ToastItem = ToastInput & {
  id: number;
};

type ToastContextValue = {
  toast: (input: ToastInput) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

const toastIcons = {
  success: CheckCircle2,
  error: CircleAlert,
  info: Info,
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (input: ToastInput) => {
      const id = Date.now() + Math.random();
      setToasts((current) => [...current.slice(-3), { ...input, id }]);
      window.setTimeout(() => dismiss(id), 5000);
    },
    [dismiss],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      toast,
      success: (message) => toast({ message, type: "success" }),
      error: (message) => toast({ message, type: "error" }),
      info: (message) => toast({ message, type: "info" }),
    }),
    [toast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-4 right-4 z-[100] grid w-[min(92vw,24rem)] gap-2"
      >
        {toasts.map((item) => {
          const Icon = toastIcons[item.type];
          return (
            <div
              className={cn(
                "pointer-events-auto flex items-start gap-3 rounded-xl border bg-background/95 p-4 text-sm shadow-xl backdrop-blur",
                item.type === "success" && "border-success-border",
                item.type === "error" && "border-destructive-border",
                item.type === "info" && "border-primary/20",
              )}
              key={item.id}
              role={item.type === "error" ? "alert" : "status"}
            >
              <Icon
                className={cn(
                  "mt-0.5 size-5 shrink-0",
                  item.type === "success" && "text-success",
                  item.type === "error" && "text-destructive",
                  item.type === "info" && "text-primary",
                )}
              />
              <p className="min-w-0 flex-1 leading-6">{item.message}</p>
              <Button
                aria-label="بستن پیام"
                className="size-7 shrink-0"
                onClick={() => dismiss(item.id)}
                size="icon"
                type="button"
                variant="ghost"
              >
                <X className="size-4" />
              </Button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within ToastProvider.");
  }
  return context;
}
