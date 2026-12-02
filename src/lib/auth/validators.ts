import { z } from "zod";

export const signInSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8),
});

export const registerSchema = signInSchema.extend({
  name: z.string().trim().min(2).max(80),
  restaurantName: z.string().trim().min(2).max(100),
});

