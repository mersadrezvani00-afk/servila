"use client";

import { KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "servila-webauthn-browser";

import { completeAdminSignIn } from "@/app/(auth)/actions";
import { completeAdminVerification, startAdminVerification } from "@/app/admin/verify/actions";
import { Button } from "@/components/ui/button";
import type { PasskeyOptions } from "@/lib/auth/admin-passkeys";

export function PasskeyPrompt({ destination = "/admin", initialOptions, onReset }: {
  destination?: string;
  initialOptions?: PasskeyOptions;
  onReset?: () => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [used, setUsed] = useState(false);

  async function verify() {
    if (!browserSupportsWebAuthn()) {
      setError("این مرورگر از Passkey پشتیبانی نمی‌کند. مرورگر دیگری را امتحان کنید.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const ceremony = initialOptions ?? await startAdminVerification();
      if (!ceremony) throw new Error("Missing passkey challenge");
      const response = ceremony.type === "register"
        ? await startRegistration({ optionsJSON: ceremony.options })
        : await startAuthentication({ optionsJSON: ceremony.options });
      setUsed(Boolean(initialOptions));
      const completed = initialOptions
        ? await completeAdminSignIn(response)
        : "signature" in response.response && await completeAdminVerification(response as Awaited<ReturnType<typeof startAuthentication>>);
      if (!completed) throw new Error("Passkey verification failed");
      router.replace(destination);
      router.refresh();
    } catch {
      setError("تأیید Passkey کامل نشد. دوباره تلاش کنید.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      <Button className="min-h-11 w-full" disabled={pending || used} onClick={verify} type="button">
        <KeyRound aria-hidden="true" className="size-4" />
        {pending ? "در حال تأیید…" : initialOptions?.type === "register" ? "ثبت Passkey و ورود" : "تأیید با Passkey"}
      </Button>
      {onReset ? <Button className="min-h-11 w-full" disabled={pending} onClick={onReset} type="button" variant="ghost">بازگشت به فرم ورود</Button> : null}
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
    </div>
  );
}
