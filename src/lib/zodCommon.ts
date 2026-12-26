import {z} from "zod";

export const nonBlank = z
  .string()
  .refine((s) => s.trim() !== "", "must not be blank");
