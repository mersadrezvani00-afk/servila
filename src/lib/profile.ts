import { z } from "zod";

export type ProfileActionState = {
  success: boolean;
  message: string;
};

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).refine((value) => new TextEncoder().encode(value).length <= 72),
    confirmPassword: z.string().min(1),
  })
  .superRefine((value, context) => {
    if (value.newPassword !== value.confirmPassword) {
      context.addIssue({
        code: "custom",
        message: "Password confirmation does not match.",
        path: ["confirmPassword"],
      });
    }
    if (value.currentPassword === value.newPassword) {
      context.addIssue({
        code: "custom",
        message: "New password must be different.",
        path: ["newPassword"],
      });
    }
  });
