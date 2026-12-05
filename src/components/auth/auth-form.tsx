"use client";

import Link from "next/link";
import { Eye, EyeOff, LoaderCircle, LockKeyhole, Mail, Store, UserRound } from "lucide-react";
import { useActionState, useEffect, useState, type FormEvent } from "react";

import { authenticate, cancelPendingRegistration, register, verifyRegistration, type AuthActionState } from "@/app/(auth)/actions";
import { PasskeyPrompt } from "@/components/auth/passkey-prompt";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast-provider";
import { cn } from "@/lib/utils";

const initialState: AuthActionState = {
  success: false,
  message: "",
};

type FieldName = "name" | "restaurantName" | "email" | "password";
type FieldErrors = Partial<Record<FieldName, string>>;

const fieldClassName =
  "peer h-14 rounded-[14px] border-input bg-background px-11 pb-2 pt-6 text-sm shadow-none transition-all duration-200 placeholder:text-transparent hover:border-muted-foreground focus-visible:border-primary focus-visible:bg-card focus-visible:ring-4 focus-visible:ring-primary/10";

function getPasswordStrength(password: string) {
  if (!password) return { score: 0, label: "" };

  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[a-zA-Z]/.test(password) && /\d/.test(password)) score += 1;
  if (password.length >= 12 || /[^a-zA-Z0-9]/.test(password)) score += 1;

  return {
    score,
    label: score === 1 ? "ضعیف" : score === 2 ? "متوسط" : "مناسب",
  };
}

export function AuthForm({ mode, initialVerification = false }: { mode: "sign-in" | "register"; initialVerification?: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const reset = () => setAttempt((current) => current + 1);
  if (mode === "register" && initialVerification && attempt === 0) return <EmailVerificationForm reset={reset} />;
  return <AuthFormSession key={attempt} mode={mode} reset={reset} />;
}

function AuthFormSession({ mode, reset }: { mode: "sign-in" | "register"; reset: () => void }) {
  const action = mode === "sign-in" ? authenticate : register;
  const [state, formAction, pending] = useActionState(action, initialState);
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const toast = useToast();
  const passwordStrength = getPasswordStrength(password);

  useEffect(() => {
    if (!state.message) return;
    if (state.success) toast.success(state.message);
    else toast.error(state.message);
  }, [state, toast]);

  function clearFieldError(field: FieldName) {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const formData = new FormData(event.currentTarget);
    const errors: FieldErrors = {};
    const email = String(formData.get("email") ?? "").trim();
    const submittedPassword = String(formData.get("password") ?? "");

    if (mode === "register") {
      if (String(formData.get("name") ?? "").trim().length < 2) {
        errors.name = "نام باید حداقل ۲ کاراکتر باشد.";
      }
      if (String(formData.get("restaurantName") ?? "").trim().length < 2) {
        errors.restaurantName = "نام رستوران باید حداقل ۲ کاراکتر باشد.";
      }
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = "یک ایمیل معتبر وارد کنید.";
    }
    if (submittedPassword.length < 8) {
      errors.password = "رمز عبور باید حداقل ۸ کاراکتر باشد.";
    }

    if (Object.keys(errors).length > 0) {
      event.preventDefault();
      setFieldErrors(errors);
      toast.error("لطفاً موارد مشخص‌شده را اصلاح کنید.");
    }
  }

  if (state.passkey) return <PasskeyPrompt initialOptions={state.passkey} onReset={reset} />;
  if (state.pendingRegistration) return <EmailVerificationForm reset={reset} />;

  return (
    <form action={formAction} className="space-y-4" noValidate onSubmit={handleSubmit}>
      {mode === "register" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <FloatingField
            error={fieldErrors.name}
            icon={UserRound}
            id="name"
            label="نام شما"
            name="name"
            onChange={() => clearFieldError("name")}
            autoComplete="name"
          />
          <FloatingField
            error={fieldErrors.restaurantName}
            icon={Store}
            id="restaurantName"
            label="نام رستوران"
            name="restaurantName"
            onChange={() => clearFieldError("restaurantName")}
            autoComplete="organization"
          />
        </div>
      ) : null}

      <FloatingField
        error={fieldErrors.email}
        icon={Mail}
        id="email"
        label="ایمیل"
        name="email"
        onChange={(event) => { setEmail(event.target.value); clearFieldError("email"); }}
        value={email}
        autoComplete="email"
        type="email"
      />

      <div>
        <div className="relative">
          <LockKeyhole className="pointer-events-none absolute right-4 top-5 z-10 size-4 text-muted-foreground" />
          <Input
            aria-describedby={fieldErrors.password ? "password-error" : undefined}
            aria-invalid={Boolean(fieldErrors.password)}
            autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
            className={cn(
              fieldClassName,
              "pl-12",
              fieldErrors.password && "border-destructive-border focus-visible:border-destructive focus-visible:ring-destructive/25",
            )}
            id="password"
            name="password"
            onChange={(event) => {
              setPassword(event.target.value);
              clearFieldError("password");
            }}
            placeholder=" "
            type={showPassword ? "text" : "password"}
            value={password}
          />
          <Label
            className="pointer-events-none absolute right-11 top-2.5 text-[11px] font-medium text-muted-foreground transition-all peer-placeholder-shown:top-[1.1rem] peer-placeholder-shown:text-sm peer-focus:top-2.5 peer-focus:text-[11px] peer-focus:text-primary"
            htmlFor="password"
          >
            رمز عبور
          </Label>
          <button
            aria-label={showPassword ? "پنهان کردن رمز عبور" : "نمایش رمز عبور"}
            className="absolute left-3 top-3 grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
            onClick={() => setShowPassword((current) => !current)}
            type="button"
          >
            {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        {fieldErrors.password ? (
          <p className="mt-1.5 text-xs text-destructive" id="password-error">
            {fieldErrors.password}
          </p>
        ) : null}
        {mode === "register" && password ? (
          <div className="mt-2.5 flex items-center gap-3">
            <div className="flex flex-1 gap-1">
              {[1, 2, 3].map((level) => (
                <span
                  className={cn(
                    "h-1 flex-1 rounded-full bg-secondary transition-colors duration-300",
                    passwordStrength.score >= level && "bg-primary",
                  )}
                  key={level}
                />
              ))}
            </div>
            <span className="text-[11px] text-muted-foreground">قدرت رمز: {passwordStrength.label}</span>
          </div>
        ) : null}
      </div>

      {state.showEnrollment ? (
        <div className="space-y-2">
          <Label htmlFor="enrollment-code">کد یک‌بارمصرف راه‌اندازی Passkey</Label>
          <Input autoComplete="off" dir="ltr" id="enrollment-code" maxLength={43} name="enrollmentCode" type="password" />
        </div>
      ) : null}

      {mode === "sign-in" ? (
        <div className="flex items-center justify-between gap-4 py-1 text-xs">
          <label className="flex cursor-pointer items-center gap-2 text-muted-foreground">
            <input
              className="size-4 rounded border-input accent-primary"
              name="remember"
              type="checkbox"
            />
            مرا به خاطر بسپار
          </label>
          <button
            className="font-medium text-primary transition-colors hover:text-primary-hover"
            onClick={() => toast.info("برای بازیابی رمز عبور با پشتیبانی سرویلا تماس بگیرید.")}
            type="button"
          >
            رمز عبور را فراموش کرده‌اید؟
          </button>
        </div>
      ) : null}

      {state.error && !pending ? (
        <div
          className="auth-error-shake rounded-xl border border-destructive-border bg-destructive-muted px-4 py-3 text-sm leading-6 text-destructive"
          key={state.errorCode ?? state.error}
          role="alert"
        >
          {state.error}
        </div>
      ) : null}

      <Button
        className="h-12 w-full rounded-[14px] bg-primary text-primary-foreground shadow-lg shadow-primary/15 transition-all duration-200 hover:scale-[1.02] hover:bg-primary-hover hover:shadow-primary/25"
        disabled={pending}
        type="submit"
      >
        {pending ? (
          <>
            <LoaderCircle className="size-4 animate-spin" />
            در حال پردازش...
          </>
        ) : mode === "sign-in" ? (
          "ورود به پنل"
        ) : (
          "ساخت حساب رستوران"
        )}
      </Button>

      <p className="pt-1 text-center text-sm text-muted-foreground">
        {mode === "sign-in" ? "هنوز حساب ندارید؟ " : "قبلاً حساب ساخته‌اید؟ "}
        <Link
          className="font-semibold text-primary transition-colors hover:text-primary-hover"
          href={mode === "sign-in" ? "/register" : "/sign-in"}
        >
          {mode === "sign-in" ? "شروع رایگان" : "وارد شوید"}
        </Link>
      </p>
    </form>
  );
}

function EmailVerificationForm({ reset }: { reset: () => void }) {
  const [state, action, pending] = useActionState(verifyRegistration, initialState);
  const [resetting, setResetting] = useState(false);
  async function restart() {
    setResetting(true);
    try { await cancelPendingRegistration(); } finally { reset(); }
  }
  if (state.success) return (
    <div className="space-y-3">
      <p role="status">{state.message}</p>
      <Button asChild className="min-h-11 w-full"><Link href="/sign-in">ورود به پنل</Link></Button>
    </div>
  );

  return (
    <form action={action} className="space-y-3">
      <Label htmlFor="email-verification-code">کد ۸ رقمی ایمیل</Label>
      <Input autoComplete="one-time-code" dir="ltr" id="email-verification-code" inputMode="numeric" maxLength={8} minLength={8} name="code" required />
      {state.error ? <p className="text-sm text-destructive" role="alert">{state.error}</p> : null}
      <Button className="min-h-11 w-full" disabled={pending} type="submit">{pending ? "در حال تأیید…" : "تأیید ایمیل و ساخت حساب"}</Button>
      <Button className="min-h-11 w-full" disabled={pending || resetting} onClick={restart} type="button" variant="ghost">شروع دوبارهٔ ثبت‌نام</Button>
    </form>
  );
}

function FloatingField({
  error,
  icon: Icon,
  id,
  label,
  ...props
}: {
  error?: string;
  icon: typeof UserRound;
  id: FieldName;
  label: string;
} & Omit<React.ComponentProps<typeof Input>, "id">) {
  return (
    <div>
      <div className="relative">
        <Icon className="pointer-events-none absolute right-4 top-5 z-10 size-4 text-muted-foreground" />
        <Input
          {...props}
          aria-describedby={error ? `${id}-error` : undefined}
          aria-invalid={Boolean(error)}
          className={cn(
            fieldClassName,
            error && "border-destructive-border focus-visible:border-destructive focus-visible:ring-destructive/25",
          )}
          id={id}
          placeholder=" "
        />
        <Label
          className="pointer-events-none absolute right-11 top-2.5 text-[11px] font-medium text-muted-foreground transition-all peer-placeholder-shown:top-[1.1rem] peer-placeholder-shown:text-sm peer-focus:top-2.5 peer-focus:text-[11px] peer-focus:text-primary"
          htmlFor={id}
        >
          {label}
        </Label>
      </div>
      {error ? (
        <p className="mt-1.5 text-xs text-destructive" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
