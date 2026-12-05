import { z } from "zod";

export const signInSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(1024),
});

export const registerSchema = signInSchema.extend({
  password: z.string().min(8).refine((value) => new TextEncoder().encode(value).length <= 72),
  name: z.string().trim().min(2).max(80),
  restaurantName: z.string().trim().min(2).max(100),
});

