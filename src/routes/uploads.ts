import { Router, type RequestHandler } from "express";
import multer, { MulterError } from "multer";
import { isSupportedImage, MAX_IMAGE_BYTES, uploadImage } from "../config/images.js";
import { requireRole, verifyToken } from "../middleware/auth.js";
import { requireDatabase } from "../middleware/database.js";
import { HttpError } from "../middleware/errors.js";
import { limitUploads } from "../middleware/limits.js";

const parseForm = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0 },
}).single("image");

/** Reads the "image" field into memory, and explains what's wrong if it can't. */
const readImage: RequestHandler = (req, res, next) => {
  parseForm(req, res, (error: unknown) => {
    if (error instanceof MulterError) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE";
      next(
        new HttpError(
          tooLarge ? 413 : 400,
          tooLarge ? "Choose a photo smaller than 4 MB." : "Send one photo at a time.",
          "image",
        ),
      );
      return;
    }
    next(error);
  });
};

const saveImage: RequestHandler = async (req, res) => {
  if (!req.file) throw new HttpError(400, "Choose a photo to upload.", "image");
  if (!isSupportedImage(req.file.buffer)) {
    throw new HttpError(400, "Choose a JPG, PNG or WebP photo.", "image");
  }
  res.status(201).json({ url: await uploadImage(req.file.buffer) });
};

export const uploadsRouter = Router();

// Check who is asking before reading the file.
uploadsRouter.use(requireDatabase, verifyToken);
uploadsRouter.post("/profile", limitUploads, readImage, saveImage);
uploadsRouter.post("/service", requireRole("admin"), limitUploads, readImage, saveImage);
