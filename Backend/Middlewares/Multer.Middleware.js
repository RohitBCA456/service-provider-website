import multer from "multer";
import { randomUUID } from "crypto";

const types = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };

const storage = multer.diskStorage({
  destination: "./public/temp",
  // Never use the client's file name for a path on our disk.
  filename: (req, file, cb) => cb(null, randomUUID() + types[file.mimetype]),
});

export const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) =>
    types[file.mimetype]
      ? cb(null, true)
      : cb(Object.assign(new Error("Only JPEG, PNG or WebP images"), { status: 400 })),
});
