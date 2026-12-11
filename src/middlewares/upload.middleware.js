import multer from "multer";
import { ApiError } from "../utils/ApiError.js";

const MAX_MB = 10;
const ALLOWED = ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"];

const emailAttachment = multer({
  storage: multer.memoryStorage(), // saved through utils/storage, like every other file
  limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, done) =>
    ALLOWED.includes(file.mimetype)
      ? done(null, true)
      : done(ApiError.badRequest("Only PDF and image files can be attached.")),
}).single("file");

/** One file in the "file" field, with multer's errors turned into readable ones. */
export function emailAttachmentUpload(req, res, next) {
  emailAttachment(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") return next(ApiError.badRequest(`Files can be up to ${MAX_MB} MB.`));
    next(err instanceof ApiError ? err : ApiError.badRequest(err.message));
  });
}
