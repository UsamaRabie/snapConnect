import { Request, Response, NextFunction } from "express";
import { ZodSchema, ZodError } from "zod";
import { ApiError } from "../utils/apiError";
import { sanitizeValue } from "./sanitize";

export const validate = (schema: ZodSchema) => {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse({
        body: req.body,
        query: req.query,
        params: req.params,
      });
      // Multipart bodies are parsed by multer after the global sanitizer has
      // already run, so text that arrives with a file is sanitized here instead.
      req.body = sanitizeValue(parsed.body);
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const message = error.errors
          .map((e) => `${e.path.join(".")}: ${e.message}`)
          .join(", ");
        next(new ApiError(400, message));
      } else {
        next(error);
      }
    }
  };
};
