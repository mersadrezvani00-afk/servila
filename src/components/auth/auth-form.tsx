"use client";

import Link from "next/link";
import { Eye, EyeOff, LoaderCircle, LockKeyhole, Mail, Store, UserRound } from "lucide-react";
import { useActionState, useEffect, useState, type FormEvent } from "react";

import { authenticate, register, type AuthActionState } from "@/app/(auth)/actions";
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
  "peer h-14 rounded-[14px] border-black/10 bg-[#fafafa] px-11 pb-2 pt-6 text-sm shadow-none transition-all duration-200 placeholder:text-transparent hover:border-black/20 focus-visible:border-[#e75c00] focus-visible:bg-white focus-visible:ring-4 focus-visible:ring-[#e75c00]/10";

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

export function AuthForm({ mode }: { mode: "sign-in" | "register" }) {
  const action = mode === "sign-in" ? authenticate : register;
  const [state, formAction, pending] = useActionState(action, initialState);
  const [showPassword, setShowPassword] = useState(false);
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
        onChange={() => clearFieldError("email")}
        autoComplete="email"
        type="email"
      />

      <div>
        <div className="relative">
          <LockKeyhole className="pointer-events-none absolute right-4 top-5 z-10 size-4 text-[#a3a3a3]" />
          <Input
            aria-describedby={fieldErrors.password ? "password-error" : undefined}
            aria-invalid={Boolean(fieldErrors.password)}
            autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
            className={cn(
              fieldClassName,
              "pl-12",
              fieldErrors.password && "border-red-300 focus-visible:border-red-400 focus-visible:ring-red-100",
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
            className="pointer-events-none absolute right-11 top-2.5 text-[11px] font-medium text-[#737373] transition-all peer-placeholder-shown:top-[1.1rem] peer-placeholder-shown:text-sm peer-focus:top-2.5 peer-focus:text-[11px] peer-focus:text-[#e75c00]"
            htmlFor="password"
          >
            رمز عبور
          </Label>
          <button
            aria-label={showPassword ? "پنهان کردن رمز عبور" : "نمایش رمز عبور"}
            className="absolute left-3 top-3 grid size-8 place-items-center rounded-lg text-[#737373] transition-colors hover:bg-[#e75c00]/10 hover:text-[#e75c00]"
            onClick={() => setShowPassword((current) => !current)}
            type="button"
          >
            {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        {fieldErrors.password ? (
          <p className="mt-1.5 text-xs text-red-600" id="password-error">
            {fieldErrors.password}
          </p>
        ) : null}
        {mode === "register" && password ? (
          <div className="mt-2.5 flex items-center gap-3">
            <div className="flex flex-1 gap-1">
              {[1, 2, 3].map((level) => (
                <span
                  className={cn(
                    "h-1 flex-1 rounded-full bg-black/[0.07] transition-colors duration-300",
                    passwordStrength.score >= level && "bg-[#e75c00]",
                  )}
                  key={level}
                />
              ))}
            </div>
            <span className="text-[11px] text-[#737373]">قدرت رمز: {passwordStrength.label}</span>
          </div>
        ) : null}
      </div>

      {mode === "sign-in" ? (
        <div className="flex items-center justify-between gap-4 py-1 text-xs">
          <label className="flex cursor-pointer items-center gap-2 text-[#737373]">
            <input
              className="size-4 rounded border-black/15 accent-[#e75c00]"
              name="remember"
              type="checkbox"
            />
            مرا به خاطر بسپار
          </label>
          <button
            className="font-medium text-[#e75c00] transition-colors hover:text-[#c94f00]"
            onClick={() => toast.info("برای بازیابی رمز عبور با پشتیبانی میزینو تماس بگیرید.")}
            type="button"
          >
            رمز عبور را فراموش کرده‌اید؟
          </button>
        </div>
      ) : null}

      {state.error && !pending ? (
        <div
          className="auth-error-shake rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-700"
          key={state.errorCode ?? state.error}
          role="alert"
        >
          {state.error}
        </div>
      ) : null}

      <Button
        className="h-12 w-full rounded-[14px] bg-[#e75c00] text-white shadow-[0_10px_24px_rgba(231,92,0,0.18)] transition-all duration-200 hover:scale-[1.02] hover:bg-[#c94f00] hover:shadow-[0_12px_30px_rgba(231,92,0,0.24)]"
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

      <p className="pt-1 text-center text-sm text-[#737373]">
        {mode === "sign-in" ? "هنوز حساب ندارید؟ " : "قبلاً حساب ساخته‌اید؟ "}
        <Link
          className="font-semibold text-[#e75c00] transition-colors hover:text-[#c94f00]"
          href={mode === "sign-in" ? "/register" : "/sign-in"}
        >
          {mode === "sign-in" ? "شروع رایگان" : "وارد شوید"}
        </Link>
      </p>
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
        <Icon className="pointer-events-none absolute right-4 top-5 z-10 size-4 text-[#a3a3a3]" />
        <Input
          {...props}
          aria-describedby={error ? `${id}-error` : undefined}
          aria-invalid={Boolean(error)}
          className={cn(
            fieldClassName,
            error && "border-red-300 focus-visible:border-red-400 focus-visible:ring-red-100",
          )}
          id={id}
          placeholder=" "
        />
        <Label
          className="pointer-events-none absolute right-11 top-2.5 text-[11px] font-medium text-[#737373] transition-all peer-placeholder-shown:top-[1.1rem] peer-placeholder-shown:text-sm peer-focus:top-2.5 peer-focus:text-[11px] peer-focus:text-[#e75c00]"
          htmlFor={id}
        >
          {label}
        </Label>
      </div>
      {error ? (
        <p className="mt-1.5 text-xs text-red-600" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
