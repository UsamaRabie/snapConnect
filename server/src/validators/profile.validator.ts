import { z } from "zod";

// Only these three fields are editable, and each must be text. Strict so a body
// carrying followersCount or any other model field is rejected instead of ignored.
export const updateProfileSchema = z.object({
  body: z
    .object({
      fullName: z
        .string()
        .min(1, "Full name is required")
        .max(50, "Full name must be at most 50 characters")
        .optional(),
      bio: z.string().max(150, "Bio must be at most 150 characters").optional(),
      username: z
        .string()
        .min(3, "Username must be at least 3 characters")
        .max(30, "Username must be at most 30 characters")
        .regex(/^[a-zA-Z0-9_]+$/, "Username can only contain letters, numbers, and underscores")
        .optional(),
    })
    .strict(),
});
