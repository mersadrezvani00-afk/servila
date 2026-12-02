"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef } from "react";

import type { ActionResult } from "@/lib/action-result";
import { useToast } from "@/components/ui/toast-provider";

type FormAction = (formData: FormData) => Promise<ActionResult | void>;

type ActionState = ActionResult & {
  submissionId: number;
};

const initialState: ActionState = {
  success: true,
  message: "",
  submissionId: 0,
};

export function ActionForm({
  action,
  children,
  className,
  onSuccess,
}: {
  action: FormAction;
  children: React.ReactNode;
  className?: string;
  onSuccess?: "refresh" | "none";
}) {
  const router = useRouter();
  const toast = useToast();
  const handledSubmission = useRef(0);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    async (previousState, formData) => {
      try {
        const result = await action(formData);
        return {
          ...(result ?? {
            success: true,
            message: "عملیات با موفقیت انجام شد.",
          }),
          submissionId: previousState.submissionId + 1,
        };
      } catch (error) {
        console.error("[client-action-form]", error);
        return {
          success: false,
          message: "Unexpected error occurred",
          errorCode: "UNEXPECTED_ERROR",
          submissionId: previousState.submissionId + 1,
        };
      }
    },
    initialState,
  );

  useEffect(() => {
    if (
      state.submissionId === 0 ||
      handledSubmission.current === state.submissionId
    ) {
      return;
    }

    handledSubmission.current = state.submissionId;
    if (state.success) {
      toast.success(state.message);
      window.dispatchEvent(new CustomEvent("action-form-success"));
      const redirectTo =
        state.data &&
        typeof state.data === "object" &&
        "redirectTo" in state.data &&
        typeof state.data.redirectTo === "string"
          ? state.data.redirectTo
          : null;
      if (redirectTo) router.push(redirectTo);
      else if (onSuccess !== "none") router.refresh();
    } else {
      toast.error(state.message);
    }
  }, [onSuccess, router, state, toast]);

  return (
    <form action={formAction} aria-busy={pending} className={className}>
      <fieldset className="contents" disabled={pending}>
        {children}
      </fieldset>
      {pending ? (
        <p className="mt-2 text-xs text-muted-foreground" role="status">
          در حال انجام عملیات...
        </p>
      ) : null}
    </form>
  );
}

export const ActionHandler = ActionForm;
