"use client";

import { Eye, EyeOff, KeyRound, LoaderCircle, LockKeyhole } from "lucide-react";
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";

import { changeCurrentUserPassword } from "@/app/profile-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast-provider";
import type { ProfileActionState } from "@/lib/profile";
import { cn } from "@/lib/utils";

const initialState: ProfileActionState = {
  success: false,
  message: "",
};

type PasswordField = "currentPassword" | "newPassword" | "confirmPassword";
type FieldErrors = Partial<Record<PasswordField, string>>;

export function PasswordChangeForm() {
  const [state, formAction, pending] = useActionState(changeCurrentUserPassword, initialState);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [visible, setVisible] = useState<Record<PasswordField, boolean>>({
    currentPassword: false,
    newPassword: false,
    confirmPassword: false,
  });
  const formRef = useRef<HTMLFormElement>(null);
  const toast = useToast();

  useEffect(() => {
    if (!state.message) return;
    if (state.success) {
      toast.success(state.message);
      formRef.current?.reset();
      setErrors({});
    } else {
      toast.error(state.message);
    }
  }, [state, toast]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const data = new FormData(event.currentTarget);
    const currentPassword = String(data.get("currentPassword") ?? "");
    const newPassword = String(data.get("newPassword") ?? "");
    const confirmPassword = String(data.get("confirmPassword") ?? "");
    const nextErrors: FieldErrors = {};

    if (!currentPassword) nextErrors.currentPassword = "رمز عبور فعلی را وارد کنید.";
    if (newPassword.length < 8) nextErrors.newPassword = "رمز جدید باید حداقل ۸ کاراکتر باشد.";
    if (newPassword.length > 72) nextErrors.newPassword = "رمز جدید نمی‌تواند بیشتر از ۷۲ کاراکتر باشد.";
    if (newPassword === currentPassword && newPassword) nextErrors.newPassword = "رمز جدید باید با رمز فعلی متفاوت باشد.";
    if (confirmPassword !== newPassword) nextErrors.confirmPassword = "تکرار رمز جدید مطابقت ندارد.";

    if (Object.keys(nextErrors).length) {
      event.preventDefault();
      setErrors(nextErrors);
      toast.error("لطفاً خطاهای فرم را اصلاح کنید.");
    }
  }

  return (
    <form action={formAction} className="grid gap-5" noValidate onSubmit={handleSubmit} ref={formRef}>
      <PasswordInput
        error={errors.currentPassword}
        label="رمز عبور فعلی"
        name="currentPassword"
        onChange={() => clearError("currentPassword", setErrors)}
        onToggle={() => setVisible((current) => ({ ...current, currentPassword: !current.currentPassword }))}
        visible={visible.currentPassword}
      />
      <PasswordInput
        error={errors.newPassword}
        label="رمز عبور جدید"
        name="newPassword"
        onChange={() => clearError("newPassword", setErrors)}
        onToggle={() => setVisible((current) => ({ ...current, newPassword: !current.newPassword }))}
        visible={visible.newPassword}
      />
      <PasswordInput
        error={errors.confirmPassword}
        label="تکرار رمز عبور جدید"
        name="confirmPassword"
        onChange={() => clearError("confirmPassword", setErrors)}
        onToggle={() => setVisible((current) => ({ ...current, confirmPassword: !current.confirmPassword }))}
        visible={visible.confirmPassword}
      />

      {state.message && !state.success && !pending ? (
        <p className="rounded-xl border border-destructive-border bg-destructive-muted px-4 py-3 text-sm text-destructive" role="alert">
          {state.message}
        </p>
      ) : null}

      <Button
        className="h-11 bg-primary text-primary-foreground hover:opacity-90"
        disabled={pending}
        type="submit"
      >
        {pending ? (
          <>
            <LoaderCircle className="size-4 animate-spin" />
            در حال تغییر رمز...
          </>
        ) : (
          <>
            <KeyRound className="size-4" />
            تغییر رمز عبور
          </>
        )}
      </Button>
    </form>
  );
}

function PasswordInput({
  error,
  label,
  name,
  onChange,
  onToggle,
  visible,
}: {
  error?: string;
  label: string;
  name: PasswordField;
  onChange: () => void;
  onToggle: () => void;
  visible: boolean;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <div className="relative">
        <LockKeyhole className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/70" />
        <Input
          aria-describedby={error ? `${name}-error` : undefined}
          aria-invalid={Boolean(error)}
          autoComplete={name === "currentPassword" ? "current-password" : "new-password"}
          className={cn(
            "h-11 px-10 shadow-none",
            error && "border-destructive-border focus-visible:border-destructive focus-visible:ring-destructive/25",
          )}
          id={name}
          maxLength={72}
          name={name}
          onChange={onChange}
          type={visible ? "text" : "password"}
        />
        <button
          aria-label={visible ? "پنهان کردن رمز" : "نمایش رمز"}
          className="absolute left-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-primary/10 hover:text-primary"
          onClick={onToggle}
          type="button"
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {error ? <p className="text-xs text-destructive" id={`${name}-error`}>{error}</p> : null}
    </div>
  );
}

function clearError(
  field: PasswordField,
  setErrors: React.Dispatch<React.SetStateAction<FieldErrors>>,
) {
  setErrors((current) => {
    if (!current[field]) return current;
    const next = { ...current };
    delete next[field];
    return next;
  });
}
