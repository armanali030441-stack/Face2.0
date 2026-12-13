import { z } from "zod";

const normalizedEmailSchema = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email())
  .transform((value) => value.toLowerCase());

export const credentialsSchema = z.object({
  email: normalizedEmailSchema,
  password: z.string().min(1).max(128),
});

export const registrationSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: normalizedEmailSchema,
  password: z
    .string()
    .min(12)
    .max(128)
    .regex(/[a-z]/, "Include a lowercase letter.")
    .regex(/[A-Z]/, "Include an uppercase letter.")
    .regex(/[0-9]/, "Include a number.")
    .regex(/[^A-Za-z0-9]/, "Include a symbol."),
});
