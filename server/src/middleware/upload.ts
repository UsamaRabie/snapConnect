import multer from "multer";
import { RequestHandler } from "express";
import path from "path";
import fs from "fs/promises";
import { ApiError } from "../utils/apiError";

// Images only: the post model has video fields, but nothing in the app uploads
// or renders video, so accepting video MIME types only produced a misleading
// error from the magic-byte check below.
const ALLOWED_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp"]);

const MAGIC_BYTES: Record<string, Uint8Array[]> = {
  "image/jpeg": [new Uint8Array([0xFF, 0xD8, 0xFF])],
  "image/png": [new Uint8Array([0x89, 0x50, 0x4E, 0x47])],
  "image/gif": [new Uint8Array([0x47, 0x49, 0x46])],
  "image/webp": [new Uint8Array([0x52, 0x49, 0x46, 0x46])],
  "video/mp4": [new Uint8Array([0x00, 0x00, 0x00]), new Uint8Array([0x66, 0x74, 0x79, 0x70])],
};

const storage = multer.diskStorage({
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
  },
});

const fileFilter = (
  _req: Express.Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback
) => {
  const ext = path.extname(file.originalname).toLowerCase();

  if (!ALLOWED_MIMES.has(file.mimetype)) {
    return cb(new ApiError(400, `Invalid MIME type: ${file.mimetype}. Only images are allowed.`));
  }

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return cb(new ApiError(400, `Invalid file extension: ${ext}. Only images are allowed.`));
  }

  cb(null, true);
};

export const validateFileMagicBytes = async (filePath: string): Promise<void> => {
  const handle = await fs.open(filePath, "r");
  try {
    const buffer = new Uint8Array(12);
    await handle.read(buffer, 0, 12, 0);
    const hex = Buffer.from(buffer).toString("hex").toUpperCase();
    const isJPEG = hex.startsWith("FFD8FF");
    const isPNG = hex.startsWith("89504E47");
    const isGIF = hex.startsWith("474946");
    const isWEBP = hex.startsWith("52494646");

    if (!isJPEG && !isPNG && !isGIF && !isWEBP) {
      throw new ApiError(400, "File content does not match allowed image types. Upload rejected.");
    }
  } finally {
    await handle.close();
  }
};

/**
 * Multer writes the upload to the OS temp directory before any controller runs,
 * so a rejected validation or a failed magic-byte check used to leave the file
 * behind. This removes it whenever the response finishes, whatever the outcome.
 */
export const cleanupUploadedFile: RequestHandler = (req, _res, next) => {
  const filePath = req.file?.path;
  if (filePath) {
    const remove = () => {
      fs.unlink(filePath).catch(() => {});
    };
    _res.on("finish", remove);
    _res.on("close", remove);
  }
  next();
};

export const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 },
});
